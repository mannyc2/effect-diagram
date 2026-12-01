import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Type } from "effect-diagram"
import { Cue, Score } from "effect-diagram/score"
import { Flowchart } from "effect-diagram/types"

// Named poses on layers (REWRITE.md at f57f40e5a, "From the character engine", idea 1): a pose is a list of edits on
// one layer; a cue names it, and it replaces the pose before it on its layer and leaves the other layers alone, so a
// cue reads `pose: "waiting"`, not a list of patches.

const FLOW: Flowchart.Model = {
  title: "Paying for postage",
  layout: { type: "flow", direction: "right" },
  nodes: [{ id: "maya", label: "Maya" }, { id: "usps", label: "Postal Service" }],
  edges: [{ from: "maya", to: "usps" }]
}

const POSES: Readonly<Record<string, Score.Pose>> = {
  paying: { layer: "maya", patch: [{ op: "replace", path: "/nodes/0/label", value: "Maya pays" }] },
  waiting: { layer: "maya", patch: [{ op: "replace", path: "/nodes/0/label", value: "Maya waits" }] },
  open: { layer: "usps", patch: [{ op: "replace", path: "/nodes/1/label", value: "Post office, open" }] },
  shut: { layer: "usps", patch: [{ op: "add", path: "/edges/-", value: { from: "usps", to: "maya", label: "closed" } }] }
}

const pose = (name: string, at: Cue.Anchor): Cue.Cue => ({ _tag: "Pose", id: name, at, duration: 400, pose: name })

const resolved = (cues: ReadonlyArray<Cue.Cue>) => Score.resolve(Flowchart, Score.make("flowchart", FLOW, cues, { poses: POSES }))

const labels = (model: unknown) => {
  const flow = model as Flowchart.Model
  return [flow.nodes.map((node) => node.label), flow.edges.map((edge) => `${edge.from}>${edge.to}`)]
}

describe("a pose on a layer", () => {
  it("replaces the pose before it on its layer, and leaves the other layers alone", () => {
    const timeline = resolved([pose("paying", { ms: 0 }), pose("open", { after: "paying" }), pose("waiting", { after: "open" }), pose("shut", { after: "waiting" }), pose("open", { after: "shut", delay: 100 })].map((cue, index) => (index === 4 ? { ...cue, id: "again" } : cue)))
    expect(timeline.problems).toEqual([])
    expect(timeline.changes.map((change) => labels(change.after.model))).toEqual([
      [["Maya pays", "Postal Service"], ["maya>usps"]],
      [["Maya pays", "Post office, open"], ["maya>usps"]],
      // Waiting replaces paying on Maya's layer; the Postal Service's stays open.
      [["Maya waits", "Post office, open"], ["maya>usps"]],
      // Shut puts back what open changed, and adds its own edge.
      [["Maya waits", "Postal Service"], ["maya>usps", "usps>maya"]],
      // Open again takes shut's edge back away.
      [["Maya waits", "Post office, open"], ["maya>usps"]]
    ])
    expect(timeline.changes[3]?.after.poses).toMatchObject({ maya: { name: "waiting" }, usps: { name: "shut" } })
  })

  it("plays as a Vary does, walking between the drawing before and the drawing after", () => {
    const timeline = resolved([pose("shut", { ms: 0 })])
    const change = timeline.changes[0]!
    expect(Score.frame(timeline, 0).picture).toEqual(change.before.picture)
    expect(Score.frame(timeline, 400).picture).toEqual(Type.still(Flowchart.type, change.after.model))
    const midway = Score.frame(timeline, 200).picture
    expect(midway).not.toEqual(change.before.picture)
    expect(midway).not.toEqual(change.after.picture)
  })

  it("is all where a pose names no layer, and a cue naming a pose the score hasn't is a problem with the near name", () => {
    const timeline = Score.resolve(Flowchart, Score.make("flowchart", FLOW, [pose("paying", { ms: 0 }), { ...pose("payng", { ms: 1000 }), id: "typo" }], { poses: { paying: { patch: POSES.paying!.patch } } }))
    expect(timeline.changes[0]?.after.poses).toMatchObject({ all: { name: "paying" } })
    expect(timeline.problems.map((problem) => [problem.code, problem.path, problem.change])).toEqual([["cue-no-pose", "/cues/1/pose", { op: "replace", path: "/cues/1/pose", value: "paying" }]])
  })

  it("is data a score's Schema reads and writes back", () => {
    const score = Score.make("flowchart", FLOW, [pose("open", { ms: 0 })], { poses: POSES })
    expect(Schema.encodeSync(Score.Score)(Schema.decodeUnknownSync(Score.Score)(score))).toEqual(score)
    expect(Cue.channelOf(pose("open", { ms: 0 }))).toBe("model")
  })
})
