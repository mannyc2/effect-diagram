// A page that draws the toy type from a model it already holds: the type's Schema-free drawable through
// Diagram.draw (measure, layout, fit, paint, with the layered and rail engines), run once by Effect.runSync with the
// bundled font tables (Text.metricsBuiltin), and the SVG writer. What step 5's draw path costs a page; it holds no
// effect/Schema.
import * as Diagram from "effect-diagram/Diagram"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import { drawable } from "../../packages/effect-diagram/test/toy-draw.ts"
import type { Model } from "../../packages/effect-diagram/test/toy.ts"

/** The model as an SVG string fitted to `width` (the look's reading width when absent). */
export const svg = (model: Model, width?: number): string =>
  Svg.write(
    Effect.runSync(
      Diagram.draw(drawable)(model, { width }).pipe(Effect.provideService(Text.TextMetrics, Text.metricsBuiltin))
    ).scene
  )
