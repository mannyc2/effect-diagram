// A page that morphs an XY chart's bars into a pie's slices, row by row, on a seekable timeline: both charts' Schema-
// free drawables through `Diagram.draw` with the built-in text metrics, Motion's `timeline` (a `Show` with a
// transition, which pairs a bar and a slice by their row's key), and the SVG writer for each frame. What a page pays
// for the chart morph; it holds no effect/Schema.
import * as Diagram from "effect-diagram/Diagram"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { drawable as pie } from "effect-diagram/types/pie/draw"
import { drawable as xychart } from "effect-diagram/types/xychart/draw"
import type { XyChart } from "effect-diagram/types/xychart/model"
import * as Effect from "effect/Effect"

const drawn = <M>(drawable: Diagram.Drawable<M>, model: M, width?: number): Scene.Scene =>
  Effect.runSync(
    Diagram.draw(drawable)(model, { width }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
  ).scene

/** A timeline from the chart's bars to a pie of its first series, and a seek that writes the frame at `time` ms. */
export const morph = (model: XyChart, width?: number, duration = 600) => {
  const bars = drawn(xychart, model, width)
  const slices = drawn(pie, {
    ...(model.title === undefined ? {} : { title: model.title }),
    slices: model.rows.map((r) => ({ label: r.label, value: Math.max(0, r.values[0] ?? 0) }))
  }, width)
  const line = Motion.timeline([{ _tag: "Show", scene: bars }, {
    _tag: "Show",
    scene: slices,
    transition: { duration }
  }])
  return { duration: line.duration, frame: (time: number): string => Svg.write(line.at(time)) }
}
