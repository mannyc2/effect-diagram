/**
 * The old gallery, /gallery: it keeps its search, its planned rows and its tours, but no page links it, until the
 * guides hold the examples of a feature that only it lists; `/` is the homepage (home.ts).
 */
import * as Problem from "effect-diagram/Problem"
import * as Effect from "effect/Effect"
import { HtmlServer } from "effect/ui/html"
import * as Character from "../character/pages.ts"
import { formats } from "../Example.ts"
import * as Gallery from "../islands/Gallery.ts"
import { galleryMd } from "../markdown.ts"
import { names } from "../types.ts"
import { GalleryPage, type Site } from "../views.ts"
import type { Catalog } from "./catalog.ts"
import { Entries, galleryEntry } from "./islands.ts"
import { emit, once } from "./pages.ts"

export const galleryPage = Effect.fn("docs/build/gallery/galleryPage")(function*(site: Site, catalog: Catalog) {
  const { built, entries } = catalog
  const entry = yield* (yield* Entries).add(galleryEntry)
  const rendered = yield* Gallery.render("gallery", { entries, names })
  yield* emit(
    { path: "/gallery", file: "gallery.html", entries: [entry], mdText: galleryMd(entries, names) },
    HtmlServer.renderToHtml(
      GalleryPage(site, {
        drawn: built.length,
        planned: entries.length - built.length,
        codes: Problem.codes.length,
        formats: formats.length
      }),
      {},
      once
    ),
    [{ key: "gallery", rendered, deferred: true }],
    Character.galleryFacts
  )
})
