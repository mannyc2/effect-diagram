/**
 * The pages that have tours, as the character's tests see them: each page's facts (the build's own list, in
 * src/character/pages.ts) and its markup, rendered on the server as the build renders it, each island's server render
 * in its place. A type page lists no examples here, so its layout is shorter than the built one; its anchors are the
 * same.
 */
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { HtmlServer } from "effect/ui/html"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { guides } from "../guides/index.ts"
import catalog from "../src/catalog.json" with { type: "json" }
import * as Doc from "../src/character/Document.ts"
import * as Character from "../src/character/pages.ts"
import * as Performer from "../src/character/Performer.ts"
import type { Tour } from "../src/character/Script.ts"
import type { Stage } from "../src/character/Stage.ts"
import * as Verbs from "../src/character/Verbs.ts"
import { at, drawBlocks, forms, prepare, widths } from "../src/draw.ts"
import type { Example } from "../src/Example.ts"
import { appDir, examplesOf, read } from "../src/files.ts"
import { GuideBlockView, GuidePage, type Listed } from "../src/guidesPage.ts"
import * as Gallery from "../src/islands/Gallery.ts"
import * as Play from "../src/islands/Play.ts"
import { playProps } from "../src/playStart.ts"
import { typePage } from "../src/typePage.ts"
import { isKey, type Key, names } from "../src/types.ts"
import { DocumentPage, GalleryPage, PlayPage, SheetPage, type Site } from "../src/views.ts"
import { drawnOf, shownIds } from "./guideDrawn.ts"

const site: Site = { version: "0.0.0", effect: "4.2.0", commit: "00000000", day: "2026-12-03", names }
const once = { budget: 0, static: true } as const
const built = { commit: "00000000", day: "2026-12-03", effect: "4.2.0" }

/** Every guide's page document, with its group and its own types, as the build makes them. */
const guideDocs = guides.map((g) => ({ doc: g.page(read), group: g.group, own: g.types ?? {} }))
const listed: ReadonlyArray<Listed> = guideDocs.map(({ doc, group }) => ({ doc, group, types: [] }))
const guideOf = (key: string) => {
  const g = guideDocs.find((x) => `guides-${x.doc.id}` === key)
  if (g === undefined) throw new Error(`tours/${key}.json: no such guide`)
  return g
}

export interface TourPage {
  readonly facts: Character.Facts
  readonly html: string
}

const splice = (html: string, islands: Readonly<Record<string, string>>): string =>
  html.replace(/<div ([^>]*\bdata-island="[A-Za-z]+"[^>]*)><\/div>/g, (all, attrs: string) => {
    const id = /\bid="([^"]+)"/.exec(attrs)?.[1] ?? ""
    const inner = islands[id]
    return inner === undefined ? all : `<div ${attrs}>${inner}</div>`
  })

/**
 * The example the build draws on a type page: the type's level-1 example that comes first in the catalog. Read from
 * the catalog's rows, so the tests load only the examples their pages draw: the frame test runs in happy-dom, where
 * an example that makes a file URL at load (`fileURLToPath(new URL(...))`) gets the DOM's `URL` and fails.
 */
const oneLinerOf = (type: string): string => {
  const row = catalog.find((r) =>
    r.types[0] === type && r.level === 1 && existsSync(join(appDir, "examples", `${r.id}.ts`))
  )
  if (row === undefined) throw new Error(`no level-1 ${type} example`)
  return row.id
}

const keyOf = (e: Example): Key => {
  const key = e.types[0] ?? ""
  if (!isKey(key)) throw new Error(`${e.id}: ${key} is not a type`)
  return key
}

const page = async (key: string, all: ReadonlyArray<Example>): Promise<TourPage> => {
  if (key === "gallery") {
    const front = await Effect.runPromise(
      HtmlServer.renderToHtml(GalleryPage(site, { drawn: 0, planned: 0, codes: 0, formats: 4 }), {}, once)
    )
    const gallery = await Effect.runPromise(Gallery.render("gallery", { entries: [], names }))
    return { facts: Character.galleryFacts, html: splice(front.html, { gallery: gallery.html }) }
  }
  if (key === "play") {
    const frame = await Effect.runPromise(HtmlServer.renderToHtml(PlayPage(site), {}, once))
    const play = await Effect.runPromise(Play.render("play", playProps()))
    return { facts: Character.playFacts, html: splice(frame.html, { play: play.html }) }
  }
  if (key.startsWith("guides-")) {
    const { doc, own } = guideOf(key)
    const drawn = drawnOf(doc, own, all)
    const html = await Effect.runPromise(HtmlServer.renderToHtml(GuidePage(built, listed, doc, drawn), {}, once))
    return { facts: Character.guideFacts(doc, own, drawn.shownDrawing, GuideBlockView(drawn.shown)), html: html.html }
  }
  if (key.startsWith("t-")) {
    const type = key.slice(2)
    if (!isKey(type)) throw new Error(`${key}: ${type} is not a type`)
    const example = all.find((e) => e.id === oneLinerOf(type))
    if (example?.types[0] !== type || example.level !== 1) {
      throw new Error(`${key}: its example is not a level-1 ${type}`)
    }
    const doc = typePage({ key: type, example, examples: [] })
    const html = await Effect.runPromise(
      HtmlServer.renderToHtml(DocumentPage(site, doc, drawBlocks(doc, {})), {}, once)
    )
    return { facts: Character.typeFacts(type, doc), html: html.html }
  }
  const e = all.find((x) => `e-${x.id}` === key)
  if (e === undefined) throw new Error(`tours/${key}.json: no such page`)
  const p = prepare(e.format, e.text, keyOf(e))
  const drawing = { _tag: "forms", forms: forms(p) } as const
  const fit = widths.map((width) => ({ width, problems: at(p, width).problems }))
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
  const html = await Effect.runPromise(HtmlServer.renderToHtml(SheetPage(site, input), {}, once))
  return { facts: Character.sheetFacts(e.id, drawing), html: html.html }
}

/** Every page with a tour file, in the order of their cast keys. */
export const tourPages = async (): Promise<ReadonlyArray<TourPage>> => {
  const keys = Character.tourKeys()
  const drawn = await examplesOf(
    keys.flatMap((key) =>
      key.startsWith("e-")
        ? [key.slice(2)]
        : key.startsWith("t-")
        ? [oneLinerOf(key.slice(2))]
        : key.startsWith("guides-")
        ? shownIds(guideOf(key).doc)
        : []
    )
  )
  return Promise.all(keys.map((key) => page(key, drawn)))
}

/** A tour performed on its page's test layout, as the browser plays it: each edit lands, the page is laid out again
 * and what follows is appended (with the edit's new blocks built first when it shows them). Each step's stage too. */
export const perform = (facts: Character.Facts, cast: Character.Cast, tour: Tour) => {
  let stage = Character.layout(facts)
  let perf = Performer.compile(tour.steps, Verbs.start(stage), stage)
  let doc = facts.doc
  const stages: Array<Stage> = perf.steps.map(() => stage)
  while (perf.pending !== undefined) {
    const pending = perf.pending
    const edit = cast.edits[pending.edit]
    if (edit === undefined || doc === undefined) {
      throw new Error(`${tour.id}: edit ${pending.edit} is not on ${facts.path}`)
    }
    const after = Doc.apply(doc, edit, new Set(cast.checked))
    if (Result.isFailure(after)) throw new Error(`${tour.id}: ${after.failure}`)
    doc = after.success
    stage = Character.layoutAfter(facts, doc)
    const draws = pending.show === "draw"
      ? Verbs.drawAdded(edit.added, perf.end, stage).map((played, i) => ({
        step: { _tag: "draw" as const, block: edit.added[i]! },
        played
      }))
      : []
    perf = Performer.append(Performer.appendPlayed({ ...perf, pending: undefined }, draws), pending.rest, stage)
    while (stages.length < perf.steps.length) stages.push(stage)
  }
  return { perf, stages, doc }
}
