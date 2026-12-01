import { describe, expect, it } from "@effect/vitest"
import { Paint, Part } from "effect-diagram"
import { Score } from "effect-diagram/score"
import { Pie } from "effect-diagram/types"
import { NAMES, typeOf } from "./reading.ts"
import { SEEDS } from "./states.ts"

// Each type's steps (REWRITE.md at f57f40e5a, step 7, video idea 3: "a walk through the type's steps (31 of 33 types can't be
// walked today)"): the record of each type a reader walks says so on its Schema, `Part.named(name, { steps: true })`,
// and `Score.steps` reads them, a step each, where the type has no steps of its own, as the flowchart and the
// swimlane have.

/** The types that walk their own steps, and the one with no parts to walk. */
const OWN = new Set(["flowchart", "swimlane"])
const NONE = new Set(["info"])

describe("a type's steps", () => {
  it.each(NAMES.filter((name) => !OWN.has(name) && !NONE.has(name)))("%s marks one record as its steps", (name) => {
    const parts = Object.values(Part.fromSchema(typeOf(name).Model))
    expect(parts.filter((part) => part.steps === true).map((part) => part.name)).toHaveLength(1)
  })

  // The flowchart's and the swimlane's steps are their models' own list, which an example may leave out.
  it.each(NAMES.filter((name) => !OWN.has(name) && !NONE.has(name) && (SEEDS.get(name) ?? []).length > 0))("%s has steps in its examples, each an instance of its steps' part", (name) => {
    const module = typeOf(name)
    const walked = (SEEDS.get(name) ?? []).map((seed) => Score.steps(module, seed.model))
    expect(walked.some((steps) => steps.length > 0)).toBe(true)
    const part = Object.values(Part.fromSchema(module.Model)).find((each) => each.steps === true)?.name
    for (const [at, seed] of (SEEDS.get(name) ?? []).entries()) {
      const instances = Part.instances(module.Model, seed.model).filter((instance) => instance.part === part)
      expect(walked[at]).toEqual(instances.map((instance) => [instance.of]))
    }
  })

  it("lights a pie's slice on a Step cue, where a pie had no steps", () => {
    const pie = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 1], ["Rats", 1]] })
    expect(Score.steps(Pie, pie)).toEqual([[["slices", 0]], [["slices", 1]], [["slices", 2]]])
    const timeline = Score.resolve(Pie, Score.make("pie", pie, [{ _tag: "Step", at: { ms: 0 }, duration: 300, step: 1 }]))
    expect(timeline.problems).toEqual([])
    const lit = Score.frame(timeline, 300).picture
    expect(lit).toEqual(Paint.lit(timeline.first.picture, { step: 1, steps: Score.steps(Pie, pie) }))
    expect(lit).not.toEqual(timeline.first.picture)
  })
})
