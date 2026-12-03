// A page that draws sequences from models it already holds: the type's Schema-free drawable through
// `Diagram.draw` with the built-in text metrics (measure, layout on tracks, fit, paint) and the SVG writer. What a
// sequence costs a page that draws; it holds no effect/Schema.
import * as Diagram from "effect-diagram/Diagram"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { drawable } from "effect-diagram/types/sequence/draw"
import type { Sequence } from "effect-diagram/types/sequence/model"
import * as Effect from "effect/Effect"

/** The model as an SVG string fitted to `width` (the look's reading width when absent). */
export const svg = (model: Sequence, width?: number): string =>
  Svg.write(
    Effect.runSync(
      Diagram.draw(drawable)(model, { width }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
    ).scene
  )
