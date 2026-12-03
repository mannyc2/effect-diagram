// A page that draws XY charts from models it already holds: the type's Schema-free drawable through `Diagram.draw`
// with the built-in text metrics (the chart kit, scales, the fit ladder, paint) and the SVG writer. What an XY chart
// costs a page that draws; it holds no effect/Schema.
import * as Diagram from "effect-diagram/Diagram"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { drawable } from "effect-diagram/types/xychart/draw"
import type { XyChart } from "effect-diagram/types/xychart/model"
import * as Effect from "effect/Effect"

/** The chart as an SVG string fitted to `width` (the look's reading width when absent). */
export const svg = (model: XyChart, width?: number): string =>
  Svg.write(
    Effect.runSync(
      Diagram.draw(drawable)(model, { width }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
    ).scene
  )
