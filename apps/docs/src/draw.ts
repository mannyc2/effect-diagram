/**
 * Drawing for the docs: an example's text read, salvaged and drawn at a width or at every form, measured with the
 * library's bundled tables (`Text.layerBuiltin`), as the server and the browser both measure, so a hydrated view's
 * first scene is the server's.
 */
import * as Diagram from "effect-diagram/Diagram"
import type * as Problem from "effect-diagram/Problem"
import type * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type { Format } from "./Example.ts"
import { read } from "./read.ts"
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

/** One drawing at a width. */
export const at = (p: Prepared, width: number): Diagram.Drawn => run(Diagram.draw(p.diagram)(p.checked, { width }))

/** Every form between 320 and 1440 px, each from the width it starts at, for `Responsive` and `Svg.responsive`. */
export const forms = (p: Prepared): ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }> =>
  run(Diagram.responsive(p.diagram)(p.checked, range)).map((f) => ({ from: f.from, scene: f.drawn.scene }))

/** The parts a scene draws, in drawing order: the anchors a page offers for the drawing. */
export const partsOf = (scene: Scene.Scene): ReadonlyArray<string> => {
  const seen = new Set<string>()
  for (const m of scene.marks) {
    for (const p of [m.part, ...(m.parts ?? [])]) if (p !== undefined) seen.add(p)
  }
  return [...seen]
}
