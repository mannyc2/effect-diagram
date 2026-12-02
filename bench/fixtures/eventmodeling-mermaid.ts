// A page that draws event models from Mermaid text: `Mermaid.read` with the event modeling codec (front matter, the
// grammar, the model's Schema), then `Diagram.draw` with the built-in text metrics and the SVG writer. What reading
// Mermaid adds to the draw path.
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { EventModeling } from "effect-diagram/types/eventmodeling"
import { mermaid } from "effect-diagram/types/eventmodeling/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

const read = Mermaid.read([mermaid])
const isEventModel = Schema.is(EventModeling)

/** The text as an SVG string fitted to `width`, or undefined when it does not read as an event model. */
export const svg = (text: string, width?: number): string | undefined => {
  const r = read(text)
  if (Result.isFailure(r) || !isEventModel(r.success.model)) return undefined
  return Svg.write(
    Effect.runSync(
      Diagram.draw(EventModeling)(r.success.model, { width }).pipe(
        Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
      )
    ).scene
  )
}
