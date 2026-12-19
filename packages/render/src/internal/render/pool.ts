/**
 * `Png.layerWasmPool`'s sessions: workers that each hold resvg in WASM, set up once with the session's fonts and
 * pictures, lent from a `Pool` one frame at a time. The pool is open while the session's scope is, and each worker is
 * terminated when it closes. Frames keep as many in flight as there are workers, in order (`Frames` maps with that
 * concurrency).
 *
 * A worker is a `Thread`: a Web Worker (`webThread`), or whatever a host starts (Node's `worker_threads`) that speaks
 * as one, listened to once, as it starts (`laneOf`). A worker draws one frame at a time and cannot be stopped in the
 * middle of one, so a frame interrupted while its worker draws takes the worker with it: the worker is invalidated, so
 * the pool terminates it and starts another rather than lend it on with a stale answer on its way. So is one that fails
 * as a thread (an uncaught error, an answer that is none of the protocol's), while it draws or between frames.
 *
 * Nothing a caller still holds is handed over: a worker's setup takes copies of its own (the fonts and pictures are
 * shared by every worker), and a frame's buffer goes only when it is the whole of its `ArrayBuffer` (a transfer takes
 * the buffer behind the bytes, and with it whatever else lives there).
 *
 * Under a sink that takes `FIBER` (`Observe.Current`, read once a frame), the pool tells what it does as
 * `PoolSample`s of `render/workers`, each with its counts then (`Pool.stats`): a lease (`acquire`, with the ms the frame
 * waited for a worker by the fiber's clock), the bytes a frame hands over without a copy and back (`transfer`) and those
 * it copies (`clone`), a worker invalidated (`invalidate`), the lease given back (`release`), and each worker set up
 * (`setup`, with its ms, under the sink in effect where the session opened). With none, a frame pays one read.
 *
 * A frame asked for inside a span has its worker's part, from the request posted to its answer, in a span of its own,
 * `effect-diagram/Png/worker`, linked to the caller's (`ed.link`: `render.worker`), so a trace shows the handoff apart
 * from the wait for a worker. Outside a span none is made, and a frame pays one read.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import type * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Url from "effect/http/Url"
import * as Pool from "effect/Pool"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as Tracer from "effect/Tracer"
import * as Transferable from "effect/workers/Transferable"
import { badScale, failed, PngError } from "./rasterizer.ts"
import type { Session, SessionOptions } from "./rasterizer.ts"
import type { Frame } from "./resvg.ts"
import { Reply } from "./worker.ts"
import type { Request } from "./worker.ts"

type Setup = Omit<Extract<Request, { readonly _tag: "Setup" }>, "_tag">

/** A session's workers, lent one frame at a time. */
type Workers = Pool.Pool<Lane, string>

/** What a pool sample says happened. */
type PoolOp = Extract<Observe.Event, { readonly _tag: "PoolSample" }>["op"]

/** The pool's name in what it tells a sink. */
const POOL = "render/workers"

/** The monotonic time by `clock` in ms, finer than a millisecond: a stopwatch, which no wall clock set back moves. */
const msBy = (clock: Clock.Clock): number => globalThis.Number(clock.monotonicTimeNanosUnsafe()) / 1_000_000

/**
 * The pool's counts now (`Pool.stats`: workers idle, lent, being set up, frames waiting for one, the most it holds)
 * told to `sink` as `op`, with the ms it measured (`waitMs`) or the bytes it moved, when there are some.
 */
const sample = (
  sink: Observe.Sink,
  pool: Workers,
  op: PoolOp,
  measured?: { readonly waitMs?: number; readonly bytes?: number }
): Effect.Effect<void> =>
  Effect.map(Pool.stats(pool), (s) =>
    sink.emit({
      _tag: "PoolSample",
      pool: POOL,
      op,
      idle: s.idle,
      used: s.used,
      acquiring: s.acquiring,
      pending: s.pending,
      max: s.max,
      ...(measured?.waitMs !== undefined && { waitMs: measured.waitMs }),
      ...(measured?.bytes !== undefined && { bytes: measured.bytes })
    }))

/**
 * A worker thread as a pool speaks to it: a message posted with what it hands over rather than copies, every message
 * and failure it answers with, and its end.
 */
export interface Thread {
  readonly post: (message: unknown, transfer: ReadonlyArray<Transferable>) => void
  /** Where the thread's answers go from now on, replacing where they went before: the pool asks once, as it starts. */
  readonly listen: (onMessage: (data: unknown) => void, onError: (reason: string) => void) => void
  readonly terminate: () => void
}

/** A Web Worker as a `Thread`. */
export const webThread = (worker: Worker): Thread => ({
  post: (message, transfer) => worker.postMessage(message, [...transfer]),
  listen: (onMessage, onError) => {
    worker.onmessage = (e: MessageEvent<unknown>) => onMessage(e.data)
    worker.onerror = (e: ErrorEvent) => onError(e.message === "" ? "a worker failed" : e.message)
  },
  terminate: () => worker.terminate()
})

/** Whether a message is an answer a worker gives, checked before the pool reads it. */
const isReply = /*#__PURE__*/ Schema.is(Reply)

/** A worker as the pool lends it: one request at a time, each with its reply. */
interface Lane {
  /** One request and its reply. Interrupted before the reply, the worker is `lost`. */
  readonly ask: (request: Request, transfer?: ReadonlyArray<Transferable>) => Effect.Effect<Reply, string>
  /** Whether the worker is not to be lent on: it failed as a thread, or it still works on a request cut short. */
  readonly lost: () => boolean
  readonly terminate: () => void
}

/**
 * A thread listened to once. Its answer goes to the request that waits; one that arrives when none does (a frame cut
 * short) goes nowhere.
 */
const laneOf = (thread: Thread): Lane => {
  const state: {
    waiting: ((answer: Effect.Effect<Reply, string>) => void) | undefined
    fault: string | undefined
  } = { waiting: undefined, fault: undefined }
  const answer = (reply: Effect.Effect<Reply, string>): void => {
    const resume = state.waiting
    state.waiting = undefined
    resume?.(reply)
  }
  const fail = (reason: string): void => {
    state.fault = reason
    answer(Effect.fail(reason))
  }
  thread.listen(
    (data) => (isReply(data) ? answer(Effect.succeed(data)) : fail("a worker answered something else")),
    fail
  )
  return {
    ask: (request, transfer = []) =>
      Effect.callback<Reply, string>((resume) => {
        if (state.fault !== undefined) return resume(Effect.fail(state.fault))
        state.waiting = resume
        thread.post(request, transfer)
        return Effect.sync(() => {
          if (state.waiting === undefined) return
          state.waiting = undefined
          state.fault = "the worker was cut short"
        })
      }),
    lost: () => state.fault !== undefined,
    terminate: thread.terminate
  }
}

/** The buffers behind some bytes, to hand over rather than copy (`Transferable.Uint8Array`'s transfer). */
const transfersOf = (bytes: ReadonlyArray<Uint8Array>): ReadonlyArray<Transferable> => {
  const collector = Transferable.makeCollectorUnsafe()
  collector.addAllUnsafe(Array.map(bytes, (b) => b.buffer))
  return collector.clearUnsafe()
}

/**
 * A frame's buffer, when it may be handed over: the whole of an `ArrayBuffer`. A view into a larger one is left with
 * its caller, and the worker answers in a buffer of its own.
 */
const handable = (target: Uint8Array | undefined): Uint8Array | undefined =>
  target !== undefined && target.buffer instanceof ArrayBuffer && target.byteLength === target.buffer.byteLength
    ? target
    : undefined

const unexpected = (r: Reply, due: string): string =>
  r._tag === "Failed" ? r.reason : `a worker answered ${r._tag} when ${due} was due`

const ready = (r: Reply): Effect.Effect<void, string> =>
  r._tag === "Ready" ? Effect.void : Effect.fail(unexpected(r, "Ready"))

const done = (r: Reply): Effect.Effect<Frame, string> =>
  r._tag === "Done" ? Effect.succeed(r) : Effect.fail(unexpected(r, "Done"))

/**
 * A worker asked to set up, its fonts and pictures copied once for it and handed over. `new Uint8Array` copies the
 * bytes alone, where a message would clone the whole buffer a view looks into (and `slice` on Node's `Buffer` copies
 * nothing).
 */
const askSetup = (w: Lane, setup: Setup): Effect.Effect<Reply, string> =>
  Effect.suspend(() => {
    const fonts = Array.map(setup.fonts, (bytes) => new Uint8Array(bytes))
    const images = Array.map(setup.images, ([at, bytes]) => [at, new Uint8Array(bytes)] as const)
    return w.ask(
      { _tag: "Setup", ...setup, fonts, images },
      transfersOf([...fonts, ...Array.map(images, ([, bytes]) => bytes)])
    )
  })

/**
 * A worker set up: under a sink that takes `FIBER` (the sink where the pool was made, whose context its workers are
 * set up in), told as a `setup` sample with the ms it took by the fiber's clock. The first workers are set up as the
 * pool is made, and a thread that answers at once is set up before it is: each is told once the pool is (`made`).
 */
const setUp = (w: Lane, setup: Setup, made: Deferred.Deferred<Workers>): Effect.Effect<void, string> => {
  const asked = Effect.flatMap(askSetup(w, setup), ready)
  return Effect.flatMap(
    Observe.bound(Observe.FIBER),
    (sink) =>
      sink === undefined ? asked : Effect.clockWith((clock) => {
        const start = msBy(clock)
        return Effect.flatMap(asked, () => {
          const waitMs = msBy(clock) - start
          return Effect.flatMap(Deferred.await(made), (pool) => sample(sink, pool, "setup", { waitMs }))
        })
      })
  )
}

/** A worker spawned, listened to and set up, terminated when the pool lets it go. */
const worker = (
  spawn: () => Thread,
  setup: Setup,
  made: Deferred.Deferred<Workers>
): Effect.Effect<Lane, string, Scope.Scope> =>
  Effect.acquireRelease(Effect.sync(() => laneOf(spawn())), (w) => Effect.sync(w.terminate)).pipe(
    Effect.tap((w) => setUp(w, setup, made))
  )

/** A worker let go of for good: the pool terminates it once it is given back and starts another in its place. */
const drop = (pool: Workers, w: Lane, sink: Observe.Sink | undefined): Effect.Effect<void> =>
  sink === undefined
    ? Pool.invalidate(pool, w)
    : Effect.andThen(Pool.invalidate(pool, w), sample(sink, pool, "invalidate"))

/** A worker lent while the scope is open; one that failed while it lay idle is dropped for the next. */
const lend = (pool: Workers, sink?: Observe.Sink): Effect.Effect<Lane, string, Scope.Scope> =>
  Effect.filterOrElse(
    Pool.get(pool),
    (w) => !w.lost(),
    (w) => Effect.andThen(drop(pool, w, sink), lend(pool, sink))
  )

/** A frame's request to a worker: its SVG, the pictures it alone draws and the buffer it hands over to be filled. */
const renderOf = (
  svg: string,
  images: ReadonlyMap<string, Uint8Array> | undefined,
  target: Uint8Array | undefined
): Extract<Request, { readonly _tag: "Render" }> => ({
  _tag: "Render",
  svg,
  images: images === undefined ? undefined : [...images],
  target
})

/** What a worker's span's link to its caller says it is: the frame handed over. */
const LINK = { "ed.link": "render.worker" } as const

/** A worker's part of a frame, in a span linked to the caller's where it has one a trace holds (no `"noop"` one). */
const handedOver = <A, E>(part: Effect.Effect<A, E>): Effect.Effect<A, E> =>
  Effect.contextWith((context: Context.Context<never>) => {
    const caller = Context.getOrUndefined(context, Tracer.ParentSpan)
    if (caller === undefined || caller.traceId === "noop" || caller.spanId === "noop") return part
    return Effect.withSpan(part, "effect-diagram/Png/worker", {
      links: [{ span: caller, attributes: LINK }],
      captureStackTrace: false
    })
  })

/** A frame asked of a worker lent for it, its target handed over, the worker dropped if it is lost. */
const askFrame = (
  pool: Workers,
  w: Lane,
  sink: Observe.Sink | undefined,
  request: Extract<Request, { readonly _tag: "Render" }>
): Effect.Effect<Frame, string> =>
  handedOver(Effect.flatMap(w.ask(request, request.target && transfersOf([request.target])), done)).pipe(
    Effect.onError(() => (w.lost() ? drop(pool, w, sink) : Effect.void))
  )

/** A frame drawn by whichever worker is free, the worker dropped if it is lost: cut short, or failed as a thread. */
const plainRender = (
  pool: Workers,
  svg: string,
  images: ReadonlyMap<string, Uint8Array> | undefined,
  target: Uint8Array | undefined
): Effect.Effect<Frame, string> =>
  Effect.scoped(Effect.flatMap(lend(pool), (w) => askFrame(pool, w, undefined, renderOf(svg, images, target))))

/**
 * The bytes a frame's request copies (a message is cloned, but for what it hands over): its SVG's characters, which an
 * engine keeps a byte each, and the bytes of the pictures it alone draws.
 */
const clonedBytes = (svg: string, images: ReadonlyMap<string, Uint8Array> | undefined): number =>
  images === undefined ? svg.length : Array.reduce([...images.values()], svg.length, (n, b) => n + b.byteLength)

/**
 * `plainRender`, told to `sink`: the lease and the ms it waited in `lend`, the bytes copied to the worker, the bytes
 * handed over without a copy (the buffer to fill, there, and the frame's bytes, back: a worker hands its frame's buffer
 * over; a frame that fails or is interrupted once asked handed its buffer over all the same), the worker invalidated if
 * it is lost, and the lease given back.
 */
const observedRender = (
  pool: Workers,
  sink: Observe.Sink,
  svg: string,
  images: ReadonlyMap<string, Uint8Array> | undefined,
  target: Uint8Array | undefined
): Effect.Effect<Frame, string> =>
  Effect.clockWith((clock) => {
    const lease = { held: false }
    const start = msBy(clock)
    const drawn = Effect.scoped(Effect.gen(function*() {
      const w = yield* lend(pool, sink)
      lease.held = true
      yield* sample(sink, pool, "acquire", { waitMs: msBy(clock) - start })
      const handed = target?.byteLength ?? 0
      yield* sample(sink, pool, "clone", { bytes: clonedBytes(svg, images) })
      const frame = yield* askFrame(pool, w, sink, renderOf(svg, images, target)).pipe(
        // Posted, the buffer went over whatever came back: a failure, another answer, or none (interrupted).
        Effect.onError(() => (handed > 0 ? sample(sink, pool, "transfer", { bytes: handed }) : Effect.void))
      )
      yield* sample(sink, pool, "transfer", { bytes: handed + frame.data.byteLength })
      return frame
    }))
    return Effect.ensuring(drawn, Effect.suspend(() => (lease.held ? sample(sink, pool, "release") : Effect.void)))
  })

/**
 * `size` workers, each set up once; a frame drawn by whichever is free, its worker dropped if it is lost. Each
 * frame reads the sink in effect once (`Observe.bound`): under one that takes `FIBER`, its lease is told.
 */
export const poolSession = (
  spawn: () => Thread,
  size: number,
  setup: Setup
): Effect.Effect<
  {
    readonly render: (
      svg: string,
      images?: ReadonlyMap<string, Uint8Array>,
      target?: Uint8Array
    ) => Effect.Effect<Frame, string>
  },
  never,
  Scope.Scope
> =>
  Effect.suspend(() => {
    const made = Deferred.makeUnsafe<Workers>()
    return Effect.flatMap(Pool.make({ acquire: worker(spawn, setup, made), size }), (pool) =>
      Effect.as(Deferred.succeed(made, pool), {
        render: (svg: string, images?: ReadonlyMap<string, Uint8Array>, target?: Uint8Array) =>
          Effect.flatMap(Observe.bound(Observe.FIBER), (sink) =>
            sink === undefined
              ? plainRender(pool, svg, images, handable(target))
              : observedRender(pool, sink, svg, images, handable(target)))
      }))
  })

/** A pool's workers: how many, and how a host starts one (`layerWasmPool`'s `spawn`), Web Workers unless given. */
export interface Pooling {
  readonly size: number
  readonly spawn: ((module: string) => Thread) | undefined
}

/** Web Workers, each started from a one-line module that imports the worker at `href` and runs it. */
const webSpawn = (href: string): Effect.Effect<() => Thread, PngError, Scope.Scope> =>
  Effect.gen(function*() {
    if (typeof Worker === "undefined") {
      return yield* new PngError({
        reason: "layerWasmPool needs Web Workers (Bun, Deno or a browser) or a host's spawn: use layerWasm"
      })
    }
    // A URL's text holds no quote: it is percent-encoded, so it is written into the module as it is.
    const boot = yield* Effect.acquireRelease(
      Effect.sync(() =>
        URL.createObjectURL(new Blob([`import { run } from "${href}"; run()`], { type: "text/javascript" }))
      ),
      (url) => Effect.sync(() => URL.revokeObjectURL(url))
    )
    return () => webThread(new Worker(boot, { type: "module" }))
  })

/** A session over the pool's workers, each running the worker module beside this one. */
export const pooled = (
  wasm: WebAssembly.Module,
  fonts: ReadonlyArray<Uint8Array>,
  pool: Pooling,
  options: SessionOptions
): Effect.Effect<Session, PngError, Scope.Scope> =>
  Effect.gen(function*() {
    const invalid = badScale(options.scale)
    if (invalid !== undefined) return yield* invalid
    // The worker beside this module, as source (.ts) or as built (.js).
    const ext = String.endsWith(".ts")(import.meta.url) ? "ts" : "js"
    const worker = yield* Effect.mapError(
      Effect.fromResult(Url.fromString(`./worker.${ext}`, import.meta.url)),
      failed
    )
    const host = pool.spawn
    const spawn = host === undefined ? yield* webSpawn(worker.href) : () => host(worker.href)
    const session = yield* poolSession(spawn, pool.size, {
      wasm,
      fonts,
      images: [...(options.images ?? [])],
      scale: options.scale,
      format: options.format
    })
    return {
      concurrency: pool.size,
      render: (svg, images, target) =>
        Effect.mapError(session.render(svg, images, target), (reason) => new PngError({ reason }))
    }
  })
