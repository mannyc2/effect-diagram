// A diagram type is a Schema: `Flowchart` is the Schema of a flowchart's model, and Schema's own functions work on it.
import * as Diagram from "effect-diagram/Diagram"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

export const model = Result.getOrThrow(
  Schema.decodeResult(Flowchart.schema)({
    nodes: [{ id: "write", label: "Write the model" }, { id: "draw", label: "Draw it" }],
    edges: [{ from: "write", to: "draw" }]
  })
)

export const isFlowchart = Schema.is(Flowchart.schema)(model) // true

// What it adds to the Schema: a name, a drawing, its forms, a guide for agents.
export const name = Flowchart.name // "flowchart"
export const forAgents = Diagram.toJsonSchema(Flowchart) // the JSON Schema an agent writes models against
