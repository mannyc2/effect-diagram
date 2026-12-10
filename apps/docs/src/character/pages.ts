/**
 * The character's side of the build, also run by the tests and the frame bench (never shipped): what each page
 * with tours offers as anchors, its tours checked against them (a renamed heading or node fails the build), its
 * edits checked under the policy with every diagram they add read and checked by the library, and the cast file the
 * browser fetches after idle (`/c/<key>.json`). `layout` lays a page out from its scenes, so tests can play every
 * tour on known geometry.
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
import * as JsonPatch from "effect/JsonPatch"
import * as Option from "effect/Option"
import type * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { HtmlServer } from "effect/ui/html"
import { drawBlocks, type Drawing, marksOf, prepare, scenesOf } from "../draw.ts"
import { tourFile, tourKeys } from "../files.ts"
import { guidePath } from "../guidesPage.ts"
import * as Page from "../Page.ts"
import { BlockView } from "../views.ts"
import { castKey } from "./castKey.ts"
import * as Doc from "./Document.ts"
import * as Script from "./Script.ts"
import { boxOutline, fixed, type Stage, type Target } from "./Stage.ts"

export interface Block {
  readonly id: string
  readonly kind: "heading" | "text" | "code" | "note" | "blank" | "diagram" | "example" | "shows" | "region"
  readonly drawing?: Drawing | undefined
  /** A region's height on the test layout. */
  readonly height?: number | undefined
}

/** What a page has, for the character. */
export interface Facts {
  /** The cast file's name, from the path (castKey.ts): `gallery`, `play`, `guides-getting-started`, `t-flowchart`. */
  readonly key: string
  readonly path: string
  readonly blocks: ReadonlyArray<Block>
  readonly ui: ReadonlyArray<string>
  readonly doc?: Page.Page | undefined
  readonly own?: Readonly<Record<string, Diagram.Any>> | undefined
  /** How the page renders a block of its document, so an edit puts in markup like the page's own. */
  readonly view?: BlockRender | undefined
}

/** A block of a page document as its page renders it: the markup an edit puts in. */
export type BlockRender = (
  doc: Page.Page,
  drawings: ReadonlyMap<string, Drawing>,
  b: Page.Block
) => ReturnType<typeof BlockView>

export const TourFile = Schema.Struct({
  tours: Schema.Array(Schema.Unknown).check(Schema.isMinLength(1), Schema.isMaxLength(3)),
  edits: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown))
})
export type TourFile = typeof TourFile.Type

export interface CastEdit extends Doc.Edit {
  /** The markup of each block the edit adds or changes, rendered by the build as the page renders it. */
  readonly html: Readonly<Record<string, string>>
  readonly added: ReadonlyArray<string>
  readonly marks: Readonly<Record<string, ReadonlyArray<string>>>
  readonly order: Readonly<Record<string, ReadonlyArray<string>>>
  readonly anchors: ReadonlyArray<string>
}

/** The file the browser fetches for a page after idle. */
export interface Cast {
  readonly path: string
  readonly tours: ReadonlyArray<Script.Tour>
  readonly anchors: ReadonlyArray<string>
  readonly marks: Readonly<Record<string, ReadonlyArray<string>>>
  readonly order: Readonly<Record<string, ReadonlyArray<string>>>
  readonly offers: { readonly diagrams: ReadonlyArray<string>; readonly codes: Readonly<Record<string, string>> }
  readonly edits: Readonly<Record<string, CastEdit>>
  readonly doc?: Page.Page | undefined
  readonly checked: ReadonlyArray<string>
}

const drawn = (b: Block): b is Block & { readonly drawing: Drawing } => b.drawing !== undefined

// WHAT EACH PAGE WITH TOURS OFFERS: one list for the build, the tests and the frame bench. ------------------------

/** A page's path and its cast's name, which the chunk finds from the path, so the two cannot disagree. */
const at = (path: string): { readonly key: string; readonly path: string } => ({ key: castKey(path), path })

/** An example's sheet: its drawing, its source and the headings beside them. */
export const sheetFacts = (id: string, drawing: Drawing): Facts => ({
  ...at(`/e/${id}`),
  blocks: [
    { id: "drawing", kind: "diagram", drawing },
    { id: "source-h", kind: "heading" },
    { id: "source", kind: "code" },
    { id: "cite-h", kind: "heading" },
    { id: "found-h", kind: "heading" }
  ],
  ui: ["dock"]
})

/**
 * A guide: its page document, with the types it defines itself, the drawings of the examples it shows (`shown`), and
 * how its page renders a block.
 */
export const guideFacts = (
  doc: Page.Page,
  own: Readonly<Record<string, Diagram.Any>>,
  shown: (example: string) => Drawing | undefined,
  view?: BlockRender
): Facts => ({
  ...at(guidePath(doc.id)),
  blocks: documentBlocks(doc, own, shown),
  ui: ["dock"],
  doc,
  own,
  view
})

/** A type's page: its page document. */
export const typeFacts = (key: string, doc: Page.Page): Facts => ({
  ...at(`/t/${key}`),
  blocks: documentBlocks(doc, {}),
  ui: ["dock"],
  doc
})

/** The old gallery: the lede, the facts and the gallery with its search. */
export const galleryFacts: Facts = {
  ...at("/gallery"),
  blocks: [
    { id: "lede", kind: "region", height: 260 },
    { id: "facts", kind: "region", height: 140 },
    { id: "gallery", kind: "region", height: 1400 }
  ],
  ui: ["search", "dock"]
}

/** The playground: its editor and what it draws. */
export const playFacts: Facts = {
  ...at("/play"),
  blocks: [{ id: "play", kind: "region", height: 600 }],
  ui: ["play", "play-out", "dock"]
}

/** The pages that have tours, by cast key, and a page's tour file. */
export { tourFile, tourKeys }

const once = { budget: 0, static: true } as const

/** Each block an edit adds or changes, rendered as its page renders it (a static render finishes synchronously). */
export const renderBlocks =
  (own: Readonly<Record<string, Diagram.Any>>, view: BlockRender = BlockView) =>
  (doc: Page.Page, ids: ReadonlyArray<string>): Readonly<Record<string, string>> => {
    const drawings = drawBlocks(doc, own)
    return Record.fromEntries(
      Array.map(Array.filter(doc.blocks, (x) => ids.includes(x.id)), (b) =>
        [
          b.id,
          Effect.runSync(HtmlServer.renderToHtml(view(doc, drawings, b), {}, once)).html
        ] as const)
    )
  }

/** A page's cast, when it has tours: checked against what the page has (a tour naming what it lacks throws). */
export const castOf = (facts: Facts): Effect.Effect<
  Option.Option<Cast>,
  PlatformError | Schema.SchemaError,
  FileSystem.FileSystem | Path.Path
> => Effect.map(tourFile(facts.key), Option.map((file) => cast(facts, file, renderBlocks(facts.own ?? {}, facts.view))))

/** A drawing's parts in reading order (`Scene.parts`, R-CHAR-07), from its widest form. */
const orderOf = (d: Drawing): ReadonlyArray<string> => {
  const scenes = scenesOf(d)
  return Array.map(Scene.parts(scenes[scenes.length - 1]!), (p) => p.part)
}

/** Every anchor a page offers, the marks of each part (in every form), and each drawing's reading order. */
export const anchorsOf = (blocks: ReadonlyArray<Block>, ui: ReadonlyArray<string>) => {
  const marks: Record<string, ReadonlyArray<string>> = {}
  const order: Record<string, ReadonlyArray<string>> = {}
  const anchors: Array<string> = []
  for (const b of blocks) {
    anchors.push(b.id)
    if (!drawn(b)) continue
    order[b.id] = orderOf(b.drawing)
    const scenes = scenesOf(b.drawing)
    for (const part of new Set(Array.flatMap(scenes, (s) => Array.map(Scene.parts(s), (p) => p.part)))) {
      anchors.push(`${b.id}#${part}`)
      marks[`${b.id}#${part}`] = [...new Set(Array.flatMap(scenes, (s) => marksOf(s, part)))]
    }
  }
  return { anchors: [...anchors, ...Array.map(ui, (u) => `ui:${u}`)], marks, order }
}

/** A page document's blocks for the character. */
export const documentBlocks = (
  doc: Page.Page,
  own: Readonly<Record<string, Diagram.Any>> = {},
  shown?: (example: string) => Drawing | undefined
): ReadonlyArray<Block> => {
  const drawings = drawBlocks(doc, own, shown)
  return Array.map(doc.blocks, (b) => ({ id: b.id, kind: b._tag, drawing: drawings.get(b.id) }))
}

/** A diagram source the build checked: it reads, and salvage and the checks leave no error. */
const checkSource = (b: Page.Block, own: Readonly<Record<string, Diagram.Any>>): string | undefined => {
  if (b._tag !== "diagram" && b._tag !== "example") return undefined
  if (b.diagram.type !== undefined && own[b.diagram.type] !== undefined) return undefined
  try {
    const p = prepare(b.diagram.format, b.diagram.text, b.diagram.type as never)
    const errors = Array.filter(p.found, (x) => x.severity === "error")
    return errors.length === 0 ? undefined : `block ${b.id}: ${Array.join(Array.map(errors, (e) => e.code), ", ")}`
  } catch (e) {
    return `block ${b.id}: ${e instanceof Error ? e.message : globalThis.String(e)}`
  }
}

/** A tour file being cast: where it is, its page, the anchors the page has, and how its blocks render. */
interface Casting {
  readonly where: string
  readonly facts: Facts
  readonly base: ReturnType<typeof anchorsOf>
  /** The diagram sources checked so far: the page's own, then each edit's as it passes. */
  readonly checked: Set<string>
  readonly render: (doc: Page.Page, ids: ReadonlyArray<string>) => Readonly<Record<string, string>>
}

const decodeEdit = /*#__PURE__*/ Schema.decodeUnknownResult(Doc.Edit)
const decodePage = /*#__PURE__*/ Schema.decodeUnknownResult(Page.Page)

/**
 * One edit of a tour file, checked: under the policy, its patched page decoding, each diagram it adds read and
 * checked by the library (and added to `checked`), then applied as the browser applies it. Throws, naming why not.
 */
const castEdit = (c: Casting, handle: string, input: unknown): CastEdit => {
  const { checked, facts, where } = c
  const doc = facts.doc
  if (doc === undefined) throw new Error(`${where}: edit ${handle} on a page with no document`)
  const edit = decodeEdit(input)
  if (Result.isFailure(edit)) {
    throw new Error(`${where}: edit ${handle} breaks the policy: ${globalThis.String(edit.failure)}`)
  }
  const raw = Result.try(() => JsonPatch.apply(edit.success.ops as JsonPatch.JsonPatch, doc as unknown as Schema.Json))
  const patched = Result.isSuccess(raw) ? decodePage(raw.success) : undefined
  if (patched === undefined || Result.isFailure(patched)) throw new Error(`${where}: edit ${handle} leaves no page`)
  const own = facts.own ?? {}
  for (const b of patched.success.blocks) {
    const k = Doc.sourceKey(b)
    if (k === undefined || checked.has(k)) continue
    const problem = checkSource(b, own)
    if (problem !== undefined) throw new Error(`${where}: edit ${handle}: ${problem}`)
    checked.add(k)
  }
  const after = Doc.apply(doc, edit.success, checked)
  if (Result.isFailure(after)) throw new Error(`${where}: edit ${handle}: ${after.failure}`)
  const next = anchorsOf(documentBlocks(after.success, own), [])
  const added = Doc.added(doc, after.success)
  return {
    ...edit.success,
    html: c.render(after.success, Doc.changed(doc, after.success)),
    added,
    anchors: Array.filter(next.anchors, (a) => !c.base.anchors.includes(a)),
    marks: Record.filter(next.marks, (_, a) => Array.some(added, (b) => String.startsWith(a, `${b}#`))),
    order: Record.fromEntries(Array.map(added, (b) => [b, next.order[b] ?? []] as const))
  }
}

/** A tour file's tours, each checked against what the page and its edits have. Throws, naming every problem. */
const checkTours = (where: string, tours: ReadonlyArray<unknown>, known: Script.Known): ReadonlyArray<Script.Tour> => {
  const problems: Array<string> = []
  const passed = Array.flatMap(tours, (t, i) => {
    const r = Script.checkTour(t, known)
    if (Result.isSuccess(r)) return [r.success]
    problems.push(...Array.map(r.failure, (p) => `${where} /tours/${i}${p.path}: ${p.code} (${p.fix})`))
    return []
  })
  if (problems.length > 0) throw new Error(Array.join(problems, "\n"))
  return passed
}

/** Each code block with the drawn block after it, the one that shows what the code makes. */
const codesOf = (blocks: ReadonlyArray<Block>): Readonly<Record<string, string>> => {
  const codes: Record<string, string> = {}
  Array.forEach(blocks, (b, i) => {
    const next = Array.findFirst(blocks.slice(i + 1), drawn)
    if (b.kind === "code" && Option.isSome(next)) codes[b.id] = next.value.id
  })
  return codes
}

const decodeTourFile = /*#__PURE__*/ Schema.decodeUnknownResult(TourFile)

/**
 * Checks a page's tour file: each edit under the policy, its patched page decoding and its new diagrams passing the
 * library's checks; then each tour against the anchors the page has before and after its edits. Throws, naming
 * every problem, so the build fails.
 */
export const cast = (facts: Facts, file: unknown, render: Casting["render"]): Cast => {
  const where = `tours/${facts.key}.json`
  const decoded = decodeTourFile(file)
  if (Result.isFailure(decoded)) throw new Error(`${where}: ${globalThis.String(decoded.failure)}`)
  const base = anchorsOf(facts.blocks, facts.ui)
  const checked = new Set<string>()
  for (const b of facts.doc?.blocks ?? []) {
    const k = Doc.sourceKey(b)
    if (k !== undefined) checked.add(k)
  }
  const casting: Casting = { where, facts, base, checked, render }
  const edits: Record<string, CastEdit> = {}
  for (const [handle, input] of Record.toEntries(decoded.success.edits ?? {})) {
    edits[handle] = castEdit(casting, handle, input)
  }
  const diagrams = Array.map(Array.filter(facts.blocks, drawn), (b) => b.id)
  const known: Script.Known = {
    anchors: [...base.anchors, ...Array.flatMap(Record.values(edits), (e) => e.anchors)],
    blocks: [...diagrams, ...Array.flatMap(Record.values(edits), (e) => e.added)],
    edits: Record.keys(edits)
  }
  return {
    path: facts.path,
    tours: checkTours(where, decoded.success.tours, known),
    anchors: base.anchors,
    marks: base.marks,
    order: base.order,
    offers: { diagrams, codes: codesOf(facts.blocks) },
    edits,
    ...(facts.doc === undefined ? {} : { doc: facts.doc }),
    checked: [...checked]
  }
}

/** The anchors the page's tours and offers name, as published (an edit's new blocks come with the edit). */
export const used = (c: Cast): ReadonlyArray<string> => {
  const later = new Set(Array.flatMap(Record.values(c.edits), (e) => e.anchors))
  const named = Array.flatMap(c.tours, (t) => [
    ...(t.section === undefined ? [] : [t.section]),
    ...Array.flatMap(t.steps, (s) => {
      switch (s._tag) {
        case "go":
          return [s.to]
        case "trace":
          return [s.path]
        case "look":
          return s.at === "reader" ? [] : [s.at]
        case "point":
        case "press":
          return [s.at]
        case "become":
          return [s.mark]
        case "split":
          return s.to
        case "merge":
          return s.at === undefined ? [] : [s.at]
        case "draw":
          return [s.block]
        default:
          return []
      }
    })
  ])
  return Array.filter([...new Set([...named, ...c.offers.diagrams])], (a) => !later.has(a))
}

const attr = (s: string): string =>
  pipe(
    s,
    String.replace(/&/g, "&amp;"),
    String.replace(/</g, "&lt;"),
    String.replace(/>/g, "&gt;"),
    String.replace(/"/g, "&quot;")
  )

/** What a `ui:` anchor finds in a page's markup, as `Dom.controls` finds it in the browser. */
const UI: Readonly<Record<string, RegExp>> = {
  search: /<input[^>]*type="search"/,
  play: /<textarea/,
  "play-out": /class="out"/
}

/** The anchors the tours name that the built page lacks: a block id not on it, a part none of whose marks are. */
export const missing = (html: string, c: Cast): ReadonlyArray<string> =>
  Array.filter(used(c), (a) => {
    if (String.startsWith(a, "ui:")) return !(UI[String.slice(a, 3)] ?? /id="ch-/).test(html) && a !== "ui:dock"
    const hash = String.indexOf(a, "#")
    const block = Option.match(hash, { onNone: () => a, onSome: (i) => String.slice(a, 0, i) })
    if (!String.includes(html, `id="${attr(block)}"`)) return true
    return Option.isSome(hash) && !Array.some(c.marks[a] ?? [], (m) => String.includes(html, `data-mark="${attr(m)}"`))
  })

// THE TEST LAYOUT --------------------------------------------------------------------------------------------------

const COLUMN = { x: 40, width: 720 }
const HEIGHTS: Readonly<Record<Block["kind"], number>> = {
  heading: 44,
  text: 96,
  code: 150,
  note: 80,
  blank: 60,
  diagram: 0,
  example: 150,
  shows: 300,
  region: 300
}

/** The scene a drawing shows in the column: the widest form that fits it, or its one width. */
const sceneIn = (d: Drawing): Scene.Scene =>
  d._tag === "at" ? d.scene : (Array.filter(d.forms, (f) => f.from <= COLUMN.width).at(-1) ?? d.forms[0]!).scene

const placed = (o: Scene.Outline, x: number, y: number): Scene.Outline =>
  Scene.toSpace({ x, y, scale: 1, rotate: 0 }, o)

/**
 * A page laid out from its blocks: a column of boxes from the top, each drawing at its natural size with its parts
 * where it draws them (`Scene.toSpace`). Not the browser's layout, but the same kind of data, for tests and stills.
 */
export const layout = (facts: Facts, extra: ReadonlyArray<Block> = []): Stage => {
  const targets: Array<Target> = []
  const order: Record<string, ReadonlyArray<string>> = {}
  let y = 120
  for (const b of [...facts.blocks, ...extra]) {
    const scene = b.drawing === undefined ? undefined : sceneIn(b.drawing)
    const height = scene === undefined ? b.height ?? HEIGHTS[b.kind] : scene.height + (b.kind === "example" ? 160 : 30)
    const top = b.kind === "example" ? y + 160 : y
    const box = { x: COLUMN.x, y, width: scene === undefined ? COLUMN.width : Math.max(scene.width, 1), height }
    targets.push({ anchor: b.id, box, outline: boxOutline(box), line: false })
    if (scene !== undefined && b.drawing !== undefined) {
      order[b.id] = orderOf(b.drawing)
      for (const p of Scene.parts(scene)) {
        const ms = Array.filter(scene.marks, (m) => m.part === p.part || (m.parts ?? []).includes(p.part))
        const outlines = Array.flatMap(ms, (m) => (m._tag === "Text" || m._tag === "Icon" ? [] : [Scene.outline(m)]))
        // A closed shape for a node, else the longest line for an edge.
        const shape = Option.getOrElse(
          Array.findFirst(outlines, (o) => o.closed),
          () => outlines.sort((a, c) => Scene.length(c) - Scene.length(a))[0]
        )
        const bounds = Scene.bounds(ms)
        const pbox = { x: bounds.x + COLUMN.x, y: bounds.y + top, width: bounds.width, height: bounds.height }
        targets.push({
          anchor: `${b.id}#${p.part}`,
          box: pbox,
          outline: shape === undefined ? boxOutline(pbox) : placed(shape, COLUMN.x, top),
          line: shape !== undefined && !shape.closed
        })
      }
    }
    y += height + 24
  }
  const at = (id: string) =>
    Option.match(Array.findFirst(targets, (t) => t.anchor === id), { onNone: () => undefined, onSome: (t) => t.box })
  const ui = (name: string, box: Scene.Box | undefined): ReadonlyArray<Target> =>
    box === undefined ? [] : [{ anchor: `ui:${name}`, box, outline: boxOutline(box), line: false }]
  const view = { x: 0, y: 0, width: 1280, height: 800 }
  const home = { x: view.width - 56, y: view.height - 64 }
  const region = (id: string) => {
    const b = at(id)
    return b === undefined ? undefined : { x: b.x + 16, y: b.y + 12, width: 420, height: 40 }
  }
  for (const name of facts.ui) {
    const box = name === "search" ? region("gallery") : name === "play" ? region("play") : name === "play-out"
      ? (() => {
        const b = at("play")
        return b === undefined ? undefined : { x: b.x + 380, y: b.y + 60, width: 340, height: 220 }
      })()
      : { x: home.x - 20, y: home.y - 20, width: 40, height: 40 }
    targets.push(...ui(name, box))
  }
  return fixed(targets, order, { width: view.width, height: y + 200, view, home })
}

/** The page's layout after an edit: its document's blocks as the edit leaves them. */
export const layoutAfter = (facts: Facts, doc: Page.Page): Stage =>
  layout({ ...facts, doc, blocks: documentBlocks(doc, facts.own ?? {}) })
