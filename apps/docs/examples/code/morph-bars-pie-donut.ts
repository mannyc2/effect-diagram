// One dataset, three drawings, two morphs. The bars and the slices carry the same key (the folder's name), so
// `Motion.between` pairs each bar with its slice; the donut is the pie with a ring, so its slices pair by part.
import * as Diagram from "effect-diagram/Diagram"
import * as Motion from "effect-diagram/Motion"
import * as Text from "effect-diagram/Text"
import { Pie } from "effect-diagram/types/pie"
import { mermaid as xychart } from "effect-diagram/types/xychart/mermaid"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { areas, bars } from "../morph-bars-pie-donut.ts"

const width = 640
const draw = <M, E>(type: Diagram.Diagram<M, E>, model: M) =>
  Effect.runSync(
    Diagram.draw(type)(model, { width }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
  )
    .scene

const pie = { title: "Lines of source, by folder", slices: areas.map((a) => ({ label: a.area, value: a.lines })) }

export const scenes = {
  bars: draw(xychart.diagram, Schema.decodeSync(xychart.codec)(bars)),
  pie: draw(Pie, pie),
  donut: draw(Pie, { ...pie, ring: 0.55 })
}

// Bars into slices, matched by key first; then the pie opens into a donut.
export const toPie = Motion.between(scenes.bars, scenes.pie, { match: ["key", "part"], duration: 600 })
export const toDonut = Motion.between(scenes.pie, scenes.donut, { duration: 400 })

/** Each folder's mark in two scenes: the pairs the morph makes. */
export const pairs = (from: typeof scenes.bars, to: typeof scenes.pie) =>
  areas.map((a) => ({
    folder: a.area,
    from: from.marks.find((m) => m.key === a.area && m.role !== "label")?.id,
    to: to.marks.find((m) => m.key === a.area && m.role !== "label")?.id
  }))
