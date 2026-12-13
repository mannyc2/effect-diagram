// One dataset, three drawings, two morphs. The bars and the slices carry the same key (the folder's name), so
// `Transition.between` pairs each bar with its slice; the donut is the pie with a ring, so its slices pair by part.
import * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import * as Transition from "effect-diagram/Transition"
import { Pie } from "effect-diagram/types/pie"
import { mermaid as xychart } from "effect-diagram/types/xychart/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { areas, bars } from "../morph-bars-pie-donut.ts"

const width = 640
const draw = <M, E>(type: Diagram.Diagram<M, E>, model: M) =>
  Effect.runSync(
    Diagram.draw(type, model, { width }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
  )
    .scene

const pie = {
  title: "Lines of source, by folder",
  slices: Array.map(areas, (a) => ({ label: a.area, value: a.lines }))
}

export const scenes = {
  bars: draw(xychart.diagram, Result.getOrThrow(Schema.decodeResult(xychart.codec)(bars))),
  pie: draw(Pie, pie),
  donut: draw(Pie, { ...pie, ring: 0.55 })
}

// Bars into slices, matched by key first; then the pie opens into a donut.
export const toPie = Transition.between(scenes.bars, scenes.pie, { match: ["key", "part"], duration: 600 })
export const toDonut = Transition.between(scenes.pie, scenes.donut, { duration: 400 })

/** A folder's mark in a scene, its label aside. */
const markOf = (scene: typeof scenes.bars, folder: string) =>
  Array.findFirst(scene.marks, (m) => m.key === folder && m.role !== "label").pipe(
    Option.map((m) => m.id),
    Option.getOrUndefined
  )

/** Each folder's mark in two scenes: the pairs the morph makes. */
export const pairs = (from: typeof scenes.bars, to: typeof scenes.pie) =>
  Array.map(areas, (a) => ({ folder: a.area, from: markOf(from, a.area), to: markOf(to, a.area) }))
