/**
 * The routes and their pages. Every page renders once on the server with `HtmlServer.renderToHtml` and ships no
 * script of its own: its drawings are SVG, and only its islands (islands.ts) hydrate. Each is written with its `.md`
 * twin, and its route is kept for the manifest (manifest.ts). A page with tours has a cast at /c/<key>.json, and an
 * inline loader imports the character after idle.
 */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import * as String from "effect/String"
import { HtmlServer } from "effect/ui/html"
import * as Character from "../character/pages.ts"
import { type Island, splice } from "./islands.ts"
import { BuildError, toJson, write } from "./site.ts"

export interface Route {
  /** The URL path: `/`, `/e/<id>`. */
  readonly path: string
  readonly file: string
  /** Its `.md` twin, which every page but /design's has. */
  readonly md?: string | undefined
  readonly entries: ReadonlyArray<string>
  /** Its stylesheet: the site's, or the design system's (`assets/ui.css`) for the pages built from it. */
  readonly stylesheet?: string | undefined
  /** The page has tours: its cast is at /c/<key>.json, and an inline loader imports the character after idle. */
  readonly character?: boolean | undefined
}

/** The design system's stylesheet. */
export const uiSheet = "assets/ui.css"

/** How every page renders: once, on the server, never hydrated. */
export const once = { budget: 0, static: true } as const

/** The pages made so far. */
export class Pages extends /*#__PURE__*/ Context.Service<Pages, {
  /** Each page the site serves, in the order made, as pages.json lists them (manifest.ts). */
  readonly routes: Ref.Ref<ReadonlyArray<Route>>
  /** The HTML of each page on the design system's stylesheet, whose classes it must all style (stylesheets.ts). */
  readonly onUi: Ref.Ref<ReadonlyArray<string>>
  /** How many pages have a cast. */
  readonly casts: Ref.Ref<number>
}>()("docs/build/pages/Pages") {}

/** No page yet. */
export const layer: Layer.Layer<Pages> = /*#__PURE__*/ Layer.effect(
  Pages,
  Effect.gen(function*() {
    return Pages.of({
      routes: yield* Ref.make<ReadonlyArray<Route>>([]),
      onUi: yield* Ref.make<ReadonlyArray<string>>([]),
      casts: yield* Ref.make(0)
    })
  })
)

/** The drawings' face, preloaded on a page that draws inline: an image of a drawing (an `<img>`) cannot use it. */
const fontPreload = `<link rel="preload" href="/assets/fonts/geist-sub.woff2" as="font" type="font/woff2" crossorigin>`

/** Two boxes and an arrow, in the page itself, so no page asks for /favicon.ico. */
const icon = `<link rel="icon" href="data:image/svg+xml,${
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="2" y="9" width="10" height="14" rx="2" fill="#1d1b16"/><path d="M13 16h7" stroke="#1d1b16" stroke-width="2.5"/><rect x="20" y="9" width="10" height="14" rx="2" fill="none" stroke="#1d1b16" stroke-width="2.5"/></svg>`
  )
}">`

// THE CHARACTER (step 14): its chunk loads after the page is idle, so it adds nothing to a first load.
const CHARACTER_LOADER =
  `<script type="module">addEventListener("load",()=>(self.requestIdleCallback||setTimeout)(()=>import("/assets/character.js")))</script>`

/** A page's document: its head, its body with its islands spliced in, their states beside them. */
export const document = Effect.fnUntraced(
  function*(page: HtmlServer.Rendered<unknown>, islands: ReadonlyArray<Island>, route: Route) {
    const states = Array.join(
      Array.map(
        Array.filter(islands, (i) => i.deferred !== true),
        (i) =>
          `<script type="application/json" id="${i.key}-state">${
            HtmlServer.serializeState(i.rendered.state)
          }</script>` +
          (i.props === undefined ? "" : `<script type="application/json" id="${i.key}-props">${i.props}</script>`)
      ),
      "\n"
    )
    const body = yield* splice(page.html, islands)
    return Array.join([
      "<!doctype html>",
      `<html ${page.htmlAttributes}>`,
      "<head>",
      `<meta charset="utf-8">`,
      `<meta name="viewport" content="width=device-width, initial-scale=1">`,
      `<meta name="color-scheme" content="light dark">`,
      page.head,
      `<link rel="stylesheet" href="/${route.stylesheet ?? "assets/site.css"}">`,
      ...(String.includes(page.html, `class="ed-root`) ? [fontPreload] : []),
      icon,
      ...(route.md === undefined ? [] : [`<link rel="alternate" type="text/markdown" href="${route.md}">`]),
      ...Array.map(route.entries, (e) => `<script type="module" src="/assets/${e}.js"></script>`),
      "</head>",
      `<body ${page.bodyAttributes}>`,
      body,
      states,
      ...(route.character === true ? [CHARACTER_LOADER] : []),
      "</body>",
      "</html>",
      ""
    ], "\n")
  }
)

/** A page rendered: one that failed to render stops the build. */
export const rendered = Effect.fn("docs/build/pages/rendered")(
  function*(label: string, rendering: Effect.Effect<HtmlServer.Rendered<unknown>>) {
    const page = yield* rendering
    if (page.failures.length > 0) return yield* new BuildError({ message: `${label}: ${yield* toJson(page.failures)}` })
    return page
  }
)

/** Writes a page's cast, which must name only what the page has. */
const writeCast = Effect.fnUntraced(
  function*(path: string, facts: Character.Facts, cast: Character.Cast, html: string) {
    const lacking = Character.missing(html, cast)
    if (lacking.length > 0) {
      return yield* new BuildError({
        message: `tours/${facts.key}.json names what ${path} lacks: ${Array.join(lacking, ", ")}`
      })
    }
    yield* write(`c/${facts.key}.json`, yield* toJson(cast))
    yield* Ref.update((yield* Pages).casts, Number.increment)
  }
)

/** Renders a page and writes it with its `.md` twin, and its cast where its character's tours make one. */
export const emit = Effect.fn("docs/build/pages/emit")(function*(
  route: Omit<Route, "md"> & { readonly mdText: string },
  rendering: Effect.Effect<HtmlServer.Rendered<unknown>>,
  islands: ReadonlyArray<Island>,
  facts?: Character.Facts
) {
  const pages = yield* Pages
  const md = String.replace(route.file, /\.html$/, ".md")
  // The chunk fetches the cast named for the path it is on (castKey.ts): tours made for another path never play.
  if (facts !== undefined && facts.path !== route.path) {
    return yield* new BuildError({
      message: `${route.path}: its character's facts are for ${facts.path} (tours/${facts.key}.json)`
    })
  }
  const cast = facts === undefined ? Option.none() : yield* Character.castOf(facts)
  const r: Route = {
    path: route.path,
    file: route.file,
    md: `/${md}`,
    entries: route.entries,
    stylesheet: route.stylesheet,
    character: Option.isSome(cast)
  }
  const page = yield* rendered(route.path, rendering)
  const html = yield* document(page, islands, r)
  if (facts !== undefined && Option.isSome(cast)) yield* writeCast(route.path, facts, cast.value, html)
  yield* write(route.file, html)
  yield* write(md, route.mdText)
  yield* Ref.update(pages.routes, Array.append(r))
  if (r.stylesheet === uiSheet) yield* Ref.update(pages.onUi, Array.append(html))
})
