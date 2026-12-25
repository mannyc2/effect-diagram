/**
 * Golden program 6 (spec 08 §2): an agent's untrusted input drawn, every problem's fix applied to the input as given,
 * and the repaired model drawn again. The program is the spec's text.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Layers from "effect-diagram/Layers"
import * as Patch from "effect-diagram/Patch"
import * as Problem from "effect-diagram/Problem"
import * as Text from "effect-diagram/Text"
import * as Flowchart from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"

// ── The program, as spec 08 writes it ─────────────────────────────────────────

export const agentDrawAndRepair = (untrustedInput: unknown, width: number) =>
  Effect.gen(function*() {
    // Untrusted LLM JSON uses explicit `drawUnknown` (never blanket catchDefect in `Diagram.draw`!)
    const first = yield* Diagram.drawUnknown(Flowchart.Flowchart, untrustedInput, { width })
    if (first.problems.length === 0) return first

    // Every problem's deterministic fix, as one RFC 6902 patch, applied to the input as it was given: the salvaged
    // `first.model` has already dropped what the fixes repair (a shape that is none, an edge to a missing node)
    const repaired = Patch.applyUnknown(Flowchart.Flowchart)(untrustedInput, Problem.fixes(first.problems))
    if (Result.isFailure(repaired)) return first

    // Re-draw and verify using type-safe `Diagram.select`
    const next = yield* Diagram.draw(Flowchart.Flowchart, repaired.success, { width })
    const overloadedNodes = Flowchart.Flowchart.select("nodes", { where: { shape: "diamond" } })

    return { ...next, decisionSelector: overloadedNodes }
  }).pipe(Effect.provide(Layers.headless))

// ── Its assertions ────────────────────────────────────────────────────────────

/** An agent's flowchart with two mistakes: b's shape misspelt, and an edge to a node `c` that does not exist. */
const input = {
  nodes: [{ id: "a", label: "Start" }, { id: "b", label: "Valid?", shape: "diamnd" }],
  edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }]
}

describe("golden program 6: the agent's draw, repair and redraw", () => {
  it.effect("the input has the two problems the loop is there to repair", () =>
    Effect.gen(function*() {
      const first = yield* Diagram.drawUnknown(Flowchart.Flowchart, input, { width: 640 })
      expect(Array.map(first.problems, (p) => [p.code, p.at])).toEqual([
        ["wrong-value", "/nodes/b/shape"],
        ["dangling-ref", "/edges/b->c/to"]
      ])
      // Salvage dropped what the fixes repair, which is why the program patches the input and not `first.model`: the
      // shape, not the node that has it, so b and its line are drawn.
      expect(first.model).toEqual({
        nodes: [{ id: "a", label: "Start" }, { id: "b", label: "Valid?" }],
        edges: [{ from: "a", to: "b" }]
      })
    }).pipe(Effect.provide(Layers.headless)))

  it.effect("comes back with no problems: b a diamond, both nodes kept, every edge between nodes that exist", () =>
    Effect.gen(function*() {
      const out = yield* agentDrawAndRepair(input, 640)
      expect(out.problems).toEqual([])
      expect(out.model.nodes).toHaveLength(2)
      expect(Array.findFirst(out.model.nodes, (n) => n.id === "b").pipe(Result.fromOption(() => "no b"))).toEqual(
        Result.succeed({ id: "b", label: "Valid?", shape: "diamond" })
      )
      const ids = Array.map(out.model.nodes, (n) => n.id)
      // The edge to c is removed, not retargeted: c is no misspelling of a or of b, and a → b is all the agent drew.
      expect(out.model.edges).toEqual([{ from: "a", to: "b" }])
      for (const edge of out.model.edges) {
        expect(ids).toContain(edge.from)
        expect(ids).toContain(edge.to)
      }
    }))

  it.effect("a text service that dies is a defect of the program, not a problem with the input", () =>
    Effect.gen(function*() {
      // The program provides its own text service (`Layers.headless`), so the host's broken one is put under the
      // call the program starts with, `Diagram.drawUnknown`, on the same input.
      const broken = new Error("the text service is down")
      const dying = Layer.succeed(Text.TextMetrics, Text.TextMetrics.of({ prepare: () => Effect.die(broken) }))
      const exit = yield* Effect.exit(
        Diagram.drawUnknown(Flowchart.Flowchart, input, { width: 640 }).pipe(Effect.provide(dying))
      )
      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true)
      expect(Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined).toBe(broken)
    }))
})
