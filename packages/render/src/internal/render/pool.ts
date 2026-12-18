/**
 * `Png.layerWasmPool`'s sessions: workers that each hold resvg in WASM, set up once with the session's fonts and
 * pictures, lent from a `Pool` one frame at a time. The pool is open while the session's scope is, and each worker is
 * terminated when it closes. Frames keep as many in flight as there are workers, in order (`Frames` maps with that
 * concurrency).
 *
 * A worker is a `Thread`: a Web Worker (`webThread`), or whatever a host starts (Node's `worker_threads`) that speaks
 * as one. A frame interrupted while its worker draws takes the worker with it: the worker is invalidated, so the pool
 * terminates it and starts another rather than lend it on with a stale answer on its way.
 *
 * Under a sink that takes `FIBER` (`Observe.Current`, read once a frame), the pool tells what it does as
 * `PoolSample`s of `render/workers`, each with its counts then (`Pool.stats`): a lease (`acquire`, with the ms the frame
 * waited for a worker by the fiber's clock), the bytes a frame hands over without a copy and back (`transfer`) and those
 * it copies (`clone`), a worker invalidated (`invalidate`), the lease given back (`release`), and each worker set up
 * (`setup`, with its ms, under the sink in effect where the session opened). With none, a frame pays one read.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import type * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Url from "effect/http/Url"
import * as Pool from "effect/Pool"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as Transferable from "effect/workers/Transferable"
import { badScale, failed, PngError } from "./rasterizer.ts"
import type { Session, SessionOptions } from "./rasterizer.ts"
import type { Frame } from "./resvg.ts"
import { Reply } from "./worker.ts"
import type { Request } from "./worker.ts"

type Setup = Omit<Extract<Request, { readonly _tag: "Setup" }>, "_tag">

/** A session's workers, lent one frame at a time. */
type Workers = Pool.Pool<Thread, string>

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
  /** Where the thread's answers go from now on, replacing where they went before. */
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

/** One request to a worker and its reply; a worker answers one at a time, as the pool lends it to one fiber. */
const ask = (
  thread: Thread,
  request: Request,
  transfer: ReadonlyArray<Transferable> = []
): Effect.Effect<Reply, string> =>
  Effect.callback<Reply, string>((resume) => {
    thread.listen(
      (data) => resume(isReply(data) ? Effect.succeed(data) : Effect.fail("a worker answered something else")),
      (reason) => resume(Effect.fail(reason))
    )
    thread.post(request, transfer)
  })

/**
 * What a render request hands over rather than copies: the frame's buffer, which goes to the worker and comes back
 * filled the same way (`Transferable.Uint8Array`'s transfer: the buffer behind the bytes).
 */
const transfersOf = (target: Uint8Array | undefined): ReadonlyArray<Transferable> => {
  if (target === undefined) return []
  const collector = Transferable.makeCollectorUnsafe()
  collector.addAllUnsafe([target.buffer])
  return collector.clearUnsafe()
}

const unexpected = (r: Reply, due: string): string =>
  r._tag === "Failed" ? r.reason : `a worker answered ${r._tag} when ${due} was due`

const ready = (r: Reply): Effect.Effect<void, string> =>
  r._tag === "Ready" ? Effect.void : Effect.fail(unexpected(r, "Ready"))

const done = (r: Reply): Effect.Effect<Frame, string> =>
  r._tag === "Done" ? Effect.succeed(r) : Effect.fail(unexpected(r, "Done"))

/**
 * A worker set up: under a sink that takes `FIBER` (the sink where the pool was made, whose context its workers are
 * set up in), told as a `setup` sample with the ms it took by the fiber's clock. The first workers are set up as the
 * pool is made, and a thread that answers at once is set up before it is: each is told once the pool is (`made`).
 */
const setUp = (w: Thread, setup: Setup, made: Deferred.Deferred<Workers>): Effect.Effect<void, string> => {
  const asked = Effect.flatMap(ask(w, { _tag: "Setup", ...setup }), ready)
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

/** A worker spawned and set up, terminated when the pool lets it go. */
const worker = (
  spawn: () => Thread,
  setup: Setup,
  made: Deferred.Deferred<Workers>
): Effect.Effect<Thread, string, Scope.Scope> =>
  Effect.acquireRelease(Effect.sync(spawn), (w) => Effect.sync(() => w.terminate())).pipe(
    Effect.tap((w) => setUp(w, setup, made))
  )

/** A frame's request to a worker: its SVG, the pictures it alone draws and the buffer it hands over to be filled. */
const renderOf = (
  svg: string,
  images: ReadonlyMap<string, Uint8Array> | undefined,
  target: Uint8Array | undefined
): Request => ({ _tag: "Render", svg, images: images === undefined ? undefined : [...images], target })

/** A frame drawn by whichever worker is free, the worker dropped if the frame is interrupted while it draws. */
const plainRender = (
  pool: Workers,
  svg: string,
  images: ReadonlyMap<string, Uint8Array> | undefined,
  target: Uint8Array | undefined
): Effect.Effect<Frame, string> =>
  Effect.scoped(
    Effect.flatMap(
      Pool.get(pool),
      (w) =>
        ask(w, renderOf(svg, images, target), transfersOf(target)).pipe(
          Effect.onInterrupt(() => Pool.invalidate(pool, w)),
          Effect.flatMap(done)
        )
    )
  )

/**
 * The bytes a frame's request copies (a message is cloned, but for what it hands over): its SVG's characters, which an
 * engine keeps a byte each, and the bytes of the pictures it alone draws.
 */
const clonedBytes = (svg: string, images: ReadonlyMap<string, Uint8Array> | undefined): number =>
  images === undefined ? svg.length : Array.reduce([...images.values()], svg.length, (n, b) => n + b.byteLength)

/**
 * `plainRender`, told to `sink`: the lease and the ms it waited in `Pool.get`, the bytes copied to the worker, the bytes
 * handed over without a copy (the buffer to fill, there, and the frame's bytes, back: a worker hands its frame's buffer
 * over; a frame that fails or is interrupted once asked handed its buffer over all the same), the worker invalidated if
 * the frame is interrupted, and the lease given back.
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
      const w = yield* Pool.get(pool)
      lease.held = true
      yield* sample(sink, pool, "acquire", { waitMs: msBy(clock) - start })
      const handed = target?.byteLength ?? 0
      yield* sample(sink, pool, "clone", { bytes: clonedBytes(svg, images) })
      const frame = yield* ask(w, renderOf(svg, images, target), transfersOf(target)).pipe(
        Effect.onInterrupt(() => Effect.andThen(Pool.invalidate(pool, w), sample(sink, pool, "invalidate"))),
        Effect.flatMap(done),
        // Posted, the buffer went over whatever came back: a failure, another answer, or none (interrupted).
        Effect.onError(() => (handed > 0 ? sample(sink, pool, "transfer", { bytes: handed }) : Effect.void))
      )
      yield* sample(sink, pool, "transfer", { bytes: handed + frame.data.byteLength })
      return frame
    }))
    return Effect.ensuring(drawn, Effect.suspend(() => (lease.held ? sample(sink, pool, "release") : Effect.void)))
  })

/**
 * `size` workers, each set up once; a frame drawn by whichever is free, its worker dropped if it is interrupted. Each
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
              ? plainRender(pool, svg, images, target)
              : observedRender(pool, sink, svg, images, target))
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
