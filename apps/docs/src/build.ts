/**
 * `bun run docs:build`: every route prerendered with `HtmlServer.renderToHtml` into apps/docs/dist, each with its
 * `.md` twin, and `/llms.txt` listing them. Pages render once on the server and ship no script of their own:
 * drawings are SVG. Only islands hydrate (the gallery's search, the playground, a type page's room, a board): each
 * renders as its own keyed root, spliced into the place its page left, with its state in a script beside it (or, for
 * an island that starts on first use, in a file the place names), and its generated entry is bundled by Bun with the
 * production condition (no devtools). The pages built from the design system (src/ui: the homepage, the examples'
 * and the guides' pages, and /design) load its stylesheet, assets/ui.css, and the scripts of the masonry and the room
 * where they have them.
 *
 * dist/pages.json maps each page to the files it loads and their gzipped bytes.
 *
 * Each part of the build is a module of src/build, in the order the build makes them: what a part reads, an earlier
 * one made. Where the site would be wrong, the build stops with a `BuildError` that says what is wrong.
 */
import * as BunRuntime from "@effect/platform-bun/BunRuntime"
import * as BunServices from "@effect/platform-bun/BunServices"
import * as Console from "effect/Console"
import * as Digest from "effect/crypto/Digest"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Ref from "effect/Ref"
import { bundles } from "./build/bundles.ts"
import { catalogOf } from "./build/catalog.ts"
import { design } from "./build/design.ts"
import { draw } from "./build/examples.ts"
import { examplesPages } from "./build/examplesPages.ts"
import { galleryPage } from "./build/gallery.ts"
import { guidePages, showings } from "./build/guides.ts"
import { homePage } from "./build/home.ts"
import * as Islands from "./build/islands.ts"
import { llmsTxt } from "./build/llms.ts"
import { manifest } from "./build/manifest.ts"
import * as Pages from "./build/pages.ts"
import { playground } from "./build/playground.ts"
import { sheets } from "./build/sheets.ts"
import * as Site from "./build/site.ts"
import { stylesheets } from "./build/stylesheets.ts"
import { typePages } from "./build/typePages.ts"

/** The site, made part by part into folders emptied first: what it holds, for the line the build ends with. */
const build = Effect.gen(function*() {
  const site = yield* Site.facts
  const guides = yield* showings
  const catalog = catalogOf(yield* draw)
  const also = yield* sheets(site, guides, catalog.built)
  const typeDocs = yield* typePages(site, catalog)
  yield* galleryPage(site, catalog)
  const ofTypes = yield* examplesPages(site, catalog)
  yield* homePage(site, ofTypes)
  yield* guidePages(site, guides, catalog, ofTypes, also)
  yield* playground(site)
  const designed = yield* design(site)
  yield* llmsTxt(guides, typeDocs, catalog.built)
  const scripts = yield* bundles()
  yield* stylesheets()
  const average = yield* manifest(site)
  const pages = yield* Pages.Pages
  return {
    pages: (yield* Ref.get(pages.routes)).length,
    examples: catalog.built.length,
    types: typeDocs.length,
    guides: guides.docs.length,
    designed,
    scripts,
    average,
    casts: yield* Ref.get(pages.casts)
  }
}).pipe(Effect.provide(Layer.mergeAll(Site.layer, Pages.layer, Islands.layer)))

const main = Effect.gen(function*() {
  const [took, made] = yield* Effect.timed(build)
  yield* Console.log(
    `docs: ${made.pages} pages (${made.examples} examples, ${made.types} types, ${made.guides} guides, ` +
      `${made.designed} design pages and frames), ${made.scripts} scripts, ${made.average} B gzip a page on average, ` +
      `${made.casts} casts, in ${Duration.toSeconds(took).toFixed(1)} s`
  )
})

main.pipe(Effect.provide(Layer.merge(BunServices.layer, Digest.layerWebCrypto)), BunRuntime.runMain)
