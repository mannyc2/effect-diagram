/**
 * A worker of `Png.layerWasmPool`: an `RpcServer` of `RenderRpc` over the worker's port (`effect/workers`). Its setup
 * arrives once as the protocol's initial message (`RpcWorker.initialMessage`), and resvg is set up from it as soon as
 * it does: resvg's compiled WASM, the fonts, the pictures, the scale and the format. Each `Render` then draws a frame
 * with any pictures that frame alone draws, its bytes handed back without a copy: into the buffer the pool handed over
 * with it when there is one (the pool's buffers go back and forth, so the frames of a video reuse them). A setup that
 * fails fails each frame with its reason.
 *
 * `layer` is the server, for a host's own worker entry over the `WorkerRunnerPlatform` it provides (Node's
 * `NodeWorkerRunner`, say). `run` serves it on a port, with a runner platform of the worker's own: the pool's Web
 * Workers start from a one-line module that imports this one and calls `run` (a host's thread hands it its port), so
 * importing it does nothing.
 */
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import type * as Rpc from "effect/rpc/Rpc"
import * as RpcServer from "effect/rpc/RpcServer"
import * as RpcWorker from "effect/rpc/RpcWorker"
import * as Scope from "effect/Scope"
import type { WorkerError } from "effect/workers/WorkerError"
import * as WorkerRunner from "effect/workers/WorkerRunner"
import { failed } from "./rasterizer.ts"
import type { PngError } from "./rasterizer.ts"
import { RenderRpc, Setup } from "./renderRpc.ts"
import type { RenderRpc as RenderRpcs } from "./renderRpc.ts"
import { drawFrame, FACE } from "./resvg.ts"
import type { Frame, Tree } from "./resvg.ts"

/** A frame drawn by a worker set up: its SVG, the pictures it alone draws and the buffer to fill. */
type Draw = (svg: string, extra: ReadonlyMap<string, Uint8Array> | undefined, target: Uint8Array | undefined) => Frame

/** resvg set up from a worker's setup: its WASM, its fonts beside nothing else, its pictures, scale and format. */
const drawerOf = (setup: Setup): Effect.Effect<Draw, PngError> =>
  Effect.gen(function*() {
    const resvg = yield* Effect.tryPromise({ try: () => import("@resvg/resvg-wasm"), catch: failed })
    yield* Effect.tryPromise({ try: () => resvg.initWasm(setup.wasm), catch: failed })
    const options = { format: setup.format, images: new Map(setup.images) }
    const font = {
      fontBuffers: [...setup.fonts],
      defaultFontFamily: FACE,
      sansSerifFamily: FACE,
      monospaceFamily: FACE
    }
    const parse = (svg: string): Tree => new resvg.Resvg(svg, { fitTo: { mode: "zoom", value: setup.scale }, font })
    return (svg, extra, target) => drawFrame(parse, options, svg, extra, target)
  })

/** The worker's answers: resvg set up once, as soon as the setup arrives, then a frame per request. */
const handlers = /*#__PURE__*/ RenderRpc.toLayer(/*#__PURE__*/ Effect.gen(function*() {
  const drawer = yield* Effect.cached(
    Effect.flatMap(Effect.mapError(RpcWorker.initialMessage(Setup), failed), drawerOf)
  )
  yield* Effect.forkScoped(Effect.ignore(drawer))
  return {
    Render: ({ images, svg, target }) =>
      Effect.flatMap(drawer, (draw) =>
        Effect.try({
          try: () => draw(svg, images === undefined ? undefined : new Map(images), target),
          catch: failed
        }))
  }
}))

/** A server of `RenderRpc` with `handlers`, in a worker, over the `WorkerRunnerPlatform` the worker provides. */
export const serverOf = (
  handlers: Layer.Layer<Rpc.ToHandler<RenderRpcs>, never, RpcServer.Protocol>
): Layer.Layer<never, WorkerError, WorkerRunner.WorkerRunnerPlatform> =>
  RpcServer.layer(RenderRpc, { disableTracing: true }).pipe(
    Layer.provide(handlers),
    Layer.provide(RpcServer.layerProtocolWorkerRunner)
  )

/** The server of `RenderRpc` in a worker, over the `WorkerRunnerPlatform` the worker provides. */
export const layer: Layer.Layer<never, WorkerError, WorkerRunner.WorkerRunnerPlatform> = /*#__PURE__*/ serverOf(
  handlers
)

/** A worker's port: messages out with what they hand over, messages in. */
export interface Port {
  postMessage(message: unknown, transfer: ReadonlyArray<unknown>): void
  addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void
  removeEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void
}

/**
 * Whether a message from the pool asks for something (`[0, request]`) rather than for the worker to close (`[1]`): the
 * request itself is read by the server's schemas.
 */
const isRequest = <I>(data: unknown): data is readonly [request: 0, I] => Array.isArray(data) && data[0] === 0

/**
 * `effect/workers`' runner platform over a port, as Bun's and the browser's are over a worker's global scope: ready
 * once it listens (`[0]`), each request run in a fiber of its own, answers as `[1, message]`, until the pool says to
 * close (`[1]`).
 */
const runnerOn = (port: Port): WorkerRunner.WorkerRunnerPlatform["Service"] => ({
  start: <O, I>() =>
    Effect.sync((): WorkerRunner.WorkerRunner<O, I> => {
      const sendUnsafe = (_: number, message: O, transfer?: ReadonlyArray<unknown>): void =>
        port.postMessage([1, message], transfer ?? [])
      return {
        sendUnsafe,
        send: (portId, message, transfer) => Effect.sync(() => sendUnsafe(portId, message, transfer)),
        run: <A, E, R>(handler: (portId: number, message: I) => Effect.Effect<A, E, R> | void) =>
          Effect.scopedWith((scope) =>
            Effect.gen(function*() {
              const closed = Deferred.makeUnsafe<void>()
              const runFork = Effect.runForkWith(yield* Effect.context<R>())
              const track = Fiber.runIn(scope)
              const onMessage = (event: MessageEvent<unknown>): void => {
                const message = event.data
                if (!isRequest<I>(message)) {
                  Deferred.doneUnsafe(closed, Exit.void)
                  return
                }
                const answer = handler(0, message[1])
                if (Effect.isEffect(answer)) track(runFork(answer))
              }
              port.addEventListener("message", onMessage)
              yield* Scope.addFinalizer(scope, Effect.sync(() => port.removeEventListener("message", onMessage)))
              port.postMessage([0], [])
              return yield* Deferred.await(closed)
            })
          )
      }
    })
})

/** `effect/workers`' runner platform over `port`: a worker's own, as `run` serves it. */
export const layerRunner = (port: Port): Layer.Layer<WorkerRunner.WorkerRunnerPlatform> =>
  Layer.succeed(WorkerRunner.WorkerRunnerPlatform, runnerOn(port))

// A worker's global scope speaks as a port does.
declare const self: Port

/** Serves the pool until it closes, on `port` (a host's thread's: Node's `parentPort`) or the worker's global scope. */
export const run = (port?: Port): void => {
  Effect.runFork(Layer.launch(Layer.provide(layer, layerRunner(port ?? self))))
}
