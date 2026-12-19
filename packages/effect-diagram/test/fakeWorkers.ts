/**
 * Workers of the test's own for the render pool (`Png.layerWasmPool`'s sessions): each a `MessageChannel` whose one
 * end the pool speaks to through `effect/workers`' platform and whose other serves `RenderRpc` in this thread, as the
 * pool's real worker module does, with the test's own drawing in place of resvg. A message crosses as it does between
 * threads: cloned, and what it hands over detached.
 */
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as RpcWorker from "effect/rpc/RpcWorker"
import * as Scope from "effect/Scope"
import * as Worker from "effect/workers/Worker"
import { WorkerError, WorkerUnknownError } from "effect/workers/WorkerError"
import type { PngError } from "../../render/src/internal/render/rasterizer.ts"
import { RenderRpc, Setup } from "../../render/src/internal/render/renderRpc.ts"
import type { Frame } from "../../render/src/internal/render/resvg.ts"
import { layerRunner, serverOf } from "../../render/src/internal/render/worker.ts"

/** The smallest WebAssembly module, which a setup carries to each worker. */
export const SETUP = {
  wasm: new WebAssembly.Module(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])),
  fonts: [],
  images: [],
  scale: 1,
  format: "rgba" as const
}

/** A worker of the test's, as the test drives it. */
export interface Fake {
  /** The setup it was sent, once it has been. */
  setup: Setup | undefined
  terminated: boolean
  /** Fails the worker as a thread fails: an error it raises. */
  break: (reason: string) => void
}

/** A frame as a fake worker is asked for it. */
export interface Ask {
  readonly svg: string
  readonly target: Uint8Array | undefined
}

/** How the test's workers draw, start and answer. */
export interface Options {
  /** A frame drawn by `fake`. */
  readonly draw: (ask: Ask, fake: Fake) => Effect.Effect<Frame, PngError>
  /** Told as each worker starts, which then waits for `open` before it answers. */
  readonly gate?: { readonly asked: Deferred.Deferred<void>; readonly open: Deferred.Deferred<void> } | undefined
}

/** Workers that serve `RenderRpc` with `options.draw`, and the fakes started so far. */
export const fakeWorkers = (options: Options) => {
  const made: Array<Fake> = []
  /** Each worker's end of its channel, the pool's, to the fake behind it. */
  const fakes = new Map<MessagePort, Fake>()
  const serve = (fake: Fake, port: MessagePort) =>
    serverOf(RenderRpc.toLayer(Effect.gen(function*() {
      const setup = yield* Effect.cached(Effect.tap(Effect.orDie(RpcWorker.initialMessage(Setup)), (s) =>
        Effect.sync(() => {
          fake.setup = s
        })))
      yield* Effect.forkScoped(setup)
      return {
        Render: ({ svg, target }) =>
          Effect.andThen(setup, options.draw({ svg, target }, fake))
      }
    }))).pipe(Layer.provide(layerRunner(port)), Layer.launch, Effect.orDie)
  const platform = Worker.makePlatform<Fake>()({
    setup: ({ scope, worker: fake }) =>
      Effect.gen(function*() {
        const channel = new MessageChannel()
        channel.port1.start()
        channel.port2.start()
        if (options.gate !== undefined) {
          yield* Deferred.succeed(options.gate.asked, undefined)
          yield* Deferred.await(options.gate.open)
        }
        yield* Effect.forkIn(serve(fake, channel.port2), scope)
        fakes.set(channel.port1, fake)
        yield* Scope.addFinalizer(
          scope,
          Effect.sync(() => {
            fake.terminated = true
            fakes.delete(channel.port1)
            channel.port1.close()
            channel.port2.close()
          })
        )
        return channel.port1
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
  const spawn = (): Fake => {
    const fake: Fake = { setup: undefined, terminated: false, break: () => {} }
    made.push(fake)
    return fake
  }
  return { made, layer: Layer.merge(Layer.succeed(Worker.WorkerPlatform, platform), Worker.layerSpawner(spawn)) }
}
