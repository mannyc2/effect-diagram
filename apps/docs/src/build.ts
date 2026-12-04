/**
 * `bun run docs:build`: every route prerendered with `HtmlServer.renderToHtml` into apps/docs/dist, each with its
 * `.md` twin, and `/llms.txt` listing them. Pages render once on the server and ship no script of their own:
 * drawings are SVG. Only islands hydrate (the gallery's search, the playground, a type page's room, a board): each
 * renders as its own keyed root, spliced into the place its page left, with its state in a
 * script beside it, and its generated entry is bundled by Bun with the production condition (no devtools).
 *
 * dist/pages.json maps each page to the files it loads, for the bytes gate (bench/gates/bytes.ts --docs).
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Problem from "effect-diagram/Problem"
import type * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Effect from "effect/Effect"
import { HtmlServer } from "effect/ui/html"
import { execSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { plain, types as plainTypes } from "../guides/plain.ts"
import catalogRows from "./catalog.json" with { type: "json" }
import * as Character from "./character/pages.ts"
import { at, drawBlocks, type Drawing, forms, prepare, type Prepared, widths } from "./draw.ts"
import { type Example, formats, type From } from "./Example.ts"
import { appDir, examples as loadExamples, read } from "./files.ts"
import * as Board from "./islands/Board.ts"
import { exportOf } from "./islands/exports.ts"
import * as Gallery from "./islands/Gallery.ts"
import * as Play from "./islands/Play.ts"
import * as Room from "./islands/Room.ts"
import { exampleMd, galleryMd, type Listed, llms, pageMd, playMd } from "./markdown.ts"
import type * as Page from "./Page.ts"
import type { Entry } from "./search.ts"
import { typePage } from "./typePage.ts"
import { isKey, type Key, keys, names } from "./types.ts"
import {
  BlockView,
  DocumentPage,
  extension,
  GalleryPage,
  island,
  PlayPage,
  sheetColumn,
  SheetPage,
  type Site
} from "./views.ts"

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

const guides: ReadonlyArray<{ readonly doc: Page.Page; readonly own: Readonly<Record<string, Diagram.Any>> }> = [
  { doc: plain(read), own: plainTypes }
]
/** The guide an example names, else the plain one. */
const guideOf = (e: Example): { readonly id: string; readonly title: string } => {
  const g = guides.find((x) => x.doc.id === (e.guide ?? "plain"))
  if (g === undefined) throw new Error(`example ${e.id}: no guide ${e.guide}`)
  return { id: g.doc.id, title: g.doc.title }
}

// THE EXAMPLES -----------------------------------------------------------------------------------------------------

interface Built {
  readonly example: Example
  readonly key: Key
  readonly prepared: Prepared
  readonly forms: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
  readonly at: ReadonlyArray<{ readonly width: number; readonly drawn: Diagram.Drawn }>
}

const order = (e: Example): [number, number, string] => [keys.indexOf(e.types[0] as Key), e.level, e.title]
const byOrder = (a: Example, b: Example): number => {
  const [x, y] = [order(a), order(b)]
  return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2])
}

const examples = [...(await loadExamples())].sort(byOrder)
const built: ReadonlyArray<Built> = examples.map((example) => {
  const key = example.types[0]
  if (!isKey(key)) throw new Error(`example ${example.id}: ${key} is not a type`)
  const prepared = prepare(example.format, example.text, key)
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
    head: e.text.split("\n").slice(0, 6).join("\n"),
    size: [Math.round(scene.width), Math.round(scene.height)]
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
}

interface Route {
  /** The URL path: `/`, `/e/<id>`. */
  readonly path: string
  readonly file: string
  readonly md: string
  readonly entries: ReadonlyArray<string>
  /** The page has tours: its cast is at /c/<key>.json, and an inline loader imports the character after idle. */
  readonly character?: boolean | undefined
}

const routes: Array<Route> = []
const entryFiles = new Map<string, string>()
const entry = (name: string, body: string): string => {
  entryFiles.set(name, body)
  return name
}

const run = <A>(effect: Effect.Effect<A>): Promise<A> => Effect.runPromise(effect)

/** Fills each island's place with its rendered root; every place must be filled, and every island placed. */
const splice = (html: string, islands: ReadonlyArray<Island>): string => {
  const byKey = new Map(islands.map((i) => [i.key, i]))
  const used = new Set<string>()
  const out = html.replace(/<div ([^>]*\bdata-island="[A-Za-z]+"[^>]*)><\/div>/g, (_, attrs: string) => {
    const id = /\bid="([^"]+)"/.exec(attrs)?.[1] ?? ""
    const i = byKey.get(id)
    if (i === undefined) throw new Error(`no island rendered for the place ${id}`)
    used.add(id)
    return `<div ${attrs}>${i.rendered.html}</div>`
  })
  for (const i of islands) if (!used.has(i.key)) throw new Error(`the island ${i.key} has no place`)
  return out
}

const fontPreload = `<link rel="preload" href="/assets/fonts/geist-sub.woff2" as="font" type="font/woff2" crossorigin>`

/** Two boxes and an arrow, in the page itself, so no page asks for /favicon.ico. */
const icon = `<link rel="icon" href="data:image/svg+xml,${
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="2" y="9" width="10" height="14" rx="2" fill="#1d1b16"/><path d="M13 16h7" stroke="#1d1b16" stroke-width="2.5"/><rect x="20" y="9" width="10" height="14" rx="2" fill="none" stroke="#1d1b16" stroke-width="2.5"/></svg>`
  )
}">`

const document = (page: HtmlServer.Rendered<unknown>, islands: ReadonlyArray<Island>, route: Route): string => {
  const states = islands.map((i) =>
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
    `<link rel="stylesheet" href="/assets/site.css">`,
    fontPreload,
    icon,
    `<link rel="alternate" type="text/markdown" href="${route.md}">`,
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

/** How every page renders: once, on the server, never hydrated. */
const once = { budget: 0, static: true } as const

// THE CHARACTER (step 14): its chunk loads after the page is idle, so it adds nothing to a first load. --------------

const CHARACTER_LOADER =
  `<script type="module">addEventListener("load",()=>(self.requestIdleCallback||setTimeout)(()=>import("/assets/character.js")))</script>`
const toursOf = (key: string): unknown => {
  const file = join(appDir, "tours", `${key}.json`)
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined
}
/** Each block an edit adds or changes, rendered as its page renders it (a static render finishes synchronously). */
const renderBlocks = (own: Readonly<Record<string, Diagram.Any>>) =>
(doc: Page.Page, ids: ReadonlyArray<string>): Readonly<Record<string, string>> => {
  const drawings = drawBlocks(doc, own)
  return Object.fromEntries(
    doc.blocks.filter((x) => ids.includes(x.id)).map((b) => [
      b.id,
      // A drawing's form classes (`ed-r<i>-<from>`) are the same on every drawing, so a block put into a page that
      // has other drawings gets its own, or their container rules would show its forms too.
      Effect.runSync(HtmlServer.renderToHtml(BlockView(doc, drawings, b), {}, once)).html
        .replace(/\bed-r(\d+)-(\d+)\b/g, (_, i: string, from: string) => `ed-r${i}-${from}-${b.id}`)
    ])
  )
}
/** A page's cast, when it has tours: checked against what the page has (a tour naming what it lacks fails the build). */
const castOf = (facts: Character.Facts): Character.Cast | undefined => {
  const file = toursOf(facts.key)
  return file === undefined ? undefined : Character.cast(facts, file, renderBlocks(facts.own ?? {}))
}
let casts = 0

const emit = async (
  route: Omit<Route, "md"> & { readonly mdText: string },
  rendering: Effect.Effect<HtmlServer.Rendered<unknown>>,
  islands: ReadonlyArray<Island>,
  facts?: Character.Facts
): Promise<void> => {
  const md = route.file.replace(/\.html$/, ".md")
  const cast = facts === undefined ? undefined : castOf(facts)
  const r: Route = { path: route.path, file: route.file, md: `/${md}`, entries: route.entries, character: cast !== undefined }
  const page = await run(rendering)
  if (page.failures.length > 0) throw new Error(`${route.path}: ${JSON.stringify(page.failures)}`)
  const html = document(page, islands, r)
  if (cast !== undefined && facts !== undefined) {
    const lacking = Character.missing(html, cast)
    if (lacking.length > 0) throw new Error(`tours/${facts.key}.json names what ${route.path} lacks: ${lacking.join(", ")}`)
    write(`c/${facts.key}.json`, JSON.stringify(cast))
    casts++
  }
  write(route.file, html)
  write(md, route.mdText)
  routes.push(r)
}

const drawingsOf = (b: Built): Drawing => ({ _tag: "forms", forms: b.forms })

// An example's sheet ------------------------------------------------------------------------------------------------

for (const [i, b] of built.entries()) {
  const e = b.example
  const isBoard = e.features.includes("drag")
  const islands: Array<Island> = []
  const used: Array<string> = []
  if (isBoard) {
    const props: Board.Props = { model: b.prepared.checked, width: sheetColumn, label: e.title }
    islands.push({
      key: "board",
      rendered: await run(Board.render("board", b.prepared.diagram, props)),
      props: Board.encodeProps(props)
    })
    used.push(entry(
      `board-${b.key}`,
      `import { ${
        exportOf[b.key]
      } } from "effect-diagram/types/${b.key}"\nimport { hydrateAll } from "../src/islands/Board.ts"\nhydrateAll(${
        exportOf[b.key]
      })\n`
    ))
  }
  write(`e/${e.id}.svg`, Svg.write(b.at[0]!.drawn.scene, { scheme: "auto" }))
  write(`e/${e.id}.${extension[e.format]}`, `${e.text}\n`)
  for (const d of e.data ?? []) write(`data/${d.file}`, d.text)
  await emit(
    {
      path: `/e/${e.id}`,
      file: `e/${e.id}.html`,
      entries: used,
      mdText: exampleMd({
        example: e,
        name: names[b.key],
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
        found: b.prepared.found,
        fit: fitOf(b),
        prev: built[i - 1]?.example,
        next: built[i + 1]?.example,
        guide: guideOf(e),
        board: isBoard
      }),
      {},
      once
    ),
    islands,
    {
      key: `e-${e.id}`,
      path: `/e/${e.id}`,
      blocks: [
        { id: "drawing", kind: "diagram", drawing: drawingsOf(b) },
        { id: "source-h", kind: "heading" },
        { id: "source", kind: "code" },
        { id: "cite-h", kind: "heading" },
        { id: "found-h", kind: "heading" }
      ],
      ui: ["dock"]
    }
  )
}

// Page documents: the guides and the type pages ----------------------------------------------------------------------

for (const { doc, own } of guides) {
  await emit(
    { path: `/g/${doc.id}`, file: `g/${doc.id}.html`, entries: [], mdText: pageMd(doc) },
    HtmlServer.renderToHtml(DocumentPage(site, doc, drawBlocks(doc, own)), {}, once),
    [],
    { key: `g-${doc.id}`, path: `/g/${doc.id}`, blocks: Character.documentBlocks(doc, own), ui: ["dock"], doc, own }
  )
}

/** A type's one-liner: its first level-1 example in the catalog's order, which is the author's. */
const catalogIndex = new Map(rows.map((r, i) => [r.id, i]))
const place = (b: Built): number => catalogIndex.get(b.example.id) ?? rows.length
const oneLinerOf = (key: Key): Built | undefined =>
  built.filter((b) => b.key === key && b.example.level === 1).sort((x, y) => place(x) - place(y))[0]

const typeDocs: Array<Page.Page> = []
for (const key of keys) {
  const oneLiner = oneLinerOf(key)
  if (oneLiner === undefined) throw new Error(`the ${key} type has no level-1 example to draw on its page`)
  const mine = built.filter((b) => b.example.types.includes(key))
  const counts = new Map<string, { code: string; severity: Problem.Severity; count: number }>()
  for (const b of mine) {
    for (const p of [...b.prepared.found, ...b.at.flatMap((a) => a.drawn.problems)]) {
      const known = counts.get(p.code)
      counts.set(p.code, { code: p.code, severity: p.severity, count: (known?.count ?? 0) + 1 })
    }
  }
  const doc = typePage({
    key,
    example: oneLiner.example,
    examples: entries.filter((e) => e.types.includes(key)),
    codes: [...counts.values()].sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
  })
  typeDocs.push(doc)
  const drawings = drawBlocks(doc, {})
  const islands: Array<Island> = []
  islands.push({
    key: "room",
    rendered: await run(
      Room.render("room", oneLiner.prepared.diagram, { model: oneLiner.prepared.checked, width: 640, label: "Width" })
    )
  })
  const room = entry(
    `room-${key}`,
    `import { ${
      exportOf[key]
    } } from "effect-diagram/types/${key}"\nimport { hydrate } from "../src/islands/Room.ts"\nimport { each } from "../src/islands/each.ts"\neach("Room", hydrate(${
      exportOf[key]
    }))\n`
  )
  await emit(
    { path: `/t/${key}`, file: `t/${key}.html`, entries: [room], mdText: pageMd(doc) },
    HtmlServer.renderToHtml(
      DocumentPage(site, doc, drawings, new Map([["at-1440", (h) => island(h, "Room", "room")]])),
      {},
      once
    ),
    islands,
    { key: `t-${key}`, path: `/t/${key}`, blocks: Character.documentBlocks(doc, {}), ui: ["dock"], doc }
  )
}

// The gallery and the playground -------------------------------------------------------------------------------------

await emit(
  {
    path: "/",
    file: "index.html",
    entries: [
      entry(
        "gallery",
        `import { hydrate } from "../src/islands/Gallery.ts"\nimport { each } from "../src/islands/each.ts"\neach("Gallery", hydrate)\n`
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
  [{ key: "gallery", rendered: await run(Gallery.render("gallery", { entries, names })) }],
  {
    key: "index",
    path: "/",
    blocks: [
      { id: "lede", kind: "region", height: 260 },
      { id: "facts", kind: "region", height: 140 },
      { id: "gallery", kind: "region", height: 1400 }
    ],
    ui: ["search", "dock"]
  }
)

await emit(
  {
    path: "/play",
    file: "play.html",
    entries: [
      entry(
        "play",
        `import { hydrate } from "../src/islands/Play.ts"\nimport { each } from "../src/islands/each.ts"\neach("Play", hydrate)\n`
      )
    ],
    mdText: playMd(formats)
  },
  HtmlServer.renderToHtml(PlayPage(site), {}, once),
  [{ key: "play", rendered: await run(Play.render("play")) }],
  { key: "play", path: "/play", blocks: [{ id: "play", kind: "region", height: 600 }], ui: ["play", "play-out", "dock"] }
)

// llms.txt -----------------------------------------------------------------------------------------------------------

const listed = (path: string, title: string, about: string): Listed => ({ path, title, about })
write(
  "llms.txt",
  llms([
    { name: "Start", pages: [listed("/index.md", "Examples", "every example, drawn or planned")] },
    { name: "Guides", pages: guides.map(({ doc }) => listed(`/g/${doc.id}.md`, doc.title, doc.lede)) },
    { name: "Types", pages: typeDocs.map((d) => listed(`/t/${d.id}.md`, d.title, d.lede)) },
    { name: "Examples", pages: built.map((b) => listed(`/e/${b.example.id}.md`, b.example.title, b.example.story)) },
    { name: "Tools", pages: [listed("/play.md", "Playground", "text in, the drawing and its problems out")] }
  ])
)

// The browser's files ------------------------------------------------------------------------------------------------

// The character's chunk: an entry no page loads statically (the inline loader imports it after idle).
entry("character", `import "../src/character/main.ts"\n`)
for (const [name, body] of entryFiles) writeFileSync(join(gen, `${name}.ts`), body)
const bundled = await Bun.build({
  entrypoints: [...entryFiles.keys()].map((name) => join(gen, `${name}.ts`)),
  outdir: join(dist, "assets"),
  target: "browser",
  format: "esm",
  splitting: true,
  minify: true,
  conditions: ["@effect-diagram/source", "production"],
  naming: { entry: "[name].js", chunk: "chunk-[hash].js" }
})
if (!bundled.success) throw new AggregateError(bundled.logs, "the browser bundle failed")

const css = read("src/style.css").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ")
  .replace(/\s*([{};])\s*/g, "$1").trim()
write("assets/site.css", css)
for (const font of ["geist-sub.woff2", "geist-latin.woff2"]) {
  mkdirSync(join(dist, "assets/fonts"), { recursive: true })
  copyFileSync(join(repo, "packages/effect-diagram/fonts", font), join(dist, "assets/fonts", font))
}

// The manifest: each page's files (its HTML, the stylesheet, every script it loads, followed through static imports).
const imports = (file: string): ReadonlyArray<string> =>
  [...readFileSync(join(dist, "assets", file), "utf8").matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)].map((m) =>
    m[1]!
  )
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
  const files = [r.file, "assets/site.css", ...closure(r.entries).map((f) => `assets/${f}`)]
  return [r.path, { files, bytes: files.reduce((sum, f) => sum + gzip(f), 0) }]
}))
// The character's chunk, weighed as a page's scripts are: character.js and its static imports.
const chunks = { character: { files: closure(["character"]).map((f) => `assets/${f}`) } }
write("pages.json", `${JSON.stringify({ commit: site.commit, pages, chunks }, null, 2)}\n`)

const total = Object.values(pages).reduce((sum, p) => sum + p.bytes, 0)
console.log(
  `docs: ${routes.length} pages (${built.length} examples, ${typeDocs.length} types, ${guides.length} guide), ` +
    `${bundled.outputs.length} scripts, ${Math.round(total / routes.length)} B gzip a page on average, ${casts} casts, ` +
    `in ${((performance.now() - started) / 1000).toFixed(1)} s`
)
