// A page that draws user journeys from models it already holds: the type's Schema-free drawable through
// `Diagram.draw` with the built-in text metrics (measure, layout on tracks, fit, paint) and the SVG writer. What a
// git graph costs a page that draws; it holds no effect/Schema.
import * as Diagram from "effect-diagram/Diagram"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { drawable } from "effect-diagram/types/journey/draw"
import type { Journey } from "effect-diagram/types/journey/model"
import * as Effect from "effect/Effect"

/** The model as an SVG string fitted to `width` (the look's reading width when absent). */
export const svg = (model: Journey, width?: number): string =>
  Svg.write(
    Effect.runSync(
      Diagram.draw(drawable)(model, { width }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
    ).scene
  )
