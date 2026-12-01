import { describe, expect, it } from "@effect/vitest"
import { Motion, Part, Problem } from "effect-diagram"
import { Derived, Score } from "effect-diagram/score"
import { Flowchart, Pie } from "effect-diagram/types"
import { NAMES, typeOf } from "./reading.ts"
import { SEEDS } from "./states.ts"

// Default scores (REWRITE.md at f57f40e5a, step 7, video idea 3: "Derive default scores the way drags are derived"): a model's parts
// brought in one by one in reading, step or written order, a walk through its steps, and the change from one version
// of a model to another, played, each a score that passes its checks, for an agent to edit rather than write from
// nothing.

/** A model as JSON writes it, which a score's moments are. */
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

/** The model a score's timeline ends on. */
const last = (timeline: Score.Timeline): unknown => timeline.changes.at(-1)?.after.model ?? timeline.first.model

const errorsOf = (timeline: Score.Timeline): ReadonlyArray<string> => Problem.errors(timeline.problems).map((problem) => `${problem.code} ${problem.path}: ${problem.what}`)

const FLOW: Flowchart.Model = {
  title: "Paying for postage",
  layout: { type: "flow", direction: "right" },
  nodes: [{ id: "maya", label: "Maya" }, { id: "usps", label: "Postal Service" }, { id: "bank", label: "Bank" }],
  edges: [{ from: "maya", to: "usps", label: "pays" }, { from: "usps", to: "bank" }]
}

describe("a model's parts brought in", () => {
  it("brings each item of the model's lists back by its own Edit, in reading order, each after the one before", () => {
    const score = Derived.reveal(Flowchart, FLOW)
    // A flowchart with no nodes passes its check, so the score starts empty; an edge comes after the nodes it joins.
    expect(score.model).toEqual({ ...json(FLOW) as object, nodes: [], edges: [] })
    expect(score.cues.map((cue) => [cue._tag, cue.id, cue.at])).toEqual([
      ["Edit", "node:maya", { ms: 0 }],
      ["Edit", "node:usps", { after: "node:maya" }],
      ["Edit", "node:bank", { after: "node:usps" }],
      ["Edit", "edge:maya>usps", { after: "node:bank" }],
      ["Edit", "edge:usps>bank", { after: "edge:maya>usps" }]
    ])
    expect(score.cues[3]).toMatchObject({ patch: [{ op: "add", path: "/edges/0", value: { from: "maya", to: "usps", label: "pays" } }] })
    const timeline = Score.resolve(Flowchart, score)
    expect(errorsOf(timeline)).toEqual([])
    expect(last(timeline)).toEqual(json(FLOW))
  })

  it("brings them in by the type's steps, or as the model writes them", () => {
    const pie = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 1], ["Rats", 1]] })
    expect(Derived.reveal(Pie, pie, { order: "steps" }).cues.map((cue) => cue.id)).toEqual(["slice:Dogs", "slice:Cats", "slice:Rats"])
    expect(Derived.reveal(Flowchart, FLOW, { order: "written" }).cues.map((cue) => cue.id)).toEqual(["node:maya", "node:usps", "node:bank", "edge:maya>usps", "edge:usps>bank"])
    // A part comes in after the parts it joins, whatever the order says: drawn down the page, each edge is read before
    // the node it goes to, and waits for it.
    const down = Derived.reveal(Flowchart, { ...FLOW, layout: { type: "flow", direction: "down" } })
    expect(down.cues.map((cue) => cue.id)).toEqual(["node:maya", "node:usps", "edge:maya>usps", "node:bank", "edge:usps>bank"])
    expect(errorsOf(Score.resolve(Flowchart, down))).toEqual([])
    // Written out of reading order, each comes back in its own place in its list, the bank first in the list though last read.
    const shuffled: Flowchart.Model = { ...FLOW, nodes: [FLOW.nodes[2]!, FLOW.nodes[0]!, FLOW.nodes[1]!] }
    const read = Derived.reveal(Flowchart, shuffled)
    expect(read.cues.map((cue) => [cue.id, cue._tag === "Edit" ? cue.patch[0]?.path : undefined])).toEqual([
      ["node:maya", "/nodes/0"],
      ["node:usps", "/nodes/1"],
      ["node:bank", "/nodes/0"],
      ["edge:maya>usps", "/edges/0"],
      ["edge:usps>bank", "/edges/1"]
    ])
    expect(last(Score.resolve(Flowchart, read))).toEqual(json(shuffled))
  })
})

describe("a walk through a model's steps", () => {
  it("lights each step after the one before, each held, then none", () => {
    const pie = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 1]] })
    const score = Derived.walk(Pie, pie, { hold: 800 })
    expect(score.cues.map((cue) => [cue._tag, cue._tag === "Step" ? cue.step : undefined, cue.at])).toEqual([
      ["Step", 0, { ms: 0 }],
      ["Step", 1, { after: "step-0", delay: 800 }],
      ["Step", null, { after: "step-1", delay: 800 }]
    ])
    expect(errorsOf(Score.resolve(Pie, score))).toEqual([])
  })
})

describe("one version of a model played to another", () => {
  it("is one Edit, the JSON Patch from one to the other", () => {
    const after: Flowchart.Model = { ...FLOW, nodes: [...FLOW.nodes, { id: "box", label: "Box" }], edges: [...FLOW.edges, { from: "maya", to: "box" }] }
    const score = Derived.between(Flowchart, FLOW, after)
    expect(score.cues).toHaveLength(1)
    const timeline = Score.resolve(Flowchart, score)
    expect(errorsOf(timeline)).toEqual([])
    expect(last(timeline)).toEqual(json(after))
    expect(Derived.between(Flowchart, FLOW, FLOW).cues).toEqual([])
  })
})

describe("default scores of every type", () => {
  it.each(NAMES.filter((name) => (SEEDS.get(name) ?? []).length > 0))("%s: each passes its checks and ends on the model", (name) => {
    const module = typeOf(name)
    const seeds = SEEDS.get(name) ?? []
    for (const [at, seed] of seeds.entries()) {
      for (const order of ["reading", "steps", "written"] as const) {
        const revealed = Score.resolve(module, Derived.reveal(module, seed.model, { order }))
        expect(errorsOf(revealed)).toEqual([])
        expect(Motion.same(last(revealed), json(seed.model))).toBe(true)
        // Nothing comes twice, and what the start holds is fewer parts, where any could be taken out.
        expect(Part.instances(module.Model, revealed.first.model).length).toBeLessThanOrEqual(Part.instances(module.Model, seed.model).length)
      }
      const walked = Score.resolve(module, Derived.walk(module, seed.model))
      expect(errorsOf(walked)).toEqual([])
      expect(walked.changes).toHaveLength(Score.steps(module, seed.model).length === 0 ? 0 : Score.steps(module, seed.model).length + 1)
      const next = seeds[(at + 1) % seeds.length]!.model
      const played = Score.resolve(module, Derived.between(module, seed.model, next))
      expect(errorsOf(played)).toEqual([])
      expect(Motion.same(last(played), json(next))).toBe(true)
    }
  })
})
