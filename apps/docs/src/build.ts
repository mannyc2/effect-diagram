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
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Problem from "effect-diagram/Problem"
import type * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Effect from "effect/Effect"
import { HtmlServer } from "effect/ui/html"
import { execSync } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { guides, sheetsOnly } from "../guides/index.ts"
import { allPath, areaPath, areas, type TypeKey } from "./areas.ts"
import catalogRows from "./catalog.json" with { type: "json" }
import * as Character from "./character/pages.ts"
import { designPages, FramePage, frames } from "./designPage.ts"
import {
  altOf,
  at,
  drawAlso,
  drawBlocks,
  type Drawing,
  firstSentence,
  forms,
  prepare,
  type Prepared,
  prepareExample,
  widths
} from "./draw.ts"
import { custom, type Example, formats, type From, ownTypeHref, ownTypeName } from "./Example.ts"
import {
  AllPage,
  type AreaContent,
  areaMd,
  AreaPage,
  type Card,
  examplesMd,
  type Forms,
  plateWidest,
  plateWidths,
  playHref,
  type TypeHead
} from "./examplesPage.ts"
import { appDir, examples as loadExamples, read } from "./files.ts"
import {
  GuideBlockView,
  GuidePage,
  guidePath,
  guidesMd,
  GuidesPage,
  guidesPath,
  lede as guidesLede,
  type Listed as ListedGuide,
  type Shown,
  title as guidesTitle
} from "./guidesPage.ts"
import { type HomeContent, homeMd, HomePage, installOf, plateId, roomId } from "./homePage.ts"
import * as Board from "./islands/Board.ts"
import * as CurveGuess from "./islands/CurveGuess.ts"
import { exportOf } from "./islands/exports.ts"
import * as Gallery from "./islands/Gallery.ts"
import * as Guess from "./islands/Guess.ts"
import * as Play from "./islands/Play.ts"
import * as Room from "./islands/Room.ts"
import * as Timing from "./islands/Timing.ts"
import { exampleMd, galleryMd, type Listed, llms, pageMd, playMd } from "./markdown.ts"
import type * as Page from "./Page.ts"
import { playProps } from "./playStart.ts"
import type { Entry } from "./search.ts"
import { typePage } from "./typePage.ts"
import { codecs, isKey, type Key, keys, names } from "./types.ts"
import { specs } from "./ui/registry.ts"
import * as Tokens from "./ui/tokens.ts"
import { DocumentPage, extension, GalleryPage, PlayPage, room, sheetColumn, SheetPage, type Site } from "./views.ts"

const started = performance.now()
const repo = join(appDir, "../..")
const dist = join(appDir, "dist")
const gen = join(appDir, ".build")
rmSync(dist, { recursive: true, force: true })
rmSync(gen, { recursive: true, force: true })
mkdirSync(gen, { recursive: true })

const write = (file: string, text: string | Uint8Array): void => {
  const full = join(dist, file)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, text)
}
const git = (args: string): string => execSync(`git ${args}`, { cwd: repo, encoding: "utf8" }).trim()
const json = (file: string): { readonly version: string } => JSON.parse(readFileSync(file, "utf8"))

const site: Site = {
  version: json(join(repo, "packages/effect-diagram/package.json")).version,
  effect: json(join(repo, "node_modules/effect/package.json")).version,
  commit: git("rev-parse --short=8 HEAD"),
  day: git("log -1 --format=%cs"),
  names
}

// THE GUIDES, which the sheets link to -------------------------------------------------------------------------------
// Each guide's page document (guides/index.ts), with its own types. A sheet links the guide that shows its example,
// else the first; no example is shown twice, by one guide or by two.

const guideDocs = guides.map((g) => ({ guide: g, doc: g.page(read), own: g.types ?? {} }))
/** Each example a guide shows, with the guide and the block that show it. */
const showing = new Map<string, { readonly doc: Page.Page; readonly block: string }>()
for (const { doc } of guideDocs) {
  for (const b of doc.blocks) {
    if (b._tag !== "shows") continue
    const other = showing.get(b.example)
    if (other !== undefined) {
      throw new Error(`${b.example} is shown twice: by ${other.doc.id}#${other.block} and ${doc.id}#${b.id}`)
    }
    showing.set(b.example, { doc, block: b.id })
  }
}
/** The guide that shows an example, else the first. */
const guideOf = (e: Example): { readonly id: string; readonly title: string } => {
  const doc = showing.get(e.id)?.doc ?? guideDocs[0]!.doc
  return { id: doc.id, title: doc.title }
}

// THE EXAMPLES -----------------------------------------------------------------------------------------------------

interface Built {
  readonly example: Example
  readonly key: Key | typeof custom
  readonly prepared: Prepared
  readonly forms: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
  readonly at: ReadonlyArray<{ readonly width: number; readonly drawn: Diagram.Drawn }>
}

// The 33 types in their order, then the examples' own types.
const order = (e: Example): [number, number, string] => [
  isKey(e.types[0]) ? keys.indexOf(e.types[0]) : keys.length,
  e.level,
  e.title
]
const byOrder = (a: Example, b: Example): number => {
  const [x, y] = [order(a), order(b)]
  return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2])
}

const examples = [...(await loadExamples())].sort(byOrder)
const built: ReadonlyArray<Built> = examples.map((example) => {
  const first = example.types[0]
  const key = isKey(first)
    ? first
    : first === custom && example.diagram !== undefined && !example.features.includes("drag")
    ? custom
    : undefined
  if (key === undefined) throw new Error(`example ${example.id}: ${first} is not a type, or custom with its diagram`)
  const prepared = prepareExample(example)
  return {
    example,
    key,
    prepared,
    forms: forms(prepared),
    at: widths.map((width) => ({ width, drawn: at(prepared, width) }))
  }
})

const fitOf = (b: Built) => b.at.map(({ drawn, width }) => ({ width, problems: drawn.problems }))

// THE GALLERY'S ENTRIES --------------------------------------------------------------------------------------------

interface Row {
  readonly id: string
  readonly title: string
  readonly types: ReadonlyArray<string>
  readonly features: ReadonlyArray<string>
  readonly level: number
  readonly source: { readonly cite: string; readonly url?: string }
  readonly story: string
  readonly group: string
  readonly needs?: string
}

/** Capabilities a catalog row waits for that the library has now: such a row is planned, not blocked. */
const met: ReadonlySet<string> = new Set(["CSV reader", "a capability not built"])

const fromOf = (cite: string): From =>
  /^own:/i.test(cite)
    ? "own"
    : /\b(RFC|W3C|WHATWG|ECMA|IETF|ISO|IEEE|Unicode|NIST|FIPS|OMG|BPMN)\b/.test(cite)
    ? "spec"
    : /\b(data|dataset|CSV|census|survey|NOAA|USGS|OpenStreetMap|Wikidata)\b/i.test(cite)
    ? "data"
    : "docs"

const planned = (r: Row): Entry => {
  const from = fromOf(r.source.cite)
  return {
    id: r.id,
    title: r.title,
    types: r.types.map((t) => (t === "git" ? "gitgraph" : t === "quadrantChart" ? "quadrant" : t)),
    features: r.features,
    level: r.level,
    from,
    // Own rows cite paths on main, which the rewrite moved: the source is the library's repository.
    cite: from === "own" ? "The library's own repository" : r.source.cite,
    ...(r.source.url === undefined ? {} : { url: r.source.url }),
    story: r.story,
    drawn: false,
    ...(r.needs === undefined || met.has(r.needs) ? {} : { needs: r.needs })
  }
}

/** The most of a text a card's head shows: its first six lines, cut to this many characters when they run longer. */
const headChars = 300
const headOf = (text: string): string => {
  const six = text.split("\n").slice(0, 6).join("\n")
  return six.length <= headChars ? six : `${six.slice(0, headChars - 1).trimEnd()}…`
}

const drawnEntry = (b: Built): Entry => {
  const e = b.example
  const scene = b.at[0]!.drawn.scene
  return {
    id: e.id,
    title: e.title,
    types: e.types,
    features: e.features,
    level: e.level,
    from: e.source.from,
    cite: e.source.cite,
    ...(e.source.url === undefined ? {} : { url: e.source.url }),
    story: e.story,
    drawn: true,
    head: headOf(e.text),
    size: [Math.round(scene.width), Math.round(scene.height)],
    alt: altOf(b.prepared)
  }
}

const builtById = new Map(built.map((b) => [b.example.id, b]))
// `character-recast` is out (the user: no "save as cast member"): it is not drawn, and not listed as planned either.
const rows = (catalogRows as ReadonlyArray<Row>).filter((r) => r.id !== "character-recast")
const entries: ReadonlyArray<Entry> = [
  ...rows.map((r) => {
    const b = builtById.get(r.id)
    return b === undefined ? planned(r) : drawnEntry(b)
  }),
  ...built.filter((b) => !rows.some((r) => r.id === b.example.id)).map(drawnEntry)
]

// RENDERING --------------------------------------------------------------------------------------------------------

interface Island {
  readonly key: string
  readonly rendered: HtmlServer.Rendered<unknown>
  /** A script of its own beside the state (a board's props). */
  readonly props?: string
  /**
   * It starts on first use (islands/load.ts): its state is a file of its own, which the place names in
   * `data-state` and the island fetches when it starts, so the page's first load carries none of it.
   */
  readonly deferred?: boolean
}

interface Route {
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

const routes: Array<Route> = []
/** Each generated entry, by the group it is bundled with (`bundles` below): its own name unless it shares one. */
const entryFiles = new Map<string, { readonly body: string; readonly group: string }>()
const entry = (name: string, body: string, group = name): string => {
  entryFiles.set(name, { body, group })
  return name
}

const run = <A>(effect: Effect.Effect<A>): Promise<A> => Effect.runPromise(effect)

/** An island's state as a file of its own, named by its content so a browser may keep it: its URL. */
const stateFile = (i: Island): string => {
  const text = HtmlServer.serializeState(i.rendered.state)
  const file = `assets/${i.key}-${createHash("sha256").update(text).digest("hex").slice(0, 10)}.json`
  write(file, text)
  return `/${file}`
}

/**
 * Fills each island's place with its rendered root; every place must be filled, and every island placed. The place
 * of an island that starts on first use names its state's file.
 */
const splice = (html: string, islands: ReadonlyArray<Island>): string => {
  const byKey = new Map(islands.map((i) => [i.key, i]))
  const used = new Set<string>()
  const out = html.replace(/<div ([^>]*\bdata-island="[A-Za-z]+"[^>]*)><\/div>/g, (_, attrs: string) => {
    const id = /\bid="([^"]+)"/.exec(attrs)?.[1] ?? ""
    const i = byKey.get(id)
    if (i === undefined) throw new Error(`no island rendered for the place ${id}`)
    used.add(id)
    const state = i.deferred === true ? ` data-state="${stateFile(i)}"` : ""
    return `<div ${attrs}${state}>${i.rendered.html}</div>`
  })
  for (const i of islands) if (!used.has(i.key)) throw new Error(`the island ${i.key} has no place`)
  return out
}

/** The drawings' face, preloaded on a page that draws inline: an image of a drawing (an `<img>`) cannot use it. */
const fontPreload = `<link rel="preload" href="/assets/fonts/geist-sub.woff2" as="font" type="font/woff2" crossorigin>`

/** Two boxes and an arrow, in the page itself, so no page asks for /favicon.ico. */
const icon = `<link rel="icon" href="data:image/svg+xml,${
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="2" y="9" width="10" height="14" rx="2" fill="#1d1b16"/><path d="M13 16h7" stroke="#1d1b16" stroke-width="2.5"/><rect x="20" y="9" width="10" height="14" rx="2" fill="none" stroke="#1d1b16" stroke-width="2.5"/></svg>`
  )
}">`

const document = (page: HtmlServer.Rendered<unknown>, islands: ReadonlyArray<Island>, route: Route): string => {
  const states = islands.filter((i) => i.deferred !== true).map((i) =>
    `<script type="application/json" id="${i.key}-state">${HtmlServer.serializeState(i.rendered.state)}</script>` +
    (i.props === undefined ? "" : `<script type="application/json" id="${i.key}-props">${i.props}</script>`)
  ).join("\n")
  return [
    "<!doctype html>",
    `<html ${page.htmlAttributes}>`,
    "<head>",
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<meta name="color-scheme" content="light dark">`,
    page.head,
    `<link rel="stylesheet" href="/${route.stylesheet ?? "assets/site.css"}">`,
    ...(page.html.includes(`class="ed-root`) ? [fontPreload] : []),
    icon,
    ...(route.md === undefined ? [] : [`<link rel="alternate" type="text/markdown" href="${route.md}">`]),
    ...route.entries.map((e) => `<script type="module" src="/assets/${e}.js"></script>`),
    "</head>",
    `<body ${page.bodyAttributes}>`,
    splice(page.html, islands),
    states,
    ...(route.character === true ? [CHARACTER_LOADER] : []),
    "</body>",
    "</html>",
    ""
  ].join("\n")
}

/** The design system's stylesheet, and the HTML of every page that loads it, whose classes it must all style. */
const uiSheet = "assets/ui.css"
const onUi: Array<string> = []

/** How every page renders: once, on the server, never hydrated. */
const once = { budget: 0, static: true } as const

// THE CHARACTER (step 14): its chunk loads after the page is idle, so it adds nothing to a first load. --------------

const CHARACTER_LOADER =
  `<script type="module">addEventListener("load",()=>(self.requestIdleCallback||setTimeout)(()=>import("/assets/character.js")))</script>`
let casts = 0

const emit = async (
  route: Omit<Route, "md"> & { readonly mdText: string },
  rendering: Effect.Effect<HtmlServer.Rendered<unknown>>,
  islands: ReadonlyArray<Island>,
  facts?: Character.Facts
): Promise<void> => {
  const md = route.file.replace(/\.html$/, ".md")
  // The chunk fetches the cast named for the path it is on (castKey.ts): tours made for another path never play.
  if (facts !== undefined && facts.path !== route.path) {
    throw new Error(`${route.path}: its character's facts are for ${facts.path} (tours/${facts.key}.json)`)
  }
  const cast = facts === undefined ? undefined : Character.castOf(facts)
  const r: Route = {
    path: route.path,
    file: route.file,
    md: `/${md}`,
    entries: route.entries,
    stylesheet: route.stylesheet,
    character: cast !== undefined
  }
  const page = await run(rendering)
  if (page.failures.length > 0) throw new Error(`${route.path}: ${JSON.stringify(page.failures)}`)
  const html = document(page, islands, r)
  if (cast !== undefined && facts !== undefined) {
    const lacking = Character.missing(html, cast)
    if (lacking.length > 0) {
      throw new Error(`tours/${facts.key}.json names what ${route.path} lacks: ${lacking.join(", ")}`)
    }
    write(`c/${facts.key}.json`, JSON.stringify(cast))
    casts++
  }
  write(route.file, html)
  write(md, route.mdText)
  routes.push(r)
  if (r.stylesheet === uiSheet) onUi.push(html)
}

const drawingsOf = (b: Built): Drawing => ({ _tag: "forms", forms: b.forms })

/** The islands an example may name (`island`), each starting on first use under its drawing. */
const sheetIslands: Readonly<
  Record<string, { readonly render: (key: string, e: Example) => Effect.Effect<HtmlServer.Rendered<unknown>> }>
> = { Timing }
/** The boards with the page's own drags, by the island an example with `drag` names: each in the board's place. */
const boardIslands: Readonly<
  Record<string, { readonly render: (key: string, props: Board.Props) => Effect.Effect<HtmlServer.Rendered<unknown>> }>
> = { CurveGuess, Guess }
const nameOf = (key: Key | typeof custom): string => (isKey(key) ? names[key] : ownTypeName)
/** The drawings each example adds under its own, as its sheet draws them: a guide that shows it draws the same. */
const alsoById = new Map<string, ReturnType<typeof drawAlso>>()

// An example's sheet ------------------------------------------------------------------------------------------------

for (const [i, b] of built.entries()) {
  const e = b.example
  const boardKey = e.features.includes("drag") && isKey(b.key) ? b.key : undefined
  const islands: Array<Island> = []
  const used: Array<string> = []
  const ownBoard = boardKey === undefined || e.island === undefined ? undefined : boardIslands[e.island]
  if (boardKey !== undefined) {
    const props: Board.Props = { model: b.prepared.checked, width: sheetColumn, label: e.title }
    islands.push({
      key: "board",
      rendered: await run(
        ownBoard === undefined ? Board.render("board", b.prepared.diagram, props) : ownBoard.render("board", props)
      ),
      props: Board.encodeProps(props)
    })
  }
  if (boardKey !== undefined && ownBoard !== undefined) {
    used.push(
      entry(`board-${e.island}`, `import { hydrateAll } from "../src/islands/${e.island}.ts"\nhydrateAll()\n`, "boards")
    )
  } else if (boardKey !== undefined) {
    used.push(entry(
      `board-${boardKey}`,
      `import { ${
        exportOf[boardKey]
      } } from "effect-diagram/types/${boardKey}"\nimport { hydrateAll } from "../src/islands/Board.ts"\nhydrateAll(${
        exportOf[boardKey]
      })\n`,
      "boards"
    ))
  }
  if (e.island !== undefined && ownBoard === undefined) {
    const own = sheetIslands[e.island]
    if (own === undefined) throw new Error(`example ${e.id}: no island ${e.island} under src/islands`)
    islands.push({
      key: e.island.toLowerCase(),
      rendered: await run(own.render(e.island.toLowerCase(), e)),
      deferred: true
    })
    used.push(entry(
      e.island.toLowerCase(),
      `import { onFirstUse } from "../src/islands/load.ts"\nonFirstUse(${
        JSON.stringify(e.island)
      }, false, () => import("../src/islands/${e.island}.ts"))\n`
    ))
  }
  write(`e/${e.id}.svg`, Svg.write(b.at[0]!.drawn.scene, { scheme: "auto" }))
  write(`e/${e.id}.${extension[e.format]}`, `${e.text}\n`)
  for (const d of e.data ?? []) write(`data/${d.file}`, d.text)
  const also = drawAlso(e, b.prepared)
  alsoById.set(e.id, also)
  await emit(
    {
      path: `/e/${e.id}`,
      file: `e/${e.id}.html`,
      entries: used,
      mdText: exampleMd({
        example: e,
        name: nameOf(b.key),
        key: b.key,
        guide: guideOf(e),
        found: b.prepared.found,
        fit: fitOf(b)
      })
    },
    HtmlServer.renderToHtml(
      SheetPage(site, {
        example: e,
        key: b.key,
        drawing: drawingsOf(b),
        also,
        found: b.prepared.found,
        fit: fitOf(b),
        prev: built[i - 1]?.example,
        next: built[i + 1]?.example,
        guide: guideOf(e),
        board: boardKey !== undefined,
        island: ownBoard === undefined ? e.island : undefined
      }),
      {},
      once
    ),
    islands,
    Character.sheetFacts(e.id, drawingsOf(b))
  )
}

// The type pages, from their page documents ------------------------------------------------------------------------

/** A type's one-liner: its first level-1 example in the catalog's order, which is the author's. */
const catalogIndex = new Map(rows.map((r, i) => [r.id, i]))
const place = (b: Built): number => catalogIndex.get(b.example.id) ?? rows.length
const oneLinerOf = (key: Key): Built | undefined =>
  built.filter((b) => b.key === key && b.example.level === 1).sort((x, y) => place(x) - place(y))[0]

// The room's island is the slider alone (its forms are the one-liner's, drawn here): every type page shares its code.
const roomProps = { width: 640, label: "Width" }
/**
 * A type page's forms for the room's morph (islands/RoomMorph.ts), which fetches them when the room first moves: the
 * one-liner's scenes as drawn here, in the order of their widths, without their description (the page holds it, and
 * the morph's frames are hidden from assistive technology), in a file named by its content. Its URL. A one-liner
 * with one form gets none: it never changes form, so nothing would play.
 */
const formsFile = (key: string, drawn: Built["forms"]): string => {
  const text = JSON.stringify(
    [...drawn].sort((a, b) => a.from - b.from).map((f) => ({ from: f.from, scene: { ...f.scene, description: "" } }))
  )
  const file = `assets/forms-${key}-${createHash("sha256").update(text).digest("hex").slice(0, 10)}.json`
  write(file, text)
  return `/${file}`
}
const roomEntry = entry(
  "room",
  `import { onFirstUse } from "../src/islands/load.ts"\nonFirstUse("Room", false, () => import("../src/islands/Room.ts"))\n`
)
// The room's morph (islands/RoomMorph.ts), which the room imports by URL when it first moves (Room.morphEntry): a
// group of its own, so it shares no chunk with the room's island. Bundled together, their common code splits into a
// chunk of its own, and the room's loader, which every type page loads up front, carries a preload map for it.
entry(Room.morphEntry, `export * from "../src/islands/RoomMorph.ts"\n`)

const typeDocs: Array<Page.Page> = []
for (const key of keys) {
  const oneLiner = oneLinerOf(key)
  if (oneLiner === undefined) throw new Error(`the ${key} type has no level-1 example to draw on its page`)
  const doc = typePage({ key, example: oneLiner.example, examples: entries.filter((e) => e.types.includes(key)) })
  typeDocs.push(doc)
  const drawings = drawBlocks(doc, {})
  const props = { ...roomProps, ...(oneLiner.forms.length > 1 ? { forms: formsFile(key, oneLiner.forms) } : {}) }
  const islands: Array<Island> = [{ key: "room", rendered: await run(Room.render("room", props)), deferred: true }]
  await emit(
    { path: `/t/${key}`, file: `t/${key}.html`, entries: [roomEntry], mdText: pageMd(doc) },
    HtmlServer.renderToHtml(
      DocumentPage(site, doc, drawings, new Map([["at-1440", (h) => room(h, oneLiner.forms)]])),
      {},
      once
    ),
    islands,
    Character.typeFacts(key, doc)
  )
}

// The old gallery and the playground ---------------------------------------------------------------------------------
// The old gallery keeps its search, its planned rows and its tours at /gallery, which no page links, until the guides
// hold the examples of a feature that only it lists; `/` is the homepage (below).

await emit(
  {
    path: "/gallery",
    file: "gallery.html",
    entries: [
      entry(
        "gallery",
        `import { asked, onFirstUse } from "../src/islands/load.ts"\nonFirstUse("Gallery", asked(${
          JSON.stringify(Gallery.searchKeys)
        }), () => import("../src/islands/Gallery.ts"))\n`
      )
    ],
    mdText: galleryMd(entries, names)
  },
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
  [{ key: "gallery", rendered: await run(Gallery.render("gallery", { entries, names })), deferred: true }],
  Character.galleryFacts
)

// The examples' pages, on the design system's stylesheet: /examples, every area's (areas.ts) examples by type, and a
// page for each area, its featured example drawn large and its types' examples on cards. They show the catalog's
// examples of a type, each group named for its type (or for types of their own); the rest show a feature (a look, a
// drag, a format) on a drawing another example has, and keep their sheets. Within a type, the cards go by level,
// then in the catalog's order, which is the author's. Every example of a type is in an area, and every area's
// featured example is one of its own.

const masonry = entry("masonry", `import "../src/islands/masonry.ts"\n`)
const roomWidth = entry("room-width", `import "../src/islands/roomWidth.ts"\n`)
/** The scripts a page on the design system's stylesheet loads: the masonry's, and the room's, where it has one. */
const uiEntries = (html: string): ReadonlyArray<string> => [
  ...(html.includes(`class="masonry"`) ? [masonry] : []),
  ...(html.includes(`class="room"`) ? [roomWidth] : [])
]
const typeGroups: ReadonlySet<string> = new Set([...Object.values(names), "Custom types"])
const groupOf = new Map(rows.map((r) => [r.id, r.group]))
const ofTypes = [...built].filter((b) => typeGroups.has(groupOf.get(b.example.id) ?? "")).sort((a, b) =>
  a.example.level - b.example.level || place(a) - place(b) || a.example.title.localeCompare(b.example.title)
)
const cardOf = (b: Built): Card => {
  const e = b.example
  const scene = b.at[0]!.drawn.scene
  return {
    id: e.id,
    title: e.title,
    story: e.story,
    type: b.key,
    href: playHref(e.id, e.format, b.key),
    src: `/e/${e.id}.svg`,
    width: Math.round(scene.width),
    height: Math.round(scene.height),
    alt: altOf(b.prepared)
  }
}
const headOfType = (key: TypeKey): TypeHead =>
  key === custom
    ? {
      key,
      name: "Custom types",
      use: "Diagrams none of the 33 types draws, each a type of its own made with the library's API: a Schema for " +
        "its model, and a drawing.",
      href: ownTypeHref
    }
    : {
      key,
      name: names[key],
      use: firstSentence(codecs[key].diagram.guide.use),
      href: `/t/${key}`
    }
/**
 * A featured drawing's forms: the library's, as far as the plate is wide, and the drawing at each of the plate's
 * widths (examplesPage.ts) where that is a quarter wider than the library's form there, as a chart drawn wide is.
 */
const featuredForms = (b: Built): Forms => {
  const own = b.forms.filter((f) => f.from <= plateWidest)
  const shownAt = (width: number) => own.filter((f) => f.from <= width).at(-1) ?? own[0]!
  const wider = plateWidths.map((width) => ({ from: width, scene: at(b.prepared, width).scene }))
    .filter((f) => f.scene.width > shownAt(f.from).scene.width * 1.25)
  return [...own, ...wider].sort((x, y) => x.from - y.from)
}
const contents: ReadonlyArray<AreaContent> = areas.map((area) => {
  const featured = ofTypes.find((b) => b.example.id === area.featured)
  if (featured === undefined || !area.types.includes(featured.key)) {
    throw new Error(`the ${area.slug} area features ${area.featured}, which is none of its examples`)
  }
  return {
    area,
    featured: { card: cardOf(featured), forms: featuredForms(featured) },
    types: area.types.map((key) => ({ head: headOfType(key), cards: ofTypes.filter((b) => b.key === key).map(cardOf) }))
  }
})
const inAreas = new Set(contents.flatMap((c) => c.types.flatMap((t) => t.cards.map((card) => card.id))))
const outside = ofTypes.filter((b) => !inAreas.has(b.example.id)).map((b) => b.example.id)
if (outside.length > 0) throw new Error(`examples in no area: ${outside.join(", ")}`)
const examplesBuilt = { commit: site.commit, day: site.day, effect: site.effect }
await emit(
  {
    path: allPath,
    file: `${allPath.slice(1)}.html`,
    entries: [masonry],
    stylesheet: uiSheet,
    mdText: examplesMd(contents)
  },
  HtmlServer.renderToHtml(AllPage(examplesBuilt, contents), {}, once),
  []
)
for (const content of contents) {
  const path = areaPath(content.area)
  await emit(
    { path, file: `${path.slice(1)}.html`, entries: [masonry], stylesheet: uiSheet, mdText: areaMd(content) },
    HtmlServer.renderToHtml(AreaPage(examplesBuilt, content), {}, once),
    []
  )
}

// The homepage (homePage.ts), on the design system's stylesheet: an example of a type on a plate beside its Mermaid,
// one in the room with every form it has and the file a change of form plays between, the install and the first
// drawing as the package's README and its tests have them, and each area's featured example but the plate's on a
// card. An example the homepage names that is no example of a type, or whose text is not Mermaid, fails the build.

const ofType = (id: string): Built => {
  const b = ofTypes.find((x) => x.example.id === id)
  if (b === undefined) throw new Error(`the homepage draws ${id}, which is no example of a type`)
  return b
}
const mermaidOf = (b: Built): string => {
  if (b.example.format !== "mermaid") throw new Error(`the homepage shows ${b.example.id}'s text as Mermaid`)
  return b.example.text
}
const install = installOf(readFileSync(join(repo, "packages/effect-diagram/README.md"), "utf8"))
if (install === undefined) throw new Error("the package's README has no sh block under its ## Install")
const [plated, roomed] = [ofType(plateId), ofType(roomId)]
const home: HomeContent = {
  plate: { card: cardOf(plated), forms: featuredForms(plated), text: mermaidOf(plated) },
  room: { card: cardOf(roomed), forms: roomed.forms, file: formsFile(roomId, roomed.forms) },
  install,
  first: { name: "first-drawing.ts", code: readFileSync(join(repo, "bench/fixtures/first-drawing.ts"), "utf8").trim() },
  examples: areas.filter((a) => a.featured !== plateId && !a.types.includes(custom)).map((a) =>
    cardOf(ofType(a.featured))
  )
}
await emit(
  { path: "/", file: "index.html", entries: [masonry, roomWidth], stylesheet: uiSheet, mdText: homeMd(home) },
  HtmlServer.renderToHtml(HomePage(examplesBuilt, home), {}, once),
  []
)

// The guides (guides/index.ts), on the design system's stylesheet: /guides, every guide on a card under its group,
// and a page for each. A guide shows the catalog's examples of a feature by id, each drawn as its sheet draws it,
// with the drawings it adds. Every example of a feature is in a guide but those that show what only their sheet has
// (`sheetsOnly`: the character, the live timing). A guide that shows what is no example, or an example of a feature
// that is in no guide, fails the build.

const ofTypeIds: ReadonlySet<string> = new Set(ofTypes.map((b) => b.example.id))
const unshown = built.filter((b) =>
  !ofTypeIds.has(b.example.id) && !showing.has(b.example.id) && !sheetsOnly.includes(b.example.id)
)
if (unshown.length > 0) {
  throw new Error(`examples of a feature in no guide: ${unshown.map((b) => b.example.id).join(", ")}`)
}
const strayOnly = sheetsOnly.filter((id) => !builtById.has(id) || ofTypeIds.has(id) || showing.has(id))
if (strayOnly.length > 0) {
  throw new Error(`sheetsOnly names what is no example of a feature, or one a guide shows: ${strayOnly.join(", ")}`)
}
const shownById = new Map<string, Shown>()
for (const [id, { block, doc }] of showing) {
  const b = builtById.get(id)
  if (b === undefined) throw new Error(`guide ${doc.id}: block ${block} shows ${id}, which is no example`)
  const e = b.example
  shownById.set(id, {
    example: e,
    drawing: drawingsOf(b),
    alt: altOf(b.prepared),
    also: alsoById.get(id) ?? [],
    href: playHref(e.id, e.format, b.key),
    file: `${e.id}.${extension[e.format]}`
  })
}
const shown = (id: string): Shown | undefined => shownById.get(id)
const shownDrawing = (id: string): Drawing | undefined => shownById.get(id)?.drawing

const keyOf = (type: string | undefined): Key | undefined => (type !== undefined && isKey(type) ? type : undefined)
/** The types a guide draws, in its order, for its card: each example's first type, then each diagram's. */
const typesOf = (doc: Page.Page, own: Readonly<Record<string, Diagram.Any>>): ReadonlyArray<Key | typeof custom> => {
  const out: Array<Key | typeof custom> = []
  for (const b of doc.blocks) {
    const type = b._tag === "shows"
      ? builtById.get(b.example)?.key
      : b._tag !== "diagram" && b._tag !== "example"
      ? undefined
      : b.diagram.type !== undefined && own[b.diagram.type] !== undefined
      ? custom
      : prepare(b.diagram.format, b.diagram.text, keyOf(b.diagram.type)).diagram.name
    if (type !== undefined && (type === custom || isKey(type)) && !out.includes(type)) out.push(type)
  }
  return out
}
const listedGuides: ReadonlyArray<ListedGuide> = guideDocs.map(({ doc, guide, own }) => ({
  doc,
  group: guide.group,
  types: typesOf(doc, own)
}))

const guidesPage = await run(HtmlServer.renderToHtml(GuidesPage(examplesBuilt, listedGuides), {}, once))
await emit(
  {
    path: guidesPath,
    file: `${guidesPath.slice(1)}.html`,
    entries: uiEntries(guidesPage.html),
    stylesheet: uiSheet,
    mdText: guidesMd(listedGuides)
  },
  Effect.succeed(guidesPage),
  []
)
for (const { doc, own } of guideDocs) {
  const path = guidePath(doc.id)
  const drawn = { drawings: drawBlocks(doc, own, shownDrawing), shown }
  const page = await run(HtmlServer.renderToHtml(GuidePage(examplesBuilt, listedGuides, doc, drawn), {}, once))
  await emit(
    {
      path,
      file: `${path.slice(1)}.html`,
      entries: uiEntries(page.html),
      stylesheet: uiSheet,
      mdText: pageMd(doc, (id) => builtById.get(id)?.example)
    },
    Effect.succeed(page),
    [],
    Character.guideFacts(doc, own, shownDrawing, GuideBlockView(shown))
  )
}

/** A type's reader for the playground, a module of its own that its entry imports when a text names the type. */
const playType = (key: Key): string => {
  const name = `play-${key}`
  writeFileSync(join(gen, `${name}.ts`), `export { mermaid as codec } from "effect-diagram/types/${key}/mermaid"\n`)
  return name
}

await emit(
  {
    path: "/play",
    file: "play.html",
    entries: [
      entry(
        "play",
        `import { asked, onFirstUse } from "../src/islands/load.ts"\nimport { fromExample } from "../src/islands/playExample.ts"\nawait fromExample()\nconst loaders = {\n  read: () => import("../src/islands/PlayRead.ts"),\n  types: {\n${
          keys.map((k) => `    ${JSON.stringify(k)}: () => import("./${playType(k)}.ts")`).join(",\n")
        }\n  }\n}\nonFirstUse("Play", asked(${
          JSON.stringify(Play.searchKeys)
        }), () => import("../src/islands/Play.ts").then((m) => ({ start: m.start(loaders) })))\n`
      )
    ],
    mdText: playMd(formats)
  },
  HtmlServer.renderToHtml(PlayPage(site), {}, once),
  [{ key: "play", rendered: await run(Play.render("play", playProps())), deferred: true }],
  Character.playFacts
)

// The design system (internal): /design and a page for each component, on the design system's own stylesheet, with
// no `.md` twin and no place in llms.txt. A component that holds a page's landmarks is drawn as a page of its own,
// a frame, which no route lists. Every class a page writes is one the stylesheet styles, or the library's.

const designed: Array<string> = []
const designRoute = (path: string, file: string, html: string): Route => ({
  path,
  file,
  entries: uiEntries(html),
  stylesheet: uiSheet
})
for (const d of designPages({ commit: site.commit, day: site.day, effect: site.effect })) {
  const page = await run(HtmlServer.renderToHtml(d.page, {}, once))
  if (page.failures.length > 0) throw new Error(`${d.path}: ${JSON.stringify(page.failures)}`)
  const r = designRoute(d.path, d.file, page.html)
  const html = document(page, [], r)
  write(d.file, html)
  designed.push(html)
  routes.push(r)
}
for (const f of frames()) {
  const page = await run(HtmlServer.renderToHtml(FramePage(f), {}, once))
  if (page.failures.length > 0) throw new Error(`${f.file}: ${JSON.stringify(page.failures)}`)
  const html = document(page, [], designRoute(`/${f.file}`, f.file, page.html))
  write(f.file, html)
  designed.push(html)
}

// llms.txt -----------------------------------------------------------------------------------------------------------

const listed = (path: string, title: string, about: string): Listed => ({ path, title, about })
write(
  "llms.txt",
  llms([
    {
      name: "Start",
      pages: [
        listed("/index.md", "effect-diagram", "what it does, how to install it, and a first drawing"),
        listed("/examples.md", "Examples", "every example by area and type, each with its text")
      ]
    },
    {
      name: "Guides",
      pages: [
        listed(`${guidesPath}.md`, guidesTitle, guidesLede),
        ...guideDocs.map(({ doc }) => listed(`${guidePath(doc.id)}.md`, doc.title, doc.lede))
      ]
    },
    { name: "Types", pages: typeDocs.map((d) => listed(`/t/${d.id}.md`, d.title, d.lede)) },
    { name: "Examples", pages: built.map((b) => listed(`/e/${b.example.id}.md`, b.example.title, b.example.story)) },
    { name: "Tools", pages: [listed("/play.md", "Playground", "text in, the drawing and its problems out")] }
  ])
)

// The browser's files ------------------------------------------------------------------------------------------------

for (const [name, { body }] of entryFiles) writeFileSync(join(gen, `${name}.ts`), body)
const browser = {
  outdir: join(dist, "assets"),
  target: "browser" as const,
  format: "esm" as const,
  minify: true,
  conditions: ["@effect-diagram/source", "production"]
}
// Each group on its own, with its chunks split among its entries: the boards' pages share theirs, and an island that
// starts on first use (the gallery, the room, the playground with its readers) splits only its own. Built together,
// the islands' chunks (the playground's 33 readers above all) cut the boards' shared code into more and smaller
// chunks, about 5 KB more on each board's page. The price is a copy of Effect for each group.
const groups = new Map<string, Array<string>>()
for (const [name, { group }] of entryFiles) groups.set(group, [...(groups.get(group) ?? []), name])
const bundles = await Promise.all([...groups.values()].map((names) =>
  Bun.build({
    ...browser,
    entrypoints: names.map((name) => join(gen, `${name}.ts`)),
    splitting: true,
    naming: { entry: "[name].js", chunk: "chunk-[hash].js" }
  })
))
for (const b of bundles) if (!b.success) throw new AggregateError(b.logs, "the browser bundle failed")
// The character's chunk: one file of its own, which the inline loader imports after idle and no page loads
// statically. It is bundled apart from the pages' scripts so that it leaves their chunks as they were: built with
// them, it split the chunks the islands share and added about 4 KB to each island page's first load (r10 §10's rule
// 6: nothing added to a first load). The price is its own copy of Effect, loaded after idle.
writeFileSync(join(gen, "character.ts"), `import "../src/character/main.ts"\n`)
const character = await Bun.build({
  ...browser,
  entrypoints: [join(gen, "character.ts")],
  splitting: false,
  naming: { entry: "[name].js" }
})
if (!character.success) throw new AggregateError(character.logs, "the character's bundle failed")
// No script ships development code: Effect UI's development checks or hot reload, or a devtools client.
const development = [
  ["unmounted and mounted again in the same flush", "Effect UI's development checks (#ui/dev)"],
  ["[effect/ui] hot reload", "Effect UI's hot reload (#ui/hot)"],
  ["effect/ui/devtools", "Effect UI's devtools hook"],
  ["ws://localhost:34437", "Effect's devtools client (effect/devtools)"]
] as const
const held = (await Promise.all([...bundles.flatMap((b) => b.outputs), ...character.outputs].map(async (output) => {
  const text = await output.text()
  return development.filter(([marker]) => text.includes(marker)).map(([, what]) => `${output.path} holds ${what}`)
}))).flat()
if (held.length > 0) throw new Error(`the docs' scripts hold development code:\n${held.join("\n")}`)

const minify = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{};])\s*/g, "$1").trim()
write("assets/site.css", minify(read("src/style.css")))
// The design system's stylesheet: the foundations, the page's ground, then each component's own, in /design's order.
const ui = minify([Tokens.css(), read("src/ui/base.css"), ...specs.map((s) => read(`src/ui/${s.name}.css`))].join("\n"))
write(uiSheet, ui)
const styled = new Set([...ui.matchAll(/\.(-?[a-z_][\w-]*)/g)].map((m) => m[1]!))
const stray = [
  ...new Set(
    [...onUi, ...designed].flatMap((html) =>
      [...html.matchAll(/\bclass="([^"]*)"/g)].flatMap((m) => m[1]!.split(/\s+/))
    )
  )
]
  .filter((c) => c !== "" && !styled.has(c) && !c.startsWith("ed-"))
if (stray.length > 0) throw new Error(`pages on ui.css write classes it never styles: ${stray.join(", ")}`)
mkdirSync(join(dist, "assets/fonts"), { recursive: true })
for (const font of ["geist-sub.woff2", "geist-latin.woff2", "geist-mono-latin.woff2"]) {
  copyFileSync(join(repo, "packages/effect-diagram/fonts", font), join(dist, "assets/fonts", font))
}
copyFileSync(join(appDir, "src/ui/fonts/fraunces-display.woff2"), join(dist, "assets/fonts/fraunces-display.woff2"))
copyFileSync(join(appDir, "src/ui/fonts/OFL.txt"), join(dist, "assets/fonts/fraunces-OFL.txt"))

// The manifest: each page's files (its HTML, the stylesheet, every script it loads, followed through static imports)
// and its bytes, those files gzipped at level 6 and summed (scripts/lazy.ts reads the playground's).
const imports = (file: string): ReadonlyArray<string> =>
  [...readFileSync(join(dist, "assets", file), "utf8").matchAll(/(?:from|import)\s*(\(\s*)?"\.\/([^"]+\.js)"/g)]
    .filter((m) => m[1] === undefined).map((m) => m[2]!)
const closure = (names: ReadonlyArray<string>): ReadonlyArray<string> => {
  const seen = new Set<string>()
  const visit = (file: string): void => {
    if (seen.has(file)) return
    seen.add(file)
    for (const next of imports(file)) visit(next)
  }
  for (const name of names) visit(`${name}.js`)
  return [...seen].sort()
}
const gzip = (file: string): number => Bun.gzipSync(readFileSync(join(dist, file)), { level: 6 }).length
const pages = Object.fromEntries(routes.map((r) => {
  const files = [r.file, r.stylesheet ?? "assets/site.css", ...closure(r.entries).map((f) => `assets/${f}`)]
  return [r.path, { files, bytes: files.reduce((sum, f) => sum + gzip(f), 0) }]
}))
write("pages.json", `${JSON.stringify({ commit: site.commit, pages }, null, 2)}\n`)

const total = Object.values(pages).reduce((sum, p) => sum + p.bytes, 0)
console.log(
  `docs: ${routes.length} pages (${built.length} examples, ${typeDocs.length} types, ${guideDocs.length} guides, ` +
    `${designed.length} design pages and frames), ` +
    `${bundles.reduce((n, b) => n + b.outputs.length, character.outputs.length)} scripts, ${
      Math.round(total / routes.length)
    } B gzip a page on average, ${casts} casts, ` +
    `in ${((performance.now() - started) / 1000).toFixed(1)} s`
)
