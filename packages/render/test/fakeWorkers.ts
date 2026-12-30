/**
 * Workers of the tests' own for `Png.layerWasmPool`, in this thread: each a `MessageChannel` whose one end the pool
 * speaks to through `effect/workers`' platform and whose other answers what the pool asks (`Render`, `effect/rpc`), with
 * the test's own drawing or what a host's worker runs (`Png.layerWorker`). A message crosses as it does between
 * threads: cloned, and what it hands over detached.
 */
import * as Png from "@effect-diagram/render/Png"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Rpc from "effect/rpc/Rpc"
import * as RpcGroup from "effect/rpc/RpcGroup"
import * as RpcServer from "effect/rpc/RpcServer"
import * as RpcWorker from "effect/rpc/RpcWorker"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Transferable from "effect/workers/Transferable"
import * as Worker from "effect/workers/Worker"
import { WorkerError, WorkerUnknownError } from "effect/workers/WorkerError"
import * as WorkerRunner from "effect/workers/WorkerRunner"

/** Bytes as a message carries them, handed over when they are all of their buffer. */
const Bytes = Transferable.schema(
  Schema.Uint8Array,
  (b) => (b.buffer instanceof ArrayBuffer && b.byteLength === b.buffer.byteLength ? [b.buffer] : [])
)
const Pictures = Schema.Array(Schema.Tuple([Schema.String, Bytes]))

/** What a worker is sent once, as it starts. */
export const Setup = Schema.Struct({
  wasm: Transferable.schema(Schema.instanceOf(WebAssembly.Module), () => []),
  fonts: Schema.Array(Bytes),
  images: Pictures,
  scale: Schema.Finite,
  format: Schema.Literals(["rgba", "png"])
})
export type Setup = typeof Setup.Type

/** What a worker is asked: a frame at a time. */
export const Requests = RpcGroup.make(
  Rpc.make("Render", {
    payload: { svg: Schema.String, images: Schema.optional(Pictures), target: Schema.optional(Bytes) },
    success: Schema.Struct({
      data: Bytes,
      width: Schema.Finite,
      height: Schema.Finite,
      filled: Schema.optional(Schema.Boolean)
    }),
    error: Png.PngError
  })
)

/** A worker of the test's, as the test drives it. */
export interface Fake {
  /** Its number, as the pool counts its workers. */
  readonly id: number
  /** The setup it was sent, once it has been. */
  setup: Setup | undefined
  terminated: boolean
  /** Fails the worker as a thread fails: an error it raises. */
  break: (reason: string) => void
}

/** A frame as a worker is asked for it. */
export interface Ask {
  readonly svg: string
  readonly images: ReadonlyMap<string, Uint8Array> | undefined
  readonly target: Uint8Array | undefined
}

/** A port as a worker answers on it: a `MessagePort`, of what it hands over told no more than that it is a list. */
interface Port {
  postMessage(message: unknown, transfer: ReadonlyArray<unknown>): void
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void
  removeEventListener(type: "message", listener: (event: MessageEvent) => void): void
}

/** `effect/workers`' runner platform over a port, as a worker has one over its global scope. */
const runnerOver = (port: Port): WorkerRunner.WorkerRunnerPlatform["Service"] => ({
  start: <O, I>() =>
    Effect.sync((): WorkerRunner.WorkerRunner<O, I> => {
      const sendUnsafe = (_: number, message: O, transfer?: ReadonlyArray<unknown>) =>
        port.postMessage([1, message], transfer ?? [])
      return {
        sendUnsafe,
        send: (id, message, transfer) => Effect.sync(() => sendUnsafe(id, message, transfer)),
        run: <A, E, R>(handler: (id: number, message: I) => Effect.Effect<A, E, R> | void) =>
          Effect.scopedWith((scope) =>
            Effect.gen(function*() {
              const run = Effect.runForkWith(yield* Effect.context<R>())
              const onMessage = (event: MessageEvent<readonly [0, I]>) => {
                const answer = handler(0, event.data[1])
                if (Effect.isEffect(answer)) Fiber.runIn(scope)(run(answer))
              }
              port.addEventListener("message", onMessage)
              yield* Scope.addFinalizer(scope, Effect.sync(() => port.removeEventListener("message", onMessage)))
              port.postMessage([0], [])
              return yield* Effect.never
            })
          )
      }
    })
})

/** Serves a pool that draws each frame with `draw`. */
const serverOf = (draw: (ask: Ask, fake: Fake) => Effect.Effect<Png.Raster, Png.PngError>, fake: Fake) =>
  RpcServer.layer(Requests, { disableTracing: true }).pipe(
    Layer.provide(Requests.toLayer(Effect.gen(function*() {
      const setup = yield* Effect.cached(
        Effect.tap(Effect.orDie(RpcWorker.initialMessage(Setup)), (s) => Effect.sync(() => (fake.setup = s)))
      )
      yield* Effect.forkScoped(setup)
      return {
        Render: ({ images, svg, target }) =>
          Effect.andThen(setup, draw({ svg, images: images === undefined ? undefined : new Map(images), target }, fake))
      }
    }))),
    Layer.provide(RpcServer.layerProtocolWorkerRunner)
  )

/** Workers that draw each frame with `draw`, and the ones started so far. */
export const fakeWorkers = (draw: (ask: Ask, fake: Fake) => Effect.Effect<Png.Raster, Png.PngError>) => {
  const made: Array<Fake> = []
  /** Each worker's end of its channel, the pool's, to the fake behind it. */
  const fakes = new Map<MessagePort, Fake>()
  const platform = Worker.makePlatform<Fake>()({
    setup: ({ scope, worker: fake }) =>
      Effect.gen(function*() {
        const { port1, port2 } = new MessageChannel()
        port1.start()
        port2.start()
        const server = Layer.provide(
          serverOf(draw, fake),
          Layer.succeed(WorkerRunner.WorkerRunnerPlatform, runnerOver(port2))
        )
        yield* Effect.forkIn(Effect.orDie(Layer.launch(server)), scope)
        fakes.set(port1, fake)
        yield* Scope.addFinalizer(
          scope,
          Effect.sync(() => {
            fake.terminated = true
            fakes.delete(port1)
            port1.close()
            port2.close()
          })
        )
        return port1
      }),
    listen: ({ deferred, emit, port, scope }) => {
      const onMessage = (event: MessageEvent<unknown>): void => emit(event.data)
      const fake = fakes.get(port)
      if (fake !== undefined) {
        fake.break = (reason) =>
          Deferred.doneUnsafe(
            deferred,
            Exit.fail(new WorkerError({ reason: new WorkerUnknownError({ message: reason }) }))
          )
      }
      port.addEventListener("message", onMessage)
      return Scope.addFinalizer(scope, Effect.sync(() => port.removeEventListener("message", onMessage)))
    }
  })
  const spawn = (id: number): Fake => {
    const fake: Fake = { id, setup: undefined, terminated: false, break: () => {} }
    made.push(fake)
    return fake
  }
  return { made, layer: Layer.merge(Layer.succeed(Worker.WorkerPlatform, platform), Worker.layerSpawner(spawn)) }
}
