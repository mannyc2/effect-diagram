// Fonts and measuring are services. A drawing asks for `TextMetrics` and never names a font file; the program is
// the same value whichever Layer runs it: Geist's own glyph tables (`Text.layerTables` over the bundled fonts),
// the fixed-advance test font (`Testing.fixedText`), or a browser canvas on a page (`Text.layerCanvas`).
import * as Diagram from "effect-diagram/Diagram"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { prepareExample } from "../../src/draw.ts"
import render from "../flowchart-format-render.ts"

const p = prepareExample(render)

/** The drawing, as a program that needs TextMetrics. */
export const program = Diagram.draw(p.diagram, p.checked, { width: 1440 })

const geist = Text.layerTables.pipe(Layer.provideMerge(Text.layerFontsBuiltin))

export const drawn = {
  geist: Effect.runSync(program.pipe(Effect.provide(geist))),
  testFont: Effect.runSync(program.pipe(Effect.provide(Testing.fixedText())))
}

/** Whether a mark is text: its lines, and each one's measured width. */
const isText = Data.taggedEnum<Scene.Mark>().$is("Text")

/** A label's measured width in one drawing. */
export const widthOf = (scene: Diagram.Drawn["scene"], label: string): number | undefined =>
  Array.findFirst(
    scene.marks,
    (m) => (isText(m) && Array.join(m.lines, " ") === label ? Option.some(m.widths[0]) : Option.none())
  ).pipe(Option.getOrUndefined)
