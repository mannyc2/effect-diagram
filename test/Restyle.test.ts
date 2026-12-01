import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { Mark, Paint, Part, Rule } from "effect-diagram"
import { Cue, Score } from "effect-diagram/score"
import { Flowchart } from "effect-diagram/types"

// A look swapped and blended in time (REWRITE.md at f57f40e5a, "From the character engine", idea 2): a cue that
// changes the look changes only paint, so it lays nothing out, and each mark's paint is blended from the old look to
// the new, as a page eases from its screen look to its print look.

const FLOW: Flowchart.Model = {
  title: "Paying for postage",
  layout: { type: "flow", direction: "right" },
  nodes: [{ id: "maya", label: "Maya" }, { id: "usps", label: "Postal Service" }],
  edges: [{ from: "maya", to: "usps" }]
}

const LOOKS: Readonly<Record<string, Score.Look>> = {
  print: { rules: [{ select: { node: "usps" }, set: { fill: "accent", opacity: 0.5 } }] },
  quiet: { rules: [{ select: { node: "maya" }, when: "payer", set: { stroke: "muted" } }], selections: { payer: { select: { node: "maya" } } } }
}

const restyle = (id: string, look: string | null, at: Cue.Anchor): Cue.Cue => ({ _tag: "Restyle", id, at, duration: 600, look })

const resolved = (cues: ReadonlyArray<Cue.Cue>, options: Readonly<{ look?: string }> = {}) =>
  Score.resolve(Flowchart, Score.make("flowchart", FLOW, cues, { looks: LOOKS, ...options }))

const boxes = (picture: Mark.Picture) => picture.marks.map((mark) => [mark.id, Mark.bounds(mark)])

const usps = (picture: Mark.Picture) => picture.marks.find((mark) => mark.id === "node:usps")

describe("a look swapped", () => {
  it("repaints the drawing in the look's rules, moves nothing, and takes the look off again", () => {
    const timeline = resolved([restyle("print", "print", { ms: 0 }), restyle("plain", null, { after: "print" })])
    expect(timeline.problems).toEqual([])
    const [on, off] = timeline.changes
    const painted = Paint.apply(timeline.first.picture, Rule.resolve(LOOKS.print?.rules ?? [], Part.instances(Flowchart.Model, FLOW)))
    expect(on?.after.picture).toEqual(painted)
    expect(on?.after.look).toBe("print")
    expect(on === undefined ? [] : boxes(on.after.picture)).toEqual(boxes(timeline.first.picture))
    expect(on === undefined ? undefined : usps(on.after.picture)?.opacity).toBe(0.5)
    expect(off?.after.picture).toEqual(timeline.first.picture)
    expect(off?.after.look).toBeNull()
  })

  it("blends each mark's paint from the look before to the look after, in place", () => {
    const timeline = resolved([restyle("print", "print", { ms: 0 })])
    const change = timeline.changes[0]
    expect(change).toBeDefined()
    if (change === undefined) return
    expect(Score.frame(timeline, 0).picture).toEqual(change.before.picture)
    expect(Score.frame(timeline, 600).picture).toEqual(change.after.picture)
    for (const ms of [100, 300, 500]) expect(boxes(Score.frame(timeline, ms).picture)).toEqual(boxes(change.before.picture))
    const midway = usps(Score.frame(timeline, 300).picture)
    // Its fill a mix of the type's own and the look's accent, its opacity between the two.
    expect(typeof midway?.fill === "object" && "mix" in midway.fill ? midway.fill.mix.map(([tone]) => tone) : midway?.fill).toContain("accent")
    expect(midway?.opacity).toBeGreaterThan(0.5)
    expect(midway?.opacity).toBeLessThan(1)
    // Nothing comes or goes, so the blend takes the whole of the time: a sixth in, it has begun.
    expect(usps(Score.frame(timeline, 100).picture)?.opacity).toBeLessThan(1)
  })

  it("draws the model's later changes in the look, and the model between a Vary's ends", () => {
    const timeline = resolved([
      restyle("print", "print", { ms: 0 }),
      { _tag: "Edit", id: "bank", at: { after: "print" }, duration: 600, patch: [{ op: "add", path: "/nodes/-", value: { id: "bank", label: "Bank" } }] },
      { _tag: "Vary", id: "named", at: { after: "bank" }, duration: 600, patch: [{ op: "replace", path: "/nodes/1/label", value: "Post office" }] }
    ])
    expect(timeline.problems).toEqual([])
    expect(timeline.changes.map((change) => usps(change.after.picture)?.opacity)).toEqual([0.5, 0.5, 0.5])
    expect(usps(Score.frame(timeline, 1500).picture)?.opacity).toBe(0.5)
    const drawn = [timeline.drawn(FLOW, "print"), timeline.drawn(FLOW)].map((picture) => (picture === undefined ? undefined : usps(picture)?.opacity))
    expect(drawn).toEqual([0.5, undefined])
  })

  it("starts in the score's look, and its rules' selections hold", () => {
    const timeline = resolved([restyle("print", "print", { ms: 0 })], { look: "quiet" })
    expect(timeline.problems).toEqual([])
    expect(timeline.first.look).toBe("quiet")
    expect(timeline.first.picture.marks.find((mark) => mark.id === "node:maya")?.stroke).toBe("muted")
    // The quiet look is taken off as the print look is put on.
    expect(timeline.changes[0]?.after.picture.marks.find((mark) => mark.id === "node:maya")?.stroke).not.toBe("muted")
  })

  it("is a problem where a cue or the score names a look the score hasn't, with the near name, and warns of a channel it leaves out", () => {
    const timeline = Score.resolve(Flowchart, Score.make("flowchart", FLOW, [restyle("typo", "prnt", { ms: 0 })], {
      looks: { ...LOOKS, grown: { rules: [{ select: { node: "maya" }, set: { grow: 1.5, fill: "accent" } }] } },
      look: "quite"
    }))
    expect(timeline.problems.map((problem) => [problem.code, problem.path, problem.severity, problem.change])).toEqual([
      ["score-no-look", "/look", "error", { op: "replace", path: "/look", value: "quiet" }],
      ["look-not-paint", "/looks/grown/rules/0/set", "warning", undefined],
      ["cue-no-look", "/cues/0/look", "error", { op: "replace", path: "/cues/0/look", value: "print" }]
    ])
    expect(timeline.first.look).toBeNull()
  })

  it("is data a score's Schema reads and writes back", () => {
    const score = Score.make("flowchart", FLOW, [restyle("print", "print", { ms: 0 })], { looks: LOOKS, look: "quiet" })
    expect(Schema.encodeSync(Score.Score)(Schema.decodeUnknownSync(Score.Score)(score))).toEqual(score)
    expect(Cue.channelOf(restyle("print", "print", { ms: 0 }))).toBe("model")
  })
})
