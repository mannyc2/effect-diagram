// Limits as a problem, not a hang. Every read and drawing runs under `Kernel.Budget`: a text longer than `maxSource`
// or a model of more than `maxParts` parts fails `TooLarge` before any layout, and a layout that runs past `maxUnits`
// fails with a typed `DrawError` (`BudgetExceeded`); `drawTotal` turns that into a `too-large` problem and an empty
// scene. The defaults (200,000 characters, 2,000 parts) hold the module graph; tighter budgets show each limit on it.
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Text from "effect-diagram/Text"
import { mermaid } from "effect-diagram/types/flowchart/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import graph from "../flowchart-effect-module-graph.ts"

/** The read under a budget: the model, or the limit it passed. */
export const read = (budget: Partial<Kernel.Limits>) => Mermaid.read([mermaid])(graph.text, { budget })

export const model = Result.getOrThrow(Schema.decodeResult(mermaid.codec)(graph.text))

/** Runs a drawing with the default budget, or with a cap on its units of layout work. */
const budgeted = <A, E>(maxUnits: number | undefined, drawing: Effect.Effect<A, E, Text.TextMetrics>) =>
  Effect.runSync(
    drawing.pipe(
      Effect.updateService(Kernel.Budget, (budget) => (maxUnits === undefined ? budget : { ...budget, maxUnits })),
      Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
    )
  )

/** The drawing, or the typed `DrawError` that stopped it. */
export const drawn = (maxUnits?: number) =>
  budgeted(maxUnits, Effect.result(Diagram.draw(mermaid.diagram, model, { width: 960 })))

/** The total drawing: past the cap, a `too-large` problem and an empty scene. */
export const drawnTotal = (maxUnits?: number) =>
  budgeted(maxUnits, Diagram.drawTotal(mermaid.diagram, model, { width: 960 }))
