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
import type * as RpcGroup from "effect/rpc/RpcGroup"
import * as RpcWorker from "effect/rpc/RpcWorker"
import type * as Scope from "effect/Scope"
import * as Worker from "effect/workers/Worker"
import { failed, PngError } from "./rasterizer.ts"
import type { Session } from "./rasterizer.ts"
import { RenderRpc, Setup, wholeBuffer } from "./renderRpc.ts"

/** The pool's name on its spans. */
const POOL = "render/workers"

/** A worker as the pool lends it: one frame at a time, and whether it failed as a thread. */
interface Lane {
  readonly render: RpcClient.RpcClient<RpcGroup.Rpcs<typeof RenderRpc>, RpcClientError>["Render"]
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

/**
 * A worker started, sent its setup and answering, as a client of its own; it ends when the pool lets it go. `ids`
 * numbers the session's workers.
 */
const laneOf = /*#__PURE__*/ Effect.fn("effect-diagram/Png/setup")(
  function*(initial: RpcWorker.InitialMessage["Service"], ids: { next: number }) {
    const watch: Watch = { ready: Deferred.makeUnsafe<void, PngError>(), lost: false }
    const protocol = yield* RpcClient.makeProtocolWorker({ size: 1 }).pipe(
      Effect.updateService(Worker.WorkerPlatform, (platform) => watched(platform, ids, watch)),
      Effect.provideService(RpcWorker.InitialMessage, initial),
      Effect.mapError((e) => new PngError({ reason: e.message, cause: e }))
    )
    const client = yield* Effect.provideService(
      RpcClient.make(RenderRpc, { disableTracing: true }),
      RpcClient.Protocol,
      protocol
    )
    yield* Deferred.await(watch.ready)
    return { render: client.Render, lost: () => watch.lost } satisfies Lane
  }
)

/** A worker lent while the scope is open; one that failed while it lay idle is dropped for the next. */
const lend = (pool: Pool.Pool<Lane, PngError>): Effect.Effect<Lane, PngError, Scope.Scope> =>
  Effect.filterOrElse(
    Pool.get(pool),
    (w) => !w.lost(),
    (w) => Effect.andThen(Pool.invalidate(pool, w), lend(pool))
  )

/**
 * `size` workers through the host's platform and spawner, each sent `setup` once in a span of its own. A frame is
 * drawn by whichever is free, its part in a span that says how long it waited for the worker, what the pool held then,
 * and the bytes copied and handed over; a worker that fails as a thread is dropped.
 */
export const poolSession = (
  size: number,
  setup: Setup
): Effect.Effect<Session, never, Scope.Scope | Worker.WorkerPlatform | Worker.Spawner> =>
  Effect.gen(function*() {
    const pool = yield* Pool.make({ acquire: laneOf(initialOf(setup), { next: 0 }), size })
    const render: Session["render"] = (svg, images, into) =>
      Effect.scoped(Effect.gen(function*() {
        const [waited, w] = yield* Effect.timed(lend(pool))
        const { idle, pending, used } = yield* Pool.stats(pool)
        const own = images === undefined ? undefined : [...images]
        // A view into a larger buffer is left with its caller: the worker answers in a buffer of its own.
        const target = into !== undefined && wholeBuffer(into).length > 0 ? into : undefined
        // A message is cloned, but for what it hands over: the SVG's characters, which an engine keeps a byte each,
        // and the pictures this frame alone draws.
        const cloned = Array.reduce(own ?? [], svg.length, (n, [, bytes]) => n + bytes.byteLength)
        const waitMs = Duration.toMillis(waited)
        return yield* w.render({ svg, images: own, target }).pipe(
          Effect.catchTag(
            "RpcClientError",
            (e) => Effect.andThen(Pool.invalidate(pool, w), Effect.fail(new PngError({ reason: e.message, cause: e })))
          ),
          Effect.withSpan("effect-diagram/Png/worker", {
            attributes: { pool: POOL, waitMs, idle, used, pending, cloned, handed: target?.byteLength ?? 0 }
          }, { captureStackTrace: false })
        )
      }))
    return { concurrency: size, render }
  })
