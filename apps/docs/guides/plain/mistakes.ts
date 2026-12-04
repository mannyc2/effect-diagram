// Text with mistakes: an edge to "chek", a node that isn't there. What happens depends on what you ask.
import * as Diagram from "effect-diagram/Diagram"
import * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"

export const input = {
  nodes: [{ id: "write", label: "Write" }, { id: "check", label: "Check" }],
  edges: [{ from: "write", to: "chek" }]
}

// Is it right? The model, or every problem.
export const checked = Diagram.check(Flowchart)(input) // a failure: dangling-ref at /edges/write->chek/to

// What is wrong? Each problem with where it is and its fix.
export const problems = Diagram.problems(Flowchart)(input)

// Can I see it anyway? Repairs what it safely can, draws, and lists what it fixed.
export const drawn = Diagram.drawUnknown(Flowchart)(input, { width: 390 }).pipe(
  Effect.provideService(Text.TextMetrics, Text.metricsBuiltin)
)

// Can I have the repaired model, without a drawing? For `check --fix`, editors and agents.
export const repaired = Diagram.salvage(Flowchart)(input) // { model, applied, problems }
