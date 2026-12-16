/**
 * Node's worker threads for `Png.layerWasmPool` (`spawn`): Node has no Web Workers, so the tests start the pool's
 * workers as a Node host would, each a thread that imports the worker module and runs it on its `parentPort`.
 */
import type * as Png from "effect-diagram/Png"
import * as Array from "effect/Array"
import * as Url from "effect/http/Url"
import * as Result from "effect/Result"
import { Worker } from "node:worker_threads"

/** A thread running the pool's worker module (a URL) on its port, as a `Png.Thread`. */
export const nodeThread = (module: string): Png.Thread => {
  // A URL's text holds no quote: it is percent-encoded, so it is written into the module as it is.
  const boot = `import { parentPort } from "node:worker_threads"; import { run } from "${module}"; run(parentPort)`
  const url = Url.fromString(`data:text/javascript,${encodeURIComponent(boot)}`)
  if (Result.isFailure(url)) throw url.failure
  const worker = new Worker(url.success)
  let answer: { readonly message: (data: unknown) => void; readonly error: (reason: string) => void } = {
    message: () => undefined,
    error: () => undefined
  }
  worker.on("message", (data: unknown) => answer.message(data))
  worker.on("error", (e: Error) => answer.error(e.message))
  return {
    post: (message, transfer) => worker.postMessage(message, Array.filter(transfer, (t) => t instanceof ArrayBuffer)),
    listen: (message, error) => {
      answer = { message, error }
    },
    terminate: () => void worker.terminate()
  }
}
