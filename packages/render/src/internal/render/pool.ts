/**
 * `Png.layerWasmPool`'s sessions: workers that each hold resvg in WASM, set up once with the session's fonts and
 * pictures, lent from a `Pool` one frame at a time. A worker is an `RpcClient` of `RenderRpc` over a protocol of its
 * own (`RpcClient.makeProtocolWorker` of one worker), started through the host's `Worker.WorkerPlatform` and
 * `Worker.Spawner` and sent its setup as the protocol's initial message (`RpcWorker.InitialMessage`). The pool is open
 * while the session's scope is, and each worker ends when it closes. Frames keep as many in flight as there are
 * workers, in order (`Frames` maps with that concurrency).
 *
 * A worker draws one frame at a time and cannot be stopped in the middle of one. A frame interrupted while its worker
 * draws tells the worker (the protocol's `Interrupt`) and gives the worker back: its answer, when it comes, is dropped
 * by its request's id, and the worker draws the next frame once that one is done. A worker that fails as a thread (an
 * uncaught error, a message it cannot read) fails the frame it draws and is dropped, while it draws or between frames:
 * the pool ends it and starts another in its place.
 *
 * Nothing a caller still holds is handed over (`RenderRpc`'s schemas): a worker's setup takes copies of its own (the
 * fonts and pictures are shared by every worker), and a frame's buffer goes only when it is the whole of its
 * `ArrayBuffer`; a view into a larger one is left with its caller, and the worker answers in a buffer of its own.
 *
 * Under a sink that takes `FIBER` (`Observe.Current`, read once a frame), the pool tells what it does as
 * `PoolSample`s of `render/workers`, each with its counts then (`Pool.stats`): a lease (`acquire`, with the ms the frame
 * waited for a worker by the fiber's clock), the bytes a frame hands over without a copy and back (`transfer`) and those
 * it copies (`clone`), a worker dropped (`invalidate`), the lease given back (`release`), and each worker started
 * (`setup`, with the ms from its spawn to its answer and its setup sent, under the sink in effect where the session
 * opened; the worker sets resvg up from it as it arrives). With none, a frame pays one read.
 *
 * A frame asked for inside a span has its worker's part, from the request posted to its answer, in a span of its own,
 * `effect-diagram/Png/worker`, linked to the caller's (`ed.link`: `render.worker`), so a trace shows the handoff apart
 * from the wait for a worker. Outside a span none is made, and a frame pays one read.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import type * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Pool from "effect/Pool"
import * as RpcClient from "effect/rpc/RpcClient"
import type { RpcClientError } from "effect/rpc/RpcClientError"
import * as RpcWorker from "effect/rpc/RpcWorker"
import type * as Scope from "effect/Scope"
import * as Tracer from "effect/Tracer"
import * as Worker from "effect/workers/Worker"
import { badScale, PngError } from "./rasterizer.ts"
import type { Session, SessionOptions } from "./rasterizer.ts"
import { RenderRpc, Setup } from "./renderRpc.ts"
import type { Frame } from "./resvg.ts"

/** A session's workers, lent one frame at a time. */
type Workers = Pool.Pool<Lane, PngError>

/** What a pool sample says happened. */
type PoolOp = Extract<Observe.Event, { readonly _tag: "PoolSample" }>["op"]

/** A frame's request, as `RenderRpc` takes it. */
interface Request {
  readonly svg: string
  readonly images: ReadonlyArray<readonly [string, Uint8Array]> | undefined
  readonly target: Uint8Array | undefined
}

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

/** A worker as the pool lends it: one frame at a time, and whether it failed as a thread. */
interface Lane {
  readonly render: (request: Request) => Effect.Effect<Frame, PngError | RpcClientError>
  /** Whether the worker is not to be lent on: it failed as a thread, while it drew or between frames. */
  readonly lost: () => boolean
}

/** A worker's state as its platform tells it: started and sent its setup (`ready`), and whether it failed since. */
interface Watch {
  readonly ready: Deferred.Deferred<void, PngError>
  lost: boolean
}

/**
 * The host's platform, a worker it starts watched: ready once the worker answers and is sent its setup, lost when it
 * fails as a thread (its end, interrupted with its scope, is no failure). Workers are numbered across the session.
 */
const watched = (
  platform: Worker.WorkerPlatform["Service"],
  ids: { next: number },
  watch: Watch
): Worker.WorkerPlatform["Service"] =>
  Worker.WorkerPlatform.of({
    spawn: <O, I>(_: number) =>
      Effect.map(platform.spawn<O, I>(ids.next++), (w): Worker.Worker<O, I> => ({
        send: w.send,
        run: <A, E, R>(
          handler: (message: O) => Effect.Effect<A, E, R>,
          options?: { readonly onSpawn?: Effect.Effect<void> | undefined }
        ) =>
          w.run(handler, {
            onSpawn: Effect.andThen(options?.onSpawn ?? Effect.void, Deferred.succeed(watch.ready, undefined))
          }).pipe(Effect.onError((cause) => {
            if (Cause.hasInterruptsOnly(cause)) return Effect.void
            watch.lost = true
            return Deferred.fail(
              watch.ready,
              new PngError({ reason: "a worker failed as it started", cause: Cause.squash(cause) })
            )
          }))
      }))
  })

/**
 * A worker's setup as its initial message: the session's fonts and pictures copied for it alone and handed over.
 * `new Uint8Array` copies the bytes alone, where a message would clone the whole buffer a view looks into (and `slice`
 * on Node's `Buffer` copies nothing).
 */
const initialOf = (setup: Setup): RpcWorker.InitialMessage["Service"] =>
  Effect.orDie(RpcWorker.makeInitialMessage(
    Setup,
    Effect.sync(() => ({
      ...setup,
      fonts: Array.map(setup.fonts, (bytes) => new Uint8Array(bytes)),
      images: Array.map(setup.images, ([at, bytes]) => [at, new Uint8Array(bytes)] as const)
    }))
  ))

/** What a session's workers are started with: the host's platform and spawner, the setup, and the workers' count. */
interface Start {
  readonly platform: Worker.WorkerPlatform["Service"]
  readonly spawner: Worker.SpawnerFn
  readonly initial: RpcWorker.InitialMessage["Service"]
  readonly ids: { next: number }
}

/** A worker started, sent its setup and answering, as a client of its own; it ends when the pool lets it go. */
const laneOf = (start: Start): Effect.Effect<Lane, PngError, Scope.Scope> =>
  Effect.gen(function*() {
    const watch: Watch = { ready: Deferred.makeUnsafe<void, PngError>(), lost: false }
    const protocol = yield* RpcClient.makeProtocolWorker({ size: 1 }).pipe(
      Effect.provideService(Worker.WorkerPlatform, watched(start.platform, start.ids, watch)),
      Effect.provideService(Worker.Spawner, start.spawner),
      Effect.provideService(RpcWorker.InitialMessage, start.initial),
      Effect.mapError((e) => new PngError({ reason: e.message, cause: e }))
    )
    const client = yield* Effect.provideService(
      RpcClient.make(RenderRpc, { disableTracing: true }),
      RpcClient.Protocol,
      protocol
    )
    yield* Deferred.await(watch.ready)
    return { render: client.Render, lost: () => watch.lost }
  })

/**
 * A worker started: under a sink that takes `FIBER` (the sink where the pool was made, whose context its workers are
 * started in), told as a `setup` sample with the ms it took by the fiber's clock. The first workers start as the pool
 * is made, and one that answers at once starts before it is: each is told once the pool is (`made`).
 */
const started = (start: Start, made: Deferred.Deferred<Workers>): Effect.Effect<Lane, PngError, Scope.Scope> =>
  Effect.flatMap(
    Observe.bound(Observe.FIBER),
    (sink) =>
      sink === undefined ? laneOf(start) : Effect.clockWith((clock) => {
        const begun = msBy(clock)
        return Effect.tap(laneOf(start), () => {
          const waitMs = msBy(clock) - begun
          return Effect.flatMap(Deferred.await(made), (pool) => sample(sink, pool, "setup", { waitMs }))
        })
      })
  )

/** A worker let go of for good: the pool ends it once it is given back and starts another in its place. */
const drop = (pool: Workers, w: Lane, sink: Observe.Sink | undefined): Effect.Effect<void> =>
  sink === undefined
    ? Pool.invalidate(pool, w)
    : Effect.andThen(Pool.invalidate(pool, w), sample(sink, pool, "invalidate"))

/** A worker lent while the scope is open; one that failed while it lay idle is dropped for the next. */
const lend = (pool: Workers, sink?: Observe.Sink): Effect.Effect<Lane, PngError, Scope.Scope> =>
  Effect.filterOrElse(
    Pool.get(pool),
    (w) => !w.lost(),
    (w) => Effect.andThen(drop(pool, w, sink), lend(pool, sink))
  )

/** A frame's request: its SVG, the pictures it alone draws and the buffer it hands over to be filled. */
const requestOf = (
  svg: string,
  images: ReadonlyMap<string, Uint8Array> | undefined,
  target: Uint8Array | undefined
): Request => ({ svg, images: images === undefined ? undefined : [...images], target })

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

/** A frame asked of a worker lent for it, its target handed over; a worker that fails as a thread is dropped. */
const askFrame = (
  pool: Workers,
  w: Lane,
  sink: Observe.Sink | undefined,
  request: Request
): Effect.Effect<Frame, PngError> =>
  handedOver(w.render(request)).pipe(
    Effect.catchTag("RpcClientError", (e) =>
      Effect.andThen(drop(pool, w, sink), Effect.fail(new PngError({ reason: e.message, cause: e }))))
  )

/** A frame drawn by whichever worker is free. */
const plainRender = (pool: Workers, request: Request): Effect.Effect<Frame, PngError> =>
  Effect.scoped(Effect.flatMap(lend(pool), (w) => askFrame(pool, w, undefined, request)))

/**
 * The bytes a frame's request copies (a message is cloned, but for what it hands over): its SVG's characters, which an
 * engine keeps a byte each, and the bytes of the pictures it alone draws.
 */
const clonedBytes = (request: Request): number =>
  request.images === undefined
    ? request.svg.length
    : Array.reduce(request.images, request.svg.length, (n, [, b]) => n + b.byteLength)

/**
 * `plainRender`, told to `sink`: the lease and the ms it waited in `lend`, the bytes copied to the worker, the bytes
 * handed over without a copy (the buffer to fill, there, and the frame's bytes, back: a worker hands its frame's buffer
 * over; a frame that fails or is interrupted once asked handed its buffer over all the same), the worker dropped if it
 * failed, and the lease given back.
 */
const observedRender = (pool: Workers, sink: Observe.Sink, request: Request): Effect.Effect<Frame, PngError> =>
  Effect.clockWith((clock) => {
    const lease = { held: false }
    const start = msBy(clock)
    const drawn = Effect.scoped(Effect.gen(function*() {
      const w = yield* lend(pool, sink)
      lease.held = true
      yield* sample(sink, pool, "acquire", { waitMs: msBy(clock) - start })
      const handed = request.target?.byteLength ?? 0
      yield* sample(sink, pool, "clone", { bytes: clonedBytes(request) })
      const frame = yield* askFrame(pool, w, sink, request).pipe(
        // Posted, the buffer went over whatever came back: a failure, or none (interrupted).
        Effect.onError(() => (handed > 0 ? sample(sink, pool, "transfer", { bytes: handed }) : Effect.void))
      )
      yield* sample(sink, pool, "transfer", { bytes: handed + frame.data.byteLength })
      return frame
    }))
    return Effect.ensuring(drawn, Effect.suspend(() => (lease.held ? sample(sink, pool, "release") : Effect.void)))
  })

/**
 * A frame's buffer, when it may be handed over: the whole of an `ArrayBuffer`. A view into a larger one is left with
 * its caller, and the worker answers in a buffer of its own.
 */
const handable = (target: Uint8Array | undefined): Uint8Array | undefined =>
  target !== undefined && target.buffer instanceof ArrayBuffer && target.byteLength === target.buffer.byteLength
    ? target
    : undefined

/** A session's frames drawn on its workers. */
export interface PoolSession {
  readonly render: (
    svg: string,
    images?: ReadonlyMap<string, Uint8Array>,
    target?: Uint8Array
  ) => Effect.Effect<Frame, PngError>
}

/**
 * `size` workers through the host's platform and spawner, each sent `setup` once; a frame drawn by whichever is free,
 * its worker dropped if it fails as a thread. Each frame reads the sink in effect once (`Observe.bound`): under one
 * that takes `FIBER`, its lease is told.
 */
export const poolSession = (
  size: number,
  setup: Setup
): Effect.Effect<PoolSession, never, Scope.Scope | Worker.WorkerPlatform | Worker.Spawner> =>
  Effect.gen(function*() {
    const start: Start = {
      platform: yield* Worker.WorkerPlatform,
      spawner: yield* Worker.Spawner,
      initial: initialOf(setup),
      ids: { next: 0 }
    }
    const made = Deferred.makeUnsafe<Workers>()
    const pool = yield* Pool.make({ acquire: started(start, made), size })
    yield* Deferred.succeed(made, pool)
    return {
      render: (svg, images, target) => {
        const request = requestOf(svg, images, handable(target))
        return Effect.flatMap(Observe.bound(Observe.FIBER), (sink) =>
          sink === undefined ? plainRender(pool, request) : observedRender(pool, sink, request))
      }
    }
  })

/** A session over `size` workers, through the host's platform and spawner, each set up with resvg's WASM and fonts. */
export const pooled = (
  wasm: WebAssembly.Module,
  fonts: ReadonlyArray<Uint8Array>,
  size: number,
  options: SessionOptions
): Effect.Effect<Session, PngError, Scope.Scope | Worker.WorkerPlatform | Worker.Spawner> =>
  Effect.gen(function*() {
    const invalid = badScale(options.scale)
    if (invalid !== undefined) return yield* invalid
    const session = yield* poolSession(size, {
      wasm,
      fonts,
      images: [...(options.images ?? [])],
      scale: options.scale,
      format: options.format
    })
    return { concurrency: size, render: session.render }
  })
