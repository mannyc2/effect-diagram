/**
 * The character's chunk: loaded after the page is idle (the page's own inline loader imports it), so it adds
 * nothing to a page's first load. It fetches the page's cast (its tours, anchors and edits: a static file the build
 * wrote, never a model) and mounts the character beside the page, which it does not own.
 */
import * as Effect from "effect/Effect"
import { FetchHttpClient, HttpClient } from "effect/http"
import * as Layer from "effect/Layer"
import { BrowserHost } from "effect/ui/html"
import type { Cast } from "./pages.ts"
import { make, type Runtime } from "./View.ts"

/** The cast file of a page: `/` is `index`, `/t/flowchart` is `t-flowchart`. */
export const castKey = (path: string): string =>
  path === "/" || path === ""
    ? "index"
    : path.replace(/^\/+/, "").replace(/\.html$/, "").replace(/\/+$/, "").replace(/\//g, "-")

const storage = (get: () => Storage): Storage | undefined => {
  try {
    return get()
  } catch {
    return undefined
  }
}

const program = Effect.gen(function*() {
  const res = yield* HttpClient.get(`/c/${castKey(location.pathname)}.json`)
  if (res.status !== 200) return
  // oxlint-disable-next-line typescript/consistent-type-assertions -- the build wrote it from the `Cast` type
  const cast = (yield* res.json) as unknown as Cast
  const root = document.createElement("div")
  root.id = "ch-root"
  document.body.append(root)
  const rt: Runtime = {
    cast,
    doc: document,
    win: window,
    stage: undefined,
    perfs: new Map(),
    applied: new Set(),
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
