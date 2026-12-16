/** The story law (spec 05 §3, law 5) on the toy type and on flowchart, by hand and over generated models. */
import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import { Flowchart, Model as FlowchartModel } from "effect-diagram/types/flowchart"
import { Gantt } from "effect-diagram/types/gantt"
import { Pie } from "effect-diagram/types/pie"
import * as Effect from "effect/Effect"
import { example, type Model, Toy } from "../toy.ts"

const { StoryLaws } = Testing

const holds = (r: Testing.LawResult) => expect(r, `${r.law}: ${r.message}`).toMatchObject({ ok: true })

const withNode = (id: string) => (m: Model): Model => ({ ...m, nodes: [...m.nodes, { id, label: id }] })

const flowNode = (id: string) => (m: typeof FlowchartModel.Type): typeof FlowchartModel.Type => ({
  ...m,
  nodes: [...m.nodes, { id, label: id }]
})

describe("the story law", () => {
  it.effect("storyInheritanceLaw: layers inherit nothing, scenarios the base, steps the step before (toy)", () =>
    Effect.gen(function*() {
      holds(
        yield* StoryLaws.storyInheritanceLaw(Toy, example, withNode("added-a"), withNode("added-b"), {
          nodes: [{ id: "alone", label: "Alone" }],
          edges: []
        })
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("storyInheritanceLaw holds on flowchart", () =>
    Effect.gen(function*() {
      const base = Flowchart.guide.example
      holds(
        yield* StoryLaws.storyInheritanceLaw(Flowchart, base, flowNode("added-a"), flowNode("added-b"), {
          nodes: [{ id: "alone", label: "Alone" }],
          edges: []
        })
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a law given changes that cannot tell the rules apart says so", () =>
    Effect.gen(function*() {
      const r = yield* StoryLaws.storyInheritanceLaw(Toy, example, (m) => m, (m) => m, example)
      expect(r.ok).toBe(false)
      expect(r.message).toContain("tell the rules apart")
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect(
    "storyInheritanceProperty: the rules hold over generated models (toy, flowchart, pie, gantt)",
    () =>
      Effect.gen(function*() {
        holds(yield* StoryLaws.storyInheritanceProperty(Toy, { runs: 20 }))
        holds(yield* StoryLaws.storyInheritanceProperty(Flowchart, { runs: 20 }))
        holds(yield* StoryLaws.storyInheritanceProperty(Pie, { runs: 20 }))
        holds(yield* StoryLaws.storyInheritanceProperty(Gantt, { runs: 20 }))
      }).pipe(Effect.provide(Testing.fixedText())),
    120_000
  )

  it.effect("storyInheritanceProperty checks the models given, and fails when none can be changed", () =>
    Effect.gen(function*() {
      holds(yield* StoryLaws.storyInheritanceProperty(Toy, { models: [example] }))
      const r = yield* StoryLaws.storyInheritanceProperty(Toy, { models: [{ nodes: [], edges: [] }] })
      expect(r.ok).toBe(false)
      expect(r.message).toContain("checked nothing")
    }).pipe(Effect.provide(Testing.fixedText())))
})
