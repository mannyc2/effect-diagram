/**
 * The character's side of the build, also run by the tests and the frame bench (never shipped): what each page
 * with tours offers as anchors, its tours checked against them (a renamed heading or node fails the build), its
 * edits checked under the policy with every diagram they add read and checked by the library, and the cast file the
 * browser fetches after idle (`/c/<key>.json`). The tests lay a page out from its scenes (test/layout.ts), so they
 * can play every tour on known geometry.
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import { pipe } from "effect/Function"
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

/** A page's cast, when it has tours: checked against what the page has (a tour naming what it lacks fails). */
export const castOf = (facts: Facts): Effect.Effect<
  Option.Option<Cast>,
  PlatformError | Schema.SchemaError | CastFailed,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.flatMap(
    tourFile(facts.key),
    (file) => Effect.transposeOption(Option.map(file, (f) => cast(facts, f, renderBlocks(facts.own ?? {}, facts.view))))
  )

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

/** A tour file the build cannot cast: what is wrong with it, naming the file, so the build stops. */
export class CastFailed extends /*#__PURE__*/ Schema.TaggedError<
  CastFailed,
  { readonly "~effect-diagram/docs/CastFailed": unique symbol }
>()("CastFailed", {
  message: Schema.String
}) {}

const decodeEdit = /*#__PURE__*/ Schema.decodeUnknownResult(Doc.Edit)

/**
 * One edit of a tour file, checked: under the policy, its patched page decoding, each diagram it adds read and
 * checked by the library (and added to `checked`), then accepted as the browser accepts it. Fails, naming why not.
 */
const castEdit = Effect.fnUntraced(function*(c: Casting, handle: string, input: unknown) {
  const { checked, facts, where } = c
  const failed = (why: string) => new CastFailed({ message: `${where}: edit ${handle}${why}` })
  const doc = facts.doc
  if (doc === undefined) return yield* failed(" on a page with no document")
  const edit = decodeEdit(input)
  if (Result.isFailure(edit)) return yield* failed(` breaks the policy: ${globalThis.String(edit.failure)}`)
  const patched = Doc.patch(doc, edit.success)
  if (Result.isFailure(patched)) return yield* failed(` leaves no page: ${patched.failure}`)
  const own = facts.own ?? {}
  for (const b of patched.success.blocks) {
    const k = Doc.sourceKey(b)
    if (k === undefined || checked.has(k)) continue
    const problem = checkSource(b, own)
    if (problem !== undefined) return yield* failed(`: ${problem}`)
    checked.add(k)
  }
  const after = Doc.accept(doc, patched.success, checked)
  if (Result.isFailure(after)) return yield* failed(`: ${after.failure}`)
  const next = anchorsOf(documentBlocks(after.success, own), [])
  const added = Doc.added(doc, after.success)
  const castEdit: CastEdit = {
    ...edit.success,
    html: c.render(after.success, Doc.changed(doc, after.success)),
    added,
    anchors: Array.filter(next.anchors, (a) => !c.base.anchors.includes(a)),
    marks: Record.filter(next.marks, (_, a) => Array.some(added, (b) => String.startsWith(a, `${b}#`))),
    order: Record.fromEntries(Array.map(added, (b) => [b, next.order[b] ?? []] as const))
  }
  return castEdit
})

/** A tour file's tours, each checked against what the page and its edits have. Fails, naming every problem. */
const checkTours = (
  where: string,
  tours: ReadonlyArray<unknown>,
  known: Script.Known
): Effect.Effect<ReadonlyArray<Script.Tour>, CastFailed> => {
  const checked = Array.map(tours, (t, i) =>
    Result.mapError(
      Script.checkTour(t, known),
      Array.map((p) => `${where} /tours/${i}${p.path}: ${p.code} (${p.fix})`)
    ))
  const problems = Array.flatMap(checked, (r) => (Result.isFailure(r) ? r.failure : []))
  return problems.length > 0
    ? Effect.fail(new CastFailed({ message: Array.join(problems, "\n") }))
    : Effect.succeed(Array.flatMap(checked, (r) => (Result.isSuccess(r) ? [r.success] : [])))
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
 * library's checks; then each tour against the anchors the page has before and after its edits. Fails, naming
 * every problem, so the build stops.
 */
export const cast = Effect.fnUntraced(function*(facts: Facts, file: unknown, render: Casting["render"]) {
  const where = `tours/${facts.key}.json`
  const decoded = decodeTourFile(file)
  if (Result.isFailure(decoded)) {
    return yield* new CastFailed({ message: `${where}: ${globalThis.String(decoded.failure)}` })
  }
  const base = anchorsOf(facts.blocks, facts.ui)
  const checked = new Set<string>()
  for (const b of facts.doc?.blocks ?? []) {
    const k = Doc.sourceKey(b)
    if (k !== undefined) checked.add(k)
  }
  const casting: Casting = { where, facts, base, checked, render }
  const edits: Record<string, CastEdit> = {}
  for (const [handle, input] of Record.toEntries(decoded.success.edits ?? {})) {
    edits[handle] = yield* castEdit(casting, handle, input)
  }
  const diagrams = Array.map(Array.filter(facts.blocks, drawn), (b) => b.id)
  const known: Script.Known = {
    anchors: [...base.anchors, ...Array.flatMap(Record.values(edits), (e) => e.anchors)],
    blocks: [...diagrams, ...Array.flatMap(Record.values(edits), (e) => e.added)],
    edits: Record.keys(edits)
  }
  const cast: Cast = {
    path: facts.path,
    tours: yield* checkTours(where, decoded.success.tours, known),
    anchors: base.anchors,
    marks: base.marks,
    order: base.order,
    offers: { diagrams, codes: codesOf(facts.blocks) },
    edits,
    ...(facts.doc === undefined ? {} : { doc: facts.doc }),
    checked: [...checked]
  }
  return cast
})

/** The anchors the page's tours and offers name, as published (an edit's new blocks come with the edit). */
export const used = (c: Cast): ReadonlyArray<string> => {
  const later = new Set(Array.flatMap(Record.values(c.edits), (e) => e.anchors))
  const named = Array.flatMap(c.tours, (t) => [
    ...(t.section === undefined ? [] : [t.section]),
    ...Array.flatMap(
      t.steps,
      (s, i) => [...Array.map(Script.named(s, i), ([, a]) => a), ...(s._tag === "draw" ? [s.block] : [])]
    )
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
