/**
 * A flowchart on a line (DESIGN-3 step 6): the same `Script` plays a diagram's edits with the thesis's blend, held to
 * the library's laws as any actor is. The facts are edits a flowchart might get (a node added, a label changed, a
 * shape changed, an edge taken away), drawn at random; an edit that doesn't hold is a Problem, and the line still
 * keeps every law.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Page from "effect-diagram/Page"
import * as Script from "effect-diagram/Script"
import * as ScriptTesting from "effect-diagram/ScriptTesting"
import * as Svg from "effect-diagram/Svg"
import * as Testing from "effect-diagram/testing/text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"

const edits: ReadonlyArray<Script.Fact> = [
  Script.Patched.make({
    patch: [
      { op: "add", path: "/nodes/-", value: { id: "ship", label: "Ship it" } },
      { op: "add", path: "/edges/-", value: { from: "draw", to: "ship" } }
    ]
  }),
  Script.Patched.make({ patch: [{ op: "replace", path: "/nodes/0/label", value: "Write the model down" }] }),
  Script.Patched.make({ patch: [{ op: "add", path: "/nodes/1/shape", value: "hexagon" }] }),
  Script.Patched.make({ patch: [{ op: "remove", path: "/edges/0" }] }),
  Script.Patched.make({
    patch: [{ op: "add", path: "/nodes/-", value: { id: "test", label: "Test", shape: "round" } }]
  })
]

const facts = Arbitrary.map(
  Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: edits.length - 1 }))),
  (i) => edits[i]!
)

const env = Layer.mergeAll(
  Testing.TestTextMetrics.layer(),
  Page.layerOf(Page.snapshotOf({}, { x: 0, y: 0, width: 800, height: 600 }))
)

describe("a flowchart on a line", () => {
  it.effect("keeps the library's laws over random edits", () =>
    Effect.gen(function*() {
      const first = Flowchart.guide.example
      const results = yield* ScriptTesting.laws(Diagram.actor(Flowchart), {
        runs: 12,
        seed: 6,
        states: Arbitrary.Constant(first),
        facts
      })
      expect(Array.map(results, (r) => r.law)).toEqual(["mix", "move", "seek", "frames", "keys"])
      for (const r of results) expect(r, `${r.law}: ${r.message}`).toMatchObject({ ok: true })
    }).pipe(Effect.provide(env)), { timeout: 60_000 })

  it.effect(
    "draws the same at a time however it is sought, each change between the drawings of its two states",
    () =>
      Effect.gen(function*() {
        const first = Flowchart.guide.example
        const scripts = Arbitrary.array(facts, { minLength: 1, maxLength: 4 })
        const result = yield* Arbitrary.checkEffect(scripts, (told) =>
          Effect.gen(function*() {
            const line = yield* Script.plan(
              Script.make(Array.map(told, (fact, i) => Script.at(600 + i * 700, fact))),
              Diagram.actor(Flowchart),
              first
            )
            const end = Duration.toMillis(line.duration) + 200
            const times = Array.map(Array.range(0, 9), (i) => (end * i) / 9)
            const drawn = (t: number) => Effect.map(line.scene(t), (scene) => Svg.write(scene))
            const forward = yield* Effect.forEach(times, drawn, { concurrency: 1 })
            const backward = Array.reverse(yield* Effect.forEach(Array.reverse(times), drawn, { concurrency: 1 }))
            return Array.every(forward, (svg, i) => svg === backward[i])
          }), { runs: 10, seed: 11 })
        expect(result._tag, Arbitrary.formatCheckFailure(result)).toBe("Passed")
      }).pipe(Effect.provide(env)),
    { timeout: 60_000 }
  )
})
