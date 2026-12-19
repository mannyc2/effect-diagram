/**
 * Drawing for the docs: an example's text read, salvaged and drawn at a width or at every form, measured with the
 * library's bundled tables (`Text.layerBuiltin`), as the server and the browser both measure, so a hydrated view's
 * first scene is the server's.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import type * as Problem from "effect-diagram/Problem"
import type * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { Example, Format } from "./Example.ts"
import * as Page from "./Page.ts"
import { read } from "./read.ts"
import { isKey } from "./types.ts"
import type { Key } from "./types.ts"

/** The widths every example is drawn and snapshotted at: a phone and a wide desktop. */
export const widths = [390, 1440] as const
/** The range the forms of a responsive drawing span. */
export const range = { min: 320, max: 1440 } as const

export interface Prepared {
  readonly diagram: Diagram.Any
  /** The model as the text gives it, before salvage. */
  readonly model: unknown
  /** The salvaged model, which every drawing draws. */
  readonly checked: unknown
  /** Reading's problems, then the model's (each with its pointer and fix). */
  readonly found: ReadonlyArray<Problem.Problem>
  /** The look every drawing uses, when not the standard one. */
  readonly look?: Look.Look | undefined
}

const run = <A>(effect: Effect.Effect<A, never, Text.TextMetrics>): A =>
  Effect.runSync(Effect.provideService(effect, Text.TextMetrics, Text.metricsBuiltin))

/** Reads and salvages a text; a text that does not read at all throws, naming its problems. */
export const prepare = (format: Format, text: string, key?: Key): Prepared => {
  const r = read(format, text, key)
  if (Result.isFailure(r)) {
    throw new Error(`does not read: ${Array.join(Array.map(r.failure, (p) => `${p.code} ${p.at} ${p.message}`), "; ")}`)
  }
  const salvaged = Diagram.salvage(r.success.diagram, r.success.model)
  return {
    diagram: r.success.diagram,
    model: r.success.model,
    checked: salvaged.model,
    found: [...r.success.problems, ...salvaged.problems]
  }
}

const parseJson = Schema.decodeResult(Schema.fromJsonString(Schema.Unknown))

/** A JSON model of a type beyond the 33 (a guide's own type), salvaged. */
export const prepareWith = (diagram: Diagram.Any, text: string): Prepared => {
  const model = Result.getOrThrow(parseJson(text))
  const salvaged = Diagram.salvage(diagram, model)
  return { diagram, model, checked: salvaged.model, found: salvaged.problems }
}

const decodeLook = Schema.decodeUnknownResult(Look.OverrideSchema)

/**
 * An example read and salvaged as its sheet draws it: its own type's JSON (`custom`), else its text as `prepare`
 * reads it; drawn in its look, when it has one.
 */
export const prepareExample = (e: Example): Prepared => {
  const key = e.types[0]
  const p = e.diagram === undefined
    ? prepare(e.format, e.text, key !== undefined && isKey(key) ? key : undefined)
    : prepareWith(e.diagram, e.text)
  return e.look === undefined ? p : { ...p, look: Look.merge(Look.standard, Result.getOrThrow(decodeLook(e.look))) }
}

/** The same model drawn by another type (an example's `also`), in the example's look. */
export const alsoAs = (p: Prepared, diagram: Diagram.Any): Prepared => ({ ...p, diagram })

/** One of an example's `also` drawings: its text or another in its format, by its type or another, in its look. */
export const alsoOf = (e: Example, p: Prepared, also: NonNullable<Example["also"]>[number]): Prepared => {
  const q = also.text === undefined ? p : prepareExample({ ...e, text: also.text })
  return also.diagram === undefined ? q : alsoAs(q, also.diagram)
}

/**
 * A scene with a description: its own, as every built-in type writes `Diagram.describe`'s into it, else
 * `Diagram.describe`'s (a type of an example's own may write none), so each drawing has its alt text.
 */
const described = (p: Prepared, scene: Scene.Scene): Scene.Scene =>
  scene.description === "" ? { ...scene, description: Diagram.describe(p.diagram, p.checked) } : scene

/** The most a gallery card's alt text holds, in characters: about what a screen reader says before it loses you. */
export const altMost = 125

/**
 * A line's first sentence: up to the first `.` `!` or `?` that a space and a capital follow, unless the `.` ends a
 * number or an abbreviation (`1. Determine`, `U.S. Citizen`).
 */
export const firstSentence = (line: string): string => {
  for (const m of String.matchAll(line, /[.!?](?=\s+\p{Lu})/gu)) {
    const at = m.index ?? 0
    const word = /\S*$/.exec(String.slice(line, 0, at))?.[0] ?? ""
    if (m[0] !== "." || !(/^\d+$/.test(word) || word.length === 1 || String.includes(word, "."))) {
      return String.slice(line, 0, at + 1)
    }
  }
  return line
}

/** Where a clause ends, outside brackets: at its `,` `;` or `:`, or before a bracket. `title` marks `<title>: a ...`. */
interface Boundary {
  readonly at: number
  readonly mark: string
  readonly title: boolean
}

const boundaries = (s: string): ReadonlyArray<Boundary> => {
  const out: Array<Boundary> = []
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i] ?? ""
    if (c === " " && s[i + 1] === "(" && depth === 0) out.push({ at: i, mark: "(", title: false })
    if (c === "(" || c === "[") depth++
    else if (c === ")" || c === "]") depth = Math.max(0, depth - 1)
    else if (depth === 0 && /[,;:]/.test(c) && s[i + 1] === " ") {
      out.push({ at: i, mark: c, title: c === ":" && /^ an? /.test(String.slice(s, i + 1)) })
    }
  }
  return out
}

const words = (s: string): number => Array.filter(String.split(s, /\s+/), (w) => /[\p{L}\p{N}]/u.test(w)).length

/**
 * A description's first sentence, as it is when it holds at most `altMost` characters, else cut at a clause boundary
 * and closed with a full stop. A describe's sentence is a head (`<title>: a <type> of <counts>`) and often a list
 * after a colon, its items split by `; ` (or by `, ` when none is): the cut keeps the most whole items that fit, else
 * the most of the head, so it never ends inside an item (`starting: c to s` of `c to s: ClientHello`) or on a lone
 * word before a colon (`starting:`). With no clause boundary that fits, it ends at a word, with an ellipsis.
 */
export const shortAlt = (text: string): string => {
  const s = String.trim(firstSentence(String.trim(text)))
  if (s.length <= altMost) return s
  const all = boundaries(s)
  const fits = Array.filter(all, (b) => b.at + 1 <= altMost)
  const valid = (b: Boundary): boolean => {
    const before = Array.filter(all, (x) => x.at < b.at && x.mark !== "(")
    const prev = before.at(-1)
    const listed = Array.some(before, (x) => x.mark === ":" && !x.title)
    if (b.mark === ":") {
      return !(prev?.mark === ":" && !prev.title) && words(String.slice(s, (prev?.at ?? -1) + 1, b.at)) >= 2
    }
    if (b.mark === ",") return !(listed && Array.some(all, (x) => x.at > b.at && x.mark === ";"))
    return !listed
  }
  const at = Array.filter(fits, (b) => b.mark === ";").at(-1)?.at ?? Array.filter(fits, valid).at(-1)?.at
  const space = Option.filter(String.lastIndexOf(s, " ", altMost - 1), (i) => i > 0)
  if (at === undefined) {
    return `${String.replace(String.slice(s, 0, Option.getOrElse(space, () => altMost - 1)), /[\s,;:]+$/, "")}…`
  }
  const head = String.replace(String.slice(s, 0, at), /[\s,;:]+$/, "")
  return /[.!?]$/.test(head) ? head : `${head}.`
}

/**
 * A description's summary: its first line (the lines after, when any, list parts, each `- `). A label's line break
 * can split it (a use case's `Trip\nupdates`), so a line that ends inside its sentence runs on into the next.
 */
const summary = (text: string): string => {
  const [first = "", ...rest] = Array.filter(String.split(text, "\n"), (l) => String.trim(l) !== "")
  let s = String.replace(String.trim(first), /^#+\s*/, "")
  for (const l of rest) {
    if (/[.!?]$/.test(s) || /^\s*- /.test(l)) break
    s = `${s} ${String.trim(l)}`
  }
  return s
}

/**
 * A gallery card's alt text: `Diagram.describe`'s first sentence, its summary, cut to `altMost` characters
 * (`shortAlt`). The example's own page keeps the whole description.
 */
export const altOf = (p: Prepared): string => shortAlt(summary(Diagram.describe(p.diagram, p.checked)))

/** One drawing at a width; given the last scene of the diagram (`DrawOptions.previous`), drawn near it. */
export const at = (p: Prepared, width: number, previous?: Scene.Scene): Diagram.Drawn => {
  const look = p.look === undefined ? {} : { look: p.look }
  const d = run(
    Diagram.drawTotal(p.diagram, p.checked, { width, ...look, ...(previous === undefined ? {} : { previous }) })
  )
  return { ...d, scene: described(p, d.scene) }
}

/** Every form between 320 and 1440 px, each from the width it starts at, for `Responsive` and `Svg.responsive`. */
export const forms = (p: Prepared): ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }> =>
  Array.map(
    run(Diagram.responsive(p.diagram, p.checked, { ...range, ...(p.look === undefined ? {} : { look: p.look }) })),
    (f) => ({ from: f.from, scene: described(p, f.drawn.scene) })
  )

/** A drawing on a page: every form (re-forming with its box), or one scene at a fixed width. */
export type Drawing =
  | { readonly _tag: "forms"; readonly forms: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }> }
  | { readonly _tag: "at"; readonly width: number; readonly scene: Scene.Scene }

/** `Drawing`'s variants, told apart and matched by tag. */
export const { $is: isDrawing, $match: matchDrawing } = /*#__PURE__*/ Data.taggedEnum<Drawing>()
/** Whether a drawing is one scene at a fixed width. */
const isAt = /*#__PURE__*/ isDrawing("at")

/**
 * Each diagram and example block of a page document drawn: every form, or one width when the block names it. `own`
 * holds a guide's own types, beyond the 33, by the name a block's source gives. A block that shows an example of the
 * catalog is drawn as `shown` draws that example (its first drawing), and not at all without it.
 */
export const drawBlocks = (
  doc: Page.Page,
  own: Readonly<Record<string, Diagram.Any>> = {},
  shown?: (example: string) => Drawing | undefined
): ReadonlyMap<string, Drawing> => {
  const out = new Map<string, Drawing>()
  for (const block of doc.blocks) {
    if (Page.isShows(block)) {
      const d = shown?.(block.example)
      if (d !== undefined) out.set(block.id, d)
      continue
    }
    if (!Page.isSourced(block)) continue
    const { format, text, type } = block.diagram
    const ownType = type === undefined ? undefined : own[type]
    const p = ownType === undefined
      ? prepare(format, text, type !== undefined && isKey(type) ? type : undefined)
      : prepareWith(ownType, text)
    const width = Page.isDiagram(block) ? block.width : undefined
    out.set(
      block.id,
      width === undefined ? { _tag: "forms", forms: forms(p) } : { _tag: "at", width, scene: at(p, width).scene }
    )
  }
  return out
}

/**
 * An example's `also` drawings as its sheet shows them, in order, each with its caption (and scheme): at its width,
 * or every form. One drawn `near` starts from the last scene at its width: the one drawn near before it, else the
 * example's own drawing at that width.
 */
export const drawAlso = (e: Example, p: Prepared) => {
  const last = new Map<number, Scene.Scene>()
  return Array.map(e.also ?? [], (a) => {
    const q = alsoOf(e, p, a)
    const previous = a.width !== undefined && a.near === true ? last.get(a.width) ?? at(p, a.width).scene : undefined
    const drawing: Drawing = a.width === undefined
      ? { _tag: "forms", forms: forms(q) }
      : { _tag: "at", width: a.width, scene: at(q, a.width, previous).scene }
    if (previous !== undefined && isAt(drawing)) last.set(drawing.width, drawing.scene)
    return { caption: a.caption, drawing, ...(a.scheme === undefined ? {} : { scheme: a.scheme }) }
  })
}

/** The scenes of a drawing: its forms, or its one scene. */
export const scenesOf: (d: Drawing) => ReadonlyArray<Scene.Scene> = /*#__PURE__*/ matchDrawing({
  forms: (d) => Array.map(d.forms, (f) => f.scene),
  at: (d) => [d.scene]
})

/**
 * The ids of the marks that draw a part: the `data-mark`s an anchor `<block>#<part>` finds. Most start with the part
 * (`nodes/read`, `edges/read->check#head0`), but not all: a Cynefin's `region.complex` draws `domains/complex`.
 */
export const marksOf = (scene: Scene.Scene, part: string): ReadonlyArray<string> =>
  Array.map(Array.filter(scene.marks, (m) => m.part === part || (m.parts ?? []).includes(part)), (m) => m.id)

/** The parts a scene draws, in drawing order: the anchors a page offers for the drawing. */
export const partsOf = (scene: Scene.Scene): ReadonlyArray<string> => {
  const seen = new Set<string>()
  for (const m of scene.marks) {
    for (const p of [m.part, ...(m.parts ?? [])]) if (p !== undefined) seen.add(p)
  }
  return [...seen]
}
