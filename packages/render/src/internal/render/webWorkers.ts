/**
 * Web Workers for `Png.layerWasmPool` (Bun, Deno and browsers), as `effect/workers` takes them: a `WorkerPlatform`
 * over the global `Worker`, and a `Spawner` that starts each worker from a one-line module that imports the pool's
 * worker module beside this one and runs it. The module is a blob URL, made once and revoked as the layer ends.
 *
 * A worker ends with its scope, terminated at once: it holds nothing that needs to finish (a frame cut short is
 * dropped), and a browser's worker does not end on its own when asked to close. An error the worker raises fails it,
 * with the error's message.
 */
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as Scope from "effect/Scope"
import * as String from "effect/String"
import * as Worker from "effect/workers/Worker"
import { WorkerError, WorkerUnknownError } from "effect/workers/WorkerError"
import { failed, PngError } from "./rasterizer.ts"

/** `effect/workers`' platform over Web Workers, each terminated when its scope closes. */
const platform: Worker.WorkerPlatform["Service"] = /*#__PURE__*/ Worker.makePlatform<globalThis.Worker>()({
  setup: ({ scope, worker }) => Effect.as(Scope.addFinalizer(scope, Effect.sync(() => worker.terminate())), worker),
  listen: ({ deferred, emit, port, scope }) => {
    const onMessage = (event: MessageEvent<unknown>): void => emit(event.data)
    const onError = (event: ErrorEvent): void => {
      const message = event.message === "" ? "a worker failed" : event.message
      Deferred.doneUnsafe(
        deferred,
        Exit.fail(new WorkerError({ reason: new WorkerUnknownError({ message, cause: event.error }) }))
      )
    }
    port.addEventListener("message", onMessage)
    port.addEventListener("error", onError)
    return Scope.addFinalizer(
      scope,
      Effect.sync(() => {
        port.removeEventListener("message", onMessage)
        port.removeEventListener("error", onError)
      })
    )
  }
})

/** Web Workers that run the pool's worker module, each from a one-line module that imports it and calls `run`. */
const spawner: Effect.Effect<Worker.SpawnerFn<globalThis.Worker>, PngError, Scope.Scope> = /*#__PURE__*/ Effect.gen(
  function*() {
    if (typeof globalThis.Worker === "undefined") {
      return yield* new PngError({
        reason: "Png.layerWebWorkers needs Web Workers (Bun, Deno or a browser): give layerWasmPool a host's " +
          "Worker.WorkerPlatform and Worker.Spawner, or use layerWasm"
      })
    }
    // The worker beside this module, as source (.ts) or as built (.js).
    const ext = String.endsWith(".ts")(import.meta.url) ? "ts" : "js"
    const module = yield* Effect.mapError(
      Effect.fromResult(Url.fromString(`./worker.${ext}`, import.meta.url)),
      failed
    )
    // A URL's text holds no quote: it is percent-encoded, so it is written into the module as it is.
    const boot = yield* Effect.acquireRelease(
      Effect.sync(() =>
        URL.createObjectURL(new Blob([`import { run } from "${module.href}"; run()`], { type: "text/javascript" }))
      ),
      (url) => Effect.sync(() => URL.revokeObjectURL(url))
    )
    return () => new globalThis.Worker(boot, { type: "module" })
  }
)

/** Web Workers as `layerWasmPool` takes them: the platform, and a spawner of the pool's worker module. */
export const layer: Layer.Layer<Worker.WorkerPlatform | Worker.Spawner, PngError> = /*#__PURE__*/ Layer.merge(
  /*#__PURE__*/ Layer.succeed(Worker.WorkerPlatform, platform),
  /*#__PURE__*/ Layer.effect(Worker.Spawner, spawner)
)
