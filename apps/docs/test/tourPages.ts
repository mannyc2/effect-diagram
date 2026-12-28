/**
 * The pages that have tours, as the character's tests see them: each page's facts (the build's own list, in
 * src/character/pages.ts) and its markup, rendered on the server as the build renders it, each island's server render
 * in its place. A type page lists no examples here, so its layout is shorter than the built one; its anchors are the
 * same.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Page from "effect-diagram/Page"
import * as Script from "effect-diagram/Script"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as HashMap from "effect/HashMap"
import * as Option from "effect/Option"
import type * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { HtmlServer } from "effect/ui/html"
import { guides } from "../guides/index.ts"
import catalog from "../src/catalog.json" with { type: "json" }
import { actors, start } from "../src/character/Character.ts"
import * as Doc from "../src/character/Document.ts"
import * as Geo from "../src/character/Geometry.ts"
import type { Reading } from "../src/character/Geometry.ts"
import { namesOf } from "../src/character/Model.ts"
import * as Character from "../src/character/pages.ts"
import type { Tour } from "../src/character/Script.ts"
import { Fact, type State } from "../src/character/State.ts"
import * as Tours from "../src/character/Tour.ts"
import { at, drawBlocks, forms, prepareExample, widths } from "../src/draw.ts"
import { custom, type Example } from "../src/Example.ts"
import { exampleFiles, type ExampleMisnamed, examplesOf, read } from "../src/files.ts"
import { GuideBlockView, GuidePage, type Listed } from "../src/guidesPage.ts"
import * as Carry from "../src/islands/Carry.ts"
import * as Gallery from "../src/islands/Gallery.ts"
import * as Play from "../src/islands/Play.ts"
import { playProps } from "../src/playStart.ts"
import { typePage } from "../src/typePage.ts"
import { isKey, type Key, names } from "../src/types.ts"
import { DocumentPage, GalleryPage, PlayPage, SheetPage, type Site } from "../src/views.ts"
import { drawnOf, shownIds } from "./guideDrawn.ts"
import { layout, layoutAfter, sceneIn } from "./layout.ts"

/** Whether a fact drops a held part. */
const isDropped = /*#__PURE__*/ Fact.isAnyOf(["Dropped"])

const site: Site = { version: "0.0.0", effect: "4.2.0", commit: "00000000", day: "2026-12-03", names }
const once = { budget: 0, static: true } as const
const built = { commit: "00000000", day: "2026-12-03", effect: "4.2.0" }

/** Every guide's page document, with its group and its own types, as the build makes them. */
const guideDocs = Array.map(guides, (g) => ({ doc: g.page(read), group: g.group, own: g.types ?? {} }))
const listed: ReadonlyArray<Listed> = Array.map(guideDocs, ({ doc, group }) => ({ doc, group, types: [] }))
const guideOf = (key: string) =>
  Option.getOrThrowWith(
    Array.findFirst(guideDocs, (x) => `guides-${x.doc.id}` === key),
    () => new Error(`tours/${key}.json: no such guide`)
  )

export interface TourPage {
  readonly facts: Character.Facts
  readonly html: string
  /** The live board its drawing is (an example with `drag`): what answers where a part the character carries drops. */
  readonly board?: { readonly target: Diagram.DragTarget<unknown>; readonly model: unknown } | undefined
}

const splice = (html: string, islands: Readonly<Record<string, string>>): string =>
  // pattern-exception: PAT-04 — an island in its place (no Effect form: String.replace takes no replacer function)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  html.replace(/<div ([^>]*\bdata-island="[A-Za-z]+"[^>]*)><\/div>/g, (all, attrs: string) => {
    const id = /\bid="([^"]+)"/.exec(attrs)?.[1] ?? ""
    const inner = islands[id]
    return inner === undefined ? all : `<div ${attrs}>${inner}</div>`
  })

/**
 * The example the build draws on a type page: the type's level-1 example that comes first in the catalog, among the
 * example files (`files`, by name). Read from the catalog's rows, so the tests load only the examples their pages
 * draw: the frame test runs in happy-dom, where an example that makes a file URL at load
 * (`fileURLToPath(new URL(...))`) gets the DOM's `URL` and fails.
 */
const oneLinerOf = (type: string, files: ReadonlyArray<string>): string =>
  Option.getOrThrowWith(
    Array.findFirst(catalog, (r) => r.types[0] === type && r.level === 1 && Array.contains(files, `${r.id}.ts`)),
    () => new Error(`no level-1 ${type} example`)
  ).id

/** The key an example's sheet is drawn with: its first type, or custom where it brings its own diagram. */
const keyOf = (e: Example): Key | typeof custom => {
  const key = e.types[0] ?? ""
  if (isKey(key)) return key
  if (key === custom && e.diagram !== undefined) return custom
  throw new Error(`${e.id}: ${key} is not a type, or custom with its diagram`)
}

const page = Effect.fnUntraced(function*(
  key: string,
  all: ReadonlyArray<Example>,
  files: ReadonlyArray<string>
): Effect.fn.Return<TourPage> {
  if (key === "gallery") {
    const front = yield* HtmlServer.renderToHtml(
      GalleryPage(site, { drawn: 0, planned: 0, codes: 0, formats: 4 }),
      {},
      once
    )
    const gallery = yield* Gallery.render("gallery", { entries: [], names })
    return { facts: Character.galleryFacts, html: splice(front.html, { gallery: gallery.html }) }
  }
  if (key === "play") {
    const frame = yield* HtmlServer.renderToHtml(PlayPage(site), {}, once)
    const play = yield* Play.render("play", playProps())
    return { facts: Character.playFacts, html: splice(frame.html, { play: play.html }) }
  }
  if (String.startsWith(key, "guides-")) {
    const { doc, own } = guideOf(key)
    const drawn = drawnOf(doc, own, all)
    const html = yield* HtmlServer.renderToHtml(GuidePage(built, listed, doc, drawn), {}, once)
    return { facts: Character.guideFacts(doc, own, drawn.shownDrawing, GuideBlockView(drawn.shown)), html: html.html }
  }
  if (String.startsWith(key, "t-")) {
    const type = String.slice(key, 2)
    if (!isKey(type)) throw new Error(`${key}: ${type} is not a type`)
    const id = oneLinerOf(type, files)
    const example = Option.getOrUndefined(Array.findFirst(all, (e) => e.id === id))
    if (example?.types[0] !== type || example.level !== 1) {
      throw new Error(`${key}: its example is not a level-1 ${type}`)
    }
    const doc = typePage({ key: type, example, examples: [] })
    const html = yield* HtmlServer.renderToHtml(DocumentPage(site, doc, drawBlocks(doc, {})), {}, once)
    return { facts: Character.typeFacts(type, doc), html: html.html }
  }
  const e = Option.getOrThrowWith(
    Array.findFirst(all, (x) => `e-${x.id}` === key),
    () => new Error(`tours/${key}.json: no such page`)
  )
  const p = prepareExample(e)
  const drawing = { _tag: "forms", forms: forms(p) } as const
  const fit = Array.map(widths, (width) => ({ width, problems: at(p, width).problems }))
  const guide = { id: guideDocs[0]!.doc.id, title: guideDocs[0]!.doc.title }
  const input = {
    example: e,
    key: keyOf(e),
    found: p.found,
    fit,
    prev: undefined,
    next: undefined,
    guide,
    board: false,
    drawing
  }
  const html = yield* HtmlServer.renderToHtml(SheetPage(site, input), {}, once)
  const target = DragTarget.make(p.diagram, p.look === undefined ? {} : { look: p.look })
  const board = Array.contains(e.features, "drag") ? { target, model: p.checked } : undefined
  return { facts: Character.sheetFacts(e.id, drawing), html: html.html, board }
})

/** Every page with a tour file, in the order of their cast keys. */
export const tourPages: Effect.Effect<
  ReadonlyArray<TourPage>,
  PlatformError | ExampleMisnamed,
  FileSystem.FileSystem | Path.Path
> = Effect
  .gen(function*() {
    const keys = yield* Character.tourKeys
    const files = yield* exampleFiles
    const drawn = yield* examplesOf(
      Array.flatMap(keys, (key) =>
        String.startsWith(key, "e-")
          ? [String.slice(key, 2)]
          : String.startsWith(key, "t-")
          ? [oneLinerOf(String.slice(key, 2), files)]
          : String.startsWith(key, "guides-")
          ? shownIds(guideOf(key).doc)
          : [])
    )
    return yield* Effect.forEach(keys, (key) => page(key, drawn, files), { concurrency: 1 })
  })

/** A chapter of a tour as planned: its facts, its line, and the page it plays on. */
export interface Chapter {
  readonly facts: ReadonlyArray<Fact>
  readonly line: Script.Line<State, Text.TextMetrics>
  readonly page: Reading
}

/** An anchor's block and its part. */
const split = (anchor: string): readonly [string, string] => {
  const [, block = "", part = ""] = /^([^#]*)#?(.*)$/.exec(anchor) ?? []
  return [block, part]
}

/**
 * A chapter's page with the places its drops land set on it, as the board island answers the character's ask before
 * the chapter is told (`Site.placeDrops`): the part's box where it lands, gripped where the body grips it, in the
 * state that drops it into the other (`Carry.dropPlace`), on the scene the page's drawing shows.
 */
const placed = (p: TourPage, page: Reading, told: ReadonlyArray<Fact>) =>
  Effect.gen(function*() {
    let parts = page.snapshot.parts
    const box = (key: string) => Option.getOrThrow(HashMap.get(page.snapshot.parts, key)).box
    for (const f of Array.filter(told, isDropped)) {
      const [block, part] = split(f.part)
      const [, into] = split(f.into ?? "")
      const board = p.board
      const drawing = Array.findFirst(p.facts.blocks, (b) => b.id === block).pipe(Option.getOrThrow).drawing
      if (board === undefined || drawing === undefined) return yield* Effect.die(`${f.part}: no live board`)
      const origin = box(block)
      const held = box(f.part)
      const at = { x: Geo.grip(held).x - origin.x, y: Geo.grip(held).y - origin.y }
      const place = yield* Carry.dropPlace(board.target, board.model, sceneIn(drawing), { part, into, at })
      const lands = { ...held, x: held.x + place.x - at.x, y: held.y + place.y - at.y }
      parts = HashMap.set(parts, Geo.dropKey(f.part, f.into ?? ""), { box: lands })
    }
    return { ...page, snapshot: { ...page.snapshot, parts } }
  }).pipe(Effect.orDie)

/**
 * A tour planned on its page's test layout as the browser plays it, chapter by chapter: each edit lands at its moment
 * and the page is laid out again, and what follows (the edit's new blocks built first when it shows them) plays on it
 * from where the chapter before left the character, the places its drops land set first. In full motion or
 * reduced.
 */
export const perform = Effect.fnUntraced(function*(
  p: TourPage,
  cast: Character.Cast,
  tour: Tour,
  reduced = false
) {
  const facts = p.facts
  const { order } = namesOf(cast)
  const chapters = Tours.chaptersOf(tour.steps, order)
  const actor = reduced ? actors.reduced : actors.full
  const out: Array<Chapter> = []
  let page = layout(facts)
  let doc = facts.doc
  let told = chapters[0]?.facts ?? []
  let first = start(page.snapshot.view)
  for (const [i, chapter] of chapters.entries()) {
    page = yield* placed(p, page, told)
    const line = yield* Script.plan(Script.make(Array.map(told, Script.after)), actor, first).pipe(
      Effect.provide(Page.layerOf(page.snapshot))
    )
    out.push({ facts: told, line, page })
    if (chapter.edit === undefined) break
    const edit = cast.edits[chapter.edit.edit]
    const after = edit === undefined || doc === undefined ? undefined : Doc.apply(doc, edit, new Set(cast.checked))
    if (edit === undefined || after === undefined || Result.isFailure(after)) {
      return yield* Effect.die(`${tour.id}: edit ${chapter.edit.edit} does not land on ${facts.path}`)
    }
    doc = after.success
    page = layoutAfter(facts, doc)
    first = line.states.at(-1) ?? first
    told = Tours.after(true, chapter.edit, edit.added, chapters[i + 1]?.facts ?? [], order)
  }
  return { chapters: out, doc }
}, Effect.provide(Text.layerBuiltin))
