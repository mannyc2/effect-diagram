/**
 * The design system (internal): /design and a page for each component, on the design system's own stylesheet, with
 * no `.md` twin and no place in llms.txt. A component that holds a page's landmarks is drawn as a page of its own,
 * a frame, which no route lists. Every class a page writes is one the stylesheet styles, or the library's
 * (stylesheets.ts).
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Ref from "effect/Ref"
import { HtmlServer } from "effect/ui/html"
import { designPages, FramePage, frames } from "../designPage.ts"
import type { Site } from "../views.ts"
import { uiEntries } from "./islands.ts"
import { document, once, Pages, rendered, type Route, uiSheet } from "./pages.ts"
import { builtFrom, write } from "./site.ts"

const designRoute = (path: string, file: string, html: string): Route => ({
  path,
  file,
  entries: uiEntries(html),
  stylesheet: uiSheet
})

/** /design, each component's page, and the frames: how many pages and frames. */
export const design = Effect.fn("docs/build/design/design")(function*(site: Site) {
  const pages = yield* Pages
  const listed = yield* Effect.forEach(designPages(builtFrom(site)), (d) =>
    Effect.gen(function*() {
      const page = yield* rendered(d.path, HtmlServer.renderToHtml(d.page, {}, once))
      const r = designRoute(d.path, d.file, page.html)
      const html = yield* document(page, [], r)
      yield* write(d.file, html)
      yield* Ref.update(pages.onUi, Array.append(html))
      yield* Ref.update(pages.routes, Array.append(r))
    }), { concurrency: 1 })
  const framed = yield* Effect.forEach(frames(), (f) =>
    Effect.gen(function*() {
      const page = yield* rendered(f.file, HtmlServer.renderToHtml(FramePage(f), {}, once))
      const html = yield* document(page, [], designRoute(`/${f.file}`, f.file, page.html))
      yield* write(f.file, html)
      yield* Ref.update(pages.onUi, Array.append(html))
    }), { concurrency: 1 })
  return listed.length + framed.length
})
