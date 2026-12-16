/**
 * The character's chunk: loaded after the page is idle (the page's own inline loader imports it), so it adds
 * nothing to a page's first load. It fetches the page's cast (its tours, anchors and edits: a static file the build
 * wrote, never a model) and mounts the character beside the page, which it does not own.
 */
import * as Page from "effect-diagram/Page"
import * as Effect from "effect/Effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { BrowserHost } from "effect/ui/html"
import { Cast } from "./Cast.ts"
import { castKey } from "./castKey.ts"
import { make, type Runtime } from "./View.ts"

const storage = (get: () => Storage): Storage | undefined => {
  try {
    return get()
  } catch {
    return undefined
  }
}

const decodeCast = Schema.decodeUnknownEffect(Cast)

const program = Effect.gen(function*() {
  const res = yield* HttpClient.get(`/c/${castKey(location.pathname)}.json`)
  if (res.status !== 200) return
  // A payload of another shape (a stale or broken file) leaves the page without the character, saying why.
  const decoded = yield* Effect.result(decodeCast(yield* res.json))
  if (Result.isFailure(decoded)) {
    return yield* Effect.logWarning("the character's cast does not decode", decoded.failure)
  }
  const cast = decoded.success
  const root = document.createElement("div")
  root.id = "ch-root"
  document.body.append(root)
  const rt: Runtime = {
    cast,
    doc: document,
    win: window,
    reading: undefined,
    page: yield* SubscriptionRef.make(Page.snapshotOf({}, { x: 0, y: 0, width: 0, height: 0 })),
    reduced: false,
    touched: [],
    applied: new Map(),
    fired: new Set(),
    copy: undefined,
    original: undefined,
    last: undefined,
    storage: { local: storage(() => localStorage), session: storage(() => sessionStorage) }
  }
  return yield* Layer.launch(
    BrowserHost.mount(make(rt), {}, root, { head: false, key: "character" }).pipe(Layer.provide(BrowserHost.layer()))
  )
})

// @effect-diagnostics-next-line strictEffectProvide:off -- the chunk's entry point
Effect.runFork(program.pipe(Effect.provide(FetchHttpClient.layer), Effect.ignore))
