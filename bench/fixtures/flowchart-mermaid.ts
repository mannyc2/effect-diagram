// A page that draws flowcharts from Mermaid text: `Mermaid.read` with the flowchart codec (front matter, the
// grammar, the model's Schema), then `Diagram.draw` with the built-in text metrics and the SVG writer. What reading
// Mermaid adds to the draw path.
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid } from "effect-diagram/types/flowchart/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

const read = Mermaid.read([mermaid])
const isFlowchart = Schema.is(Flowchart)

/** The text as an SVG string fitted to `width`, or undefined when it does not read as a flowchart. */
export const svg = (text: string, width?: number): string | undefined => {
  const r = read(text)
  if (Result.isFailure(r) || !isFlowchart(r.success.model)) return undefined
  return Svg.write(
    Effect.runSync(
      Diagram.draw(Flowchart)(r.success.model, { width }).pipe(
        Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
      )
    ).scene
  )
}
