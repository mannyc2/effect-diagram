// An agent's answer, drawn whatever it holds, repaired with the fixes its problems carry, and drawn again.
import * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import * as Patch from "effect-diagram/Patch"
import * as Problem from "effect-diagram/Problem"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"

// Two mistakes: `review`'s shape is misspelt, and the last edge goes to `merg`, a node that is not there.
export const answer: unknown = {
  nodes: [
    { id: "draft", label: "Draft" },
    { id: "review", label: "Approved?", shape: "diamnd" },
    { id: "merge", label: "Merge" }
  ],
  edges: [{ from: "draft", to: "review" }, { from: "review", to: "merg" }]
}

export const drawAndRepair = (input: unknown, width: number) =>
  Effect.gen(function*() {
    // Input nobody has checked goes to `drawUnknown`: it salvages, draws what is left and lists the problems.
    const first = yield* Diagram.drawUnknown(Flowchart, input, { width })
    if (first.problems.length === 0) return first

    // `Problem.fixes` is every problem's fix as one JSON Patch. It applies to the input as it was given, not to
    // `first.model`: salvage has already dropped what the fixes repair.
    const repaired = Patch.applyUnknown(Flowchart)(input, Problem.fixes(first.problems))
    if (Result.isFailure(repaired)) return first

    // The repaired model is a checked flowchart model, so it goes to `draw`.
    return yield* Diagram.draw(Flowchart, repaired.success, { width })
  })

// The program asks for `Text.TextMetrics`; its entry point provides it: `Effect.provide(Layers.headless)`.
export const repaired = drawAndRepair(answer, 640)

// A selection by a field's value, typed by the Schema: `where: { shpe: "diamond" }` does not compile.
export const decisions = Flowchart.select("nodes", { where: { shape: "diamond" } })

// `Part.select(type)(model, selection)` runs a selection over a model: the parts it picks, each `{ collection, id }`,
// in the model's order. Over the repaired answer, the one diamond: `review`.
export const picked = Effect.map(repaired, (drawn) => Part.select(Flowchart)(drawn.model, decisions))
