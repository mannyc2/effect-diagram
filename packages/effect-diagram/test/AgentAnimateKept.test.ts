/**
 * The agent's `animate` over a diagram with a mistake in it: what can be kept is animated, and what was left out is said,
 * as `draw` and `diff` say it. The edge from a leads to zz, which is no node.
 */
import { expect, layer } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { host } from "./host.ts"

const nodes = [{ id: "a", label: "A" }, { id: "b", label: "B" }]
const whole = { type: "flowchart", model: { nodes, edges: [{ from: "a", to: "b" }] } }
const lost = { type: "flowchart", model: { nodes, edges: [{ from: "a", to: "b" }, { from: "a", to: "zz" }] } }

const ways: ReadonlyArray<readonly [string, Omit<Agent.AnimateParams, "diagram">]> = [
  ["built part by part", {}],
  ["under a motion", { motion: { steps: [{ _tag: "Hold", duration: 100 }] } }],
  ["as a story's first state", {
    story: [{ _tag: "Step", id: "more", patch: [{ op: "add", path: "/nodes/-", value: { id: "c", label: "C" } }] }]
  }]
]

layer(host)("a diagram with an edge that leads nowhere", (it) => {
  for (const [way, params] of ways) {
    it.effect(`is animated without it ${way}, which is said and is not ok`, () =>
      Effect.gen(function*() {
        const answer = yield* Agent.animate({ diagram: lost, ...params })
        expect(Array.map(answer.problems, (p) => [p.code, p.severity, p.at])).toEqual([
          ["dangling-ref", "error", "/edges/a->zz/to"]
        ])
        expect(answer.ok).toBe(false)
        expect(answer.summary).toContain("dangling-ref at /edges/a->zz/to")
        // The rest plays as it does where nothing is wrong, and there nothing is said.
        const right = yield* Agent.animate({ diagram: whole, ...params })
        expect([right.ok, right.problems, right.durationMs]).toEqual([true, [], answer.durationMs])
      }))
  }

  it.effect("is said beside what is wrong with the story", () =>
    Effect.gen(function*() {
      const answer = yield* Agent.animate({
        diagram: lost,
        story: [{ _tag: "Layer", id: "x", model: { nodes: 1 } }]
      })
      expect(Array.map(answer.problems, (p) => p.at)).toEqual(["/edges/a->zz/to", "/story"])
      expect([answer.ok, answer.durationMs]).toEqual([false, 0])
    }))
})
