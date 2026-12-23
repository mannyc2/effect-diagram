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
 * A worker's part of a frame, from the request posted to its answer, is a span, `effect-diagram/Png/worker`: how long
 * the frame waited for the worker before it (`waitMs`), what the pool held then (`idle`, `used`, `pending`), and the
 * bytes it copied (`cloned`) and handed over (`handed`). A worker started is `effect-diagram/Png/setup`, from its spawn
 * to its answer and its setup sent; the worker sets resvg up from it as it arrives.
 */
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Pool from "effect/Pool"
import * as RpcClient from "effect/rpc/RpcClient"
import type { RpcClientError } from "effect/rpc/RpcClientError"
import * as RpcWorker from "effect/rpc/RpcWorker"
import type * as Scope from "effect/Scope"
import * as Worker from "effect/workers/Worker"
import { badScale, failed, PngError } from "./rasterizer.ts"
import type { Session, SessionOptions } from "./rasterizer.ts"
import { RenderRpc, Setup } from "./renderRpc.ts"
import type { Frame } from "./resvg.ts"

/** A session's workers, lent one frame at a time. */
type Workers = Pool.Pool<Lane, PngError>

/** The pool's name on its spans. */
const POOL = "render/workers"

/** A frame's request, as `RenderRpc` takes it. */
interface Request {
  readonly svg: string
  readonly images: ReadonlyArray<readonly [string, Uint8Array]> | undefined
  readonly target: Uint8Array | undefined
}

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
            return Deferred.fail(watch.ready, failed(Cause.squash(cause)))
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

/** A worker lent while the scope is open; one that failed while it lay idle is dropped for the next. */
const lend = (pool: Workers): Effect.Effect<Lane, PngError, Scope.Scope> =>
  Effect.filterOrElse(
    Pool.get(pool),
    (w) => !w.lost(),
    (w) => Effect.andThen(Pool.invalidate(pool, w), lend(pool))
  )

/** A frame's request: its SVG, the pictures it alone draws and the buffer it hands over to be filled. */
const requestOf = (
  svg: string,
  images: ReadonlyMap<string, Uint8Array> | undefined,
  target: Uint8Array | undefined
): Request => ({ svg, images: images === undefined ? undefined : [...images], target })

/**
 * The bytes a frame's request copies (a message is cloned, but for what it hands over): its SVG's characters, which an
 * engine keeps a byte each, and the bytes of the pictures it alone draws.
 */
const clonedBytes = (request: Request): number =>
  Array.reduce(request.images ?? [], request.svg.length, (n, [, b]) => n + b.byteLength)

/**
 * A frame drawn by whichever worker is free, its part in a span of its own that says how long it waited for the
 * worker, what the pool held then, and the bytes copied and handed over. A worker that fails as a thread is dropped.
 */
const drawn = (pool: Workers, request: Request): Effect.Effect<Frame, PngError> =>
  Effect.scoped(Effect.gen(function*() {
    const [waited, w] = yield* Effect.timed(lend(pool))
    const { idle, pending, used } = yield* Pool.stats(pool)
    const waitMs = Duration.toMillis(waited)
    const cloned = clonedBytes(request)
    return yield* w.render(request).pipe(
      Effect.catchTag(
        "RpcClientError",
        (e) => Effect.andThen(Pool.invalidate(pool, w), Effect.fail(new PngError({ reason: e.message, cause: e })))
      ),
      Effect.withSpan("effect-diagram/Png/worker", {
        attributes: { pool: POOL, waitMs, idle, used, pending, cloned, handed: request.target?.byteLength ?? 0 }
      }, { captureStackTrace: false })
    )
  }))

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
 * `size` workers through the host's platform and spawner, each sent `setup` once in a span of its own; a frame drawn
 * by whichever is free, its worker dropped if it fails as a thread.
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
    const pool = yield* Pool.make({ acquire: Effect.withSpan(laneOf(start), "effect-diagram/Png/setup"), size })
    return { render: (svg, images, target) => drawn(pool, requestOf(svg, images, handable(target))) }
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
