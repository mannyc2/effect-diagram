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
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type { Example, Format } from "./Example.ts"
import type * as Page from "./Page.ts"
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
    throw new Error(`does not read: ${r.failure.map((p) => `${p.code} ${p.at} ${p.message}`).join("; ")}`)
  }
  const salvaged = Diagram.salvage(r.success.diagram)(r.success.model)
  return {
    diagram: r.success.diagram,
    model: r.success.model,
    checked: salvaged.model,
    found: [...r.success.problems, ...salvaged.problems]
  }
}

const parseJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))

/** A JSON model of a type beyond the 33 (a guide's own type), salvaged. */
export const prepareWith = (diagram: Diagram.Any, text: string): Prepared => {
  const model = parseJson(text)
  const salvaged = Diagram.salvage(diagram)(model)
  return { diagram, model, checked: salvaged.model, found: salvaged.problems }
}

const decodeLook = Schema.decodeUnknownSync(Look.override)

/**
 * An example read and salvaged as its sheet draws it: its own type's JSON (`custom`), else its text as `prepare`
 * reads it; drawn in its look, when it has one.
 */
export const prepareExample = (e: Example): Prepared => {
  const key = e.types[0]
  const p = e.diagram === undefined
    ? prepare(e.format, e.text, key !== undefined && isKey(key) ? key : undefined)
    : prepareWith(e.diagram, e.text)
  return e.look === undefined ? p : { ...p, look: Look.merge(Look.standard, decodeLook(e.look)) }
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
  scene.description === "" ? { ...scene, description: Diagram.describe(p.diagram)(p.checked) } : scene

/** A drawing's alt text in a line: `Diagram.describe`'s first, its summary (the lines after, when any, list parts). */
export const altOf = (p: Prepared): string =>
  (Diagram.describe(p.diagram)(p.checked).split("\n").find((l) => l.trim() !== "") ?? "").replace(/^#+\s*/, "").trim()

/** One drawing at a width; given the last scene of the diagram (`DrawOptions.previous`), drawn near it. */
export const at = (p: Prepared, width: number, previous?: Scene.Scene): Diagram.Drawn => {
  const look = p.look === undefined ? {} : { look: p.look }
  const d = run(Diagram.draw(p.diagram)(p.checked, { width, ...look, ...(previous === undefined ? {} : { previous }) }))
  return { ...d, scene: described(p, d.scene) }
}

/** Every form between 320 and 1440 px, each from the width it starts at, for `Responsive` and `Svg.responsive`. */
export const forms = (p: Prepared): ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }> =>
  run(Diagram.responsive(p.diagram)(p.checked, { ...range, ...(p.look === undefined ? {} : { look: p.look }) }))
    .map((f) => ({ from: f.from, scene: described(p, f.drawn.scene) }))

/** A drawing on a page: every form (re-forming with its box), or one scene at a fixed width. */
export type Drawing =
  | { readonly _tag: "forms"; readonly forms: ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }> }
  | { readonly _tag: "at"; readonly width: number; readonly scene: Scene.Scene }

/**
 * Each diagram and example block of a page document drawn: every form, or one width when the block names it. `own`
 * holds a guide's own types, beyond the 33, by the name a block's source gives.
 */
export const drawBlocks = (
  doc: Page.Page,
  own: Readonly<Record<string, Diagram.Any>> = {}
): ReadonlyMap<string, Drawing> => {
  const out = new Map<string, Drawing>()
  for (const block of doc.blocks) {
    if (block._tag !== "diagram" && block._tag !== "example") continue
    const { format, text, type } = block.diagram
    const ownType = type === undefined ? undefined : own[type]
    const p = ownType === undefined
      ? prepare(format, text, type !== undefined && isKey(type) ? type : undefined)
      : prepareWith(ownType, text)
    const width = block._tag === "diagram" ? block.width : undefined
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
  return (e.also ?? []).map((a) => {
    const q = alsoOf(e, p, a)
    const previous = a.width !== undefined && a.near === true ? last.get(a.width) ?? at(p, a.width).scene : undefined
    const drawing: Drawing = a.width === undefined
      ? { _tag: "forms", forms: forms(q) }
      : { _tag: "at", width: a.width, scene: at(q, a.width, previous).scene }
    if (previous !== undefined && drawing._tag === "at") last.set(drawing.width, drawing.scene)
    return { caption: a.caption, drawing, ...(a.scheme === undefined ? {} : { scheme: a.scheme }) }
  })
}

/** The scenes of a drawing: its forms, or its one scene. */
export const scenesOf = (d: Drawing): ReadonlyArray<Scene.Scene> =>
  d._tag === "forms" ? d.forms.map((f) => f.scene) : [d.scene]

/**
 * The ids of the marks that draw a part: the `data-mark`s an anchor `<block>#<part>` finds. Most start with the part
 * (`nodes/read`, `edges/read->check#head0`), but not all: a Cynefin's `region.complex` draws `domains/complex`.
 */
export const marksOf = (scene: Scene.Scene, part: string): ReadonlyArray<string> =>
  scene.marks.filter((m) => m.part === part || (m.parts ?? []).includes(part)).map((m) => m.id)

/** The parts a scene draws, in drawing order: the anchors a page offers for the drawing. */
export const partsOf = (scene: Scene.Scene): ReadonlyArray<string> => {
  const seen = new Set<string>()
  for (const m of scene.marks) {
    for (const p of [m.part, ...(m.parts ?? [])]) if (p !== undefined) seen.add(p)
  }
  return [...seen]
}
