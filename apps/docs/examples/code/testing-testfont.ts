// Layout assertions that never depend on the machine's fonts. Drawing measures text through the `TextMetrics`
// service; `Testing.fixedText()` provides one that gives every character the same advance (8 px at 16 px, scaled
// with the font size), so a box's width is arithmetic and a snapshot is the same everywhere.
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"
import { prepareExample } from "../../src/draw.ts"
import render from "../flowchart-format-render.ts"

const p = prepareExample(render)
export const { scene } = Effect.runSync(
  Diagram.draw(p.diagram)(p.checked, { width: 1440 }).pipe(Effect.provide(Testing.fixedText()))
)

/** Each node: its label, the label's measured width, and the node's box. */
export const nodes = Scene.parts(scene)
  .filter((part) => part.part.startsWith("nodes/"))
  .map((part) => {
    const label = scene.marks.find((m) => m.id === `${part.part}#label`)
    return {
      part: part.part,
      label: part.label,
      measured: label?._tag === "Text" ? label.widths[0] : undefined,
      size: label?._tag === "Text" ? label.font.size : undefined,
      width: part.box.width
    }
  })
