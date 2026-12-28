// Layout assertions that never depend on the machine's fonts. Drawing measures text through the `TextMetrics`
// service; `Testing.fixedText()` provides one that gives every character the same advance (8 px at 16 px, scaled
// with the font size), so a box's width is arithmetic and a snapshot is the same everywhere.
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { prepareExample } from "../../src/draw.ts"
import render from "../flowchart-format-render.ts"

/** Whether a mark is text: a label, with each line's measured width. */
const isText = Data.taggedEnum<Scene.Mark>().$is("Text")

const p = prepareExample(render)
export const { scene } = Effect.runSync(
  Diagram.draw(p.diagram, p.checked, { width: 1440 }).pipe(Effect.provide(Testing.fixedText()))
)

/** Each node: its label, the label's measured width, and the node's box. */
export const nodes = Array.map(
  Array.filter(Scene.parts(scene), (part) => String.startsWith(part.part, "nodes/")),
  (part) => {
    const label = Array.findFirst(scene.marks, (m) => m.id === `${part.part}#label`).pipe(
      Option.filter(isText)
    )
    return {
      part: part.part,
      label: part.label,
      measured: Option.getOrUndefined(Option.map(label, (l) => l.widths[0])),
      size: Option.getOrUndefined(Option.map(label, (l) => l.font.size)),
      width: part.box.width
    }
  }
)
