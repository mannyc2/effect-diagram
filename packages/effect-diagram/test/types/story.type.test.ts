/**
 * A story and the `animate` verb used wrongly do not compile: a change of another type's model, a layer of another
 * type, an optic into another model, a story built from something not a diagram; and compiling one needs only text
 * metrics and fails only as a draw does, while `animate` needs exactly the verbs' services and never fails. Each
 * `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import type * as Diagram from "effect-diagram/Diagram"
import type * as Solver from "effect-diagram/Solver"
import * as Story from "effect-diagram/Story"
import type * as Text from "effect-diagram/Text"
import type * as Effect from "effect/Effect"
import { example, type Model, Toy } from "../toy.ts"

const other = (n: number): number => n + 1

describe("a story, used wrongly", () => {
  it("S1: a change is a patch or a function of the story's own model", () => {
    const story = Story.make(Toy, example)
    // @ts-expect-error TS2769 a change of a number is no change of the toy's model
    const wrong = Story.step(story, "x", other)
    expect(Story.isStory(wrong)).toBe(true)
    expect(Story.isStory(Story.step(story, "x", [{ op: "remove", path: "/notes" }]))).toBe(true)
    expect(Story.isStory(story.pipe(Story.step("x", (m: Model) => m)))).toBe(true)
  })

  it("S2: a layer is a model of the story's own type", () => {
    const story = Story.make(Toy, example)
    // @ts-expect-error TS2769 a layer of another shape is not a board of this story
    const wrong = Story.layer(story, "x", { rows: [] })
    expect(Story.isStory(wrong)).toBe(true)
  })

  it("S3: a step's optic reaches into the story's own model", () => {
    const story = Story.make(Toy, example)
    const at = Toy.at("nodes", "draft")
    expect(Story.isStory(Story.step(story, "x", at.modify((n) => ({ ...n, label: "Sketch" }))))).toBe(true)
    // @ts-expect-error TS2322 the node's label is a string, not a number
    const wrong = Story.step(story, "x", at.modify((n) => ({ ...n, label: 1 })))
    expect(Story.isStory(wrong)).toBe(true)
  })

  it("S4: a story starts from a diagram", () => {
    // @ts-expect-error TS2740 a schema alone is no diagram
    const wrong = () => Story.make(Toy.schema, example)
    expect(typeof wrong).toBe("function")
  })

  it("S5: compiling needs text metrics only, and fails only as a draw does", () => {
    expectTypeOf(Story.compile(Story.make(Toy, example))).toEqualTypeOf<
      Effect.Effect<Story.CompiledStory<Model>, Diagram.DrawError | Solver.LayoutError, Text.TextMetrics>
    >()
  })

  it("S6: animate needs exactly the verbs' services, and answers every request", () => {
    expectTypeOf(Agent.animate).returns.toEqualTypeOf<Effect.Effect<Agent.AnimateResult, never, Agent.Requirements>>()
  })
})
