/**
 * Node's worker threads for `Png.layerWasmPool`: Node has no Web Workers, so the tests start the pool's workers as a
 * Node host would, through `effect/workers`' platform over `worker_threads` (what `@effect/platform-node`'s
 * `NodeWorker` gives a host), each thread a one-line module that imports the pool's worker module and serves it on its
 * `parentPort`.
 */
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as Scope from "effect/Scope"
import * as Worker from "effect/workers/Worker"
import { WorkerError, WorkerUnknownError } from "effect/workers/WorkerError"
import { Worker as NodeWorker } from "node:worker_threads"

/**
 * A one-line module that imports the pool's worker module, from the source, and serves it on the thread's port. A
 * URL's text holds no quote: it is percent-encoded, so it is written into the module as it is.
 */
const boot = (): URL => {
  const module = Url.fromString("../../render/src/internal/render/worker.ts", import.meta.url)
  if (Result.isFailure(module)) throw module.failure
  const text = `import { parentPort } from "node:worker_threads"; import { run } from "${module.success.href}"; ` +
    "run(parentPort)"
  const url = Url.fromString(`data:text/javascript,${encodeURIComponent(text)}`)
  if (Result.isFailure(url)) throw url.failure
  return url.success
}

/** `effect/workers`' platform over Node's threads, each terminated as its scope closes. */
const platform = Worker.makePlatform<NodeWorker>()({
  setup: ({ scope, worker }) => Effect.as(Scope.addFinalizer(scope, Effect.promise(() => worker.terminate())), worker),
  listen: ({ deferred, emit, port, scope }) => {
    const onMessage = (data: unknown): void => emit(data)
    const onError = (e: Error): void => {
      Deferred.doneUnsafe(
        deferred,
        Exit.fail(new WorkerError({ reason: new WorkerUnknownError({ message: e.message, cause: e }) }))
      )
    }
    port.on("message", onMessage)
    port.on("error", onError)
    return Scope.addFinalizer(
      scope,
      Effect.sync(() => {
        port.off("message", onMessage)
        port.off("error", onError)
      })
    )
  }
})

/** Node's threads as `layerWasmPool` takes them: the platform, and a spawner of the pool's worker module. */
export const nodeWorkers: Layer.Layer<Worker.WorkerPlatform | Worker.Spawner> = Layer.merge(
  Layer.succeed(Worker.WorkerPlatform, platform),
  Worker.layerSpawner(() => new NodeWorker(boot()))
)
