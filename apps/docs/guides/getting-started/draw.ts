// Drawing a type the library has: Mermaid text in, SVG out. No `Part` anywhere.
import * as Diagram from "effect-diagram/Diagram"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import { mermaid } from "effect-diagram/types/flowchart/mermaid"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

export const text = `flowchart LR
  write[Write the text] --> read[Read it] --> draw[Draw it]`

// The type's Mermaid codec is a Schema from text to the model: decoding reads and checks in one step.
export const model = Schema.decodeEffect(mermaid.codec)(text)

export const svg = model.pipe(
  Effect.flatMap((m) => Diagram.draw(Flowchart)(m, { width: 390 })),
  Effect.map(({ scene }) => Svg.write(scene)),
  Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
)
