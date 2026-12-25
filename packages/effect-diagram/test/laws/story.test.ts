/**
 * The story law (spec 05 §3, law 5) on the toy type and on flowchart, by hand and over generated models, and its
 * planted mutants: `Story`'s own builders but for one, each breaking one of D2's three rules.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Story from "effect-diagram/Story"
import * as Testing from "effect-diagram/testing"
import { Flowchart, Model as FlowchartModel } from "effect-diagram/types/flowchart"
import { Gantt } from "effect-diagram/types/gantt"
import { Pie } from "effect-diagram/types/pie"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { drawing, example, Model, options, Toy } from "../toy.ts"

const { StoryLaws } = Testing

const withNode = (id: string) => (m: Model): Model => ({ ...m, nodes: [...m.nodes, { id, label: id }] })

const flowNode = (id: string) => (m: typeof FlowchartModel.Type): typeof FlowchartModel.Type => ({
  ...m,
  nodes: [...m.nodes, { id, label: id }]
})

/** A scenario that inherits from the scenario before it (the base when there is none), not from the base. */
const ChainedScenario: Testing.StoryLaws.StoryParts = {
  ...StoryLaws.storyParts,
  scenario: (self, id, override) => {
    const before = Option.getOrElse(Array.findLast(self.entries, (e) => e.kind === "scenario"), () => self.entries[0])
    return Story.scenario(self, id, () => override(before.model))
  }
}

/** A step that inherits from the base, not from the step before it. */
const StepFromBase: Testing.StoryLaws.StoryParts = {
  ...StoryLaws.storyParts,
  step: (self, id, change) => Story.step(self, id, () => change(self.entries[0].model))
}

/** A layer that keeps the model of the step before it, not the fresh one it is given. */
const LayerKeepsStep: Testing.StoryLaws.StoryParts = {
  ...StoryLaws.storyParts,
  layer: (self, id) => Story.step(self, id, (previous) => previous)
}

const alone: Model = { nodes: [{ id: "alone", label: "Alone" }], edges: [] }

/** The law on the toy with `parts`: the rule it says broke, or none when it holds. */
const brokenBy = (parts: Testing.StoryLaws.StoryParts) =>
  Effect.match(StoryLaws.storyInheritanceLaw(Toy, example, withNode("added-a"), withNode("added-b"), alone, parts), {
    onFailure: (e) => e.message,
    onSuccess: () => undefined
  })

describe("the story law fails on a planted mutation", () => {
  // The law's story is scenarios a then b, steps a then b, and a layer; each mutant breaks the one rule named, and the
  // rules are checked in that order, so the rule it says is the mutant's own.
  it.effect("Story's own builders, handed in as parts, hold", () =>
    Effect.gen(function*() {
      expect(yield* brokenBy(StoryLaws.storyParts)).toBeUndefined()
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a scenario that inherits from the scenario before it: scenario b draws a's part too", () =>
    Effect.gen(function*() {
      expect(yield* brokenBy(ChainedScenario)).toBe(
        "does not hold: scenario b draws the base changed by b, without scenario a's change"
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a step that inherits from the base: step b loses step a's part", () =>
    Effect.gen(function*() {
      expect(yield* brokenBy(StepFromBase)).toBe(
        "does not hold: step b draws step a changed by b, keeping step a's change"
      )
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a layer that inherits the step before it: it draws that step's parts, not its own model's", () =>
    Effect.gen(function*() {
      expect(yield* brokenBy(LayerKeepsStep)).toBe(
        "does not hold: the layer draws only its own model's parts, inheriting none"
      )
    }).pipe(Effect.provide(Testing.fixedText())))
})

describe("the story law", () => {
  it.effect("storyInheritanceLaw: layers inherit nothing, scenarios the base, steps the step before (toy)", () =>
    StoryLaws.storyInheritanceLaw(Toy, example, withNode("added-a"), withNode("added-b"), {
      nodes: [{ id: "alone", label: "Alone" }],
      edges: []
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("storyInheritanceLaw holds on flowchart", () =>
    Effect.gen(function*() {
      const base = Flowchart.guide.example
      yield* StoryLaws.storyInheritanceLaw(Flowchart, base, flowNode("added-a"), flowNode("added-b"), {
        nodes: [{ id: "alone", label: "Alone" }],
        edges: []
      })
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("a law given changes that cannot tell the rules apart says so", () =>
    Effect.gen(function*() {
      const r = yield* Effect.flip(StoryLaws.storyInheritanceLaw(Toy, example, (m) => m, (m) => m, example))
      expect(r.message).toContain("tell the rules apart")
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect(
    "storyInheritanceProperty: the rules hold over generated models (toy, flowchart, pie, gantt)",
    () =>
      Effect.gen(function*() {
        yield* StoryLaws.storyInheritanceProperty(Toy, { runs: 20 })
        yield* StoryLaws.storyInheritanceProperty(Flowchart, { runs: 20 })
        yield* StoryLaws.storyInheritanceProperty(Pie, { runs: 20 })
        yield* StoryLaws.storyInheritanceProperty(Gantt, { runs: 20 })
      }).pipe(Effect.provide(Testing.fixedText())),
    120_000
  )

  it.effect("storyInheritanceProperty fails on a model whose story does not draw, and does not pass it over", () =>
    Effect.gen(function*() {
      // The guide example with both changes has five nodes, so its story draws and tells the rules apart.
      const crowded = Diagram.make(Model, {
        ...options,
        name: "toy-crowded",
        drawing: (model, context) => {
          if (model.nodes.length > 5) throw new Error(`${model.nodes.length} nodes`)
          return drawing(model, context)
        }
      })
      yield* StoryLaws.storyInheritanceProperty(crowded, { runs: 0 })
      const r = yield* Effect.flip(StoryLaws.storyInheritanceProperty(crowded, { runs: 20 }))
      expect(r.message).toContain("does not hold: the story draws (Error: 6 nodes")
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("storyInheritanceProperty checks the models given, and fails when none can be changed", () =>
    Effect.gen(function*() {
      yield* StoryLaws.storyInheritanceProperty(Toy, { models: [example] })
      const r = yield* Effect.flip(StoryLaws.storyInheritanceProperty(Toy, { models: [{ nodes: [], edges: [] }] }))
      expect(r.message).toContain("checked nothing")
    }).pipe(Effect.provide(Testing.fixedText())))
})
