import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { type Mark, View } from "effect-diagram"
import { Cue, Score } from "effect-diagram/score"
import { Flowchart } from "effect-diagram/types"

// Camera set-ups apart from the cut list (REWRITE.md at f57f40e5a, "From the character engine", idea 7): a score
// names its set-ups once, each a kind, a subject and a framing, and a cue cuts to one by name, so a page names its
// views of a large figure and a link opens one.

const FLOW: Flowchart.Model = {
  title: "Paying for postage",
  layout: { type: "flow", direction: "right" },
  nodes: [{ id: "maya", label: "Maya" }, { id: "usps", label: "Postal Service" }, { id: "bank", label: "Bank" }],
  edges: [{ from: "maya", to: "usps" }, { from: "usps", to: "bank" }]
}

const SETUPS: Readonly<Record<string, Score.Setup>> = {
  wide: { kind: "full" },
  usps: { kind: "close", on: { node: "usps" }, pad: 8 },
  push: { kind: "push", on: { node: "usps" }, pad: 8 },
  shaky: { kind: "hand-held", on: { node: "usps" }, pad: 16 }
}

const cut = (id: string, setup: string, ms: number): Cue.Cue => ({ _tag: "Cut", id, at: { ms }, setup })

const resolved = (cues: ReadonlyArray<Cue.Cue>) => Score.resolve(Flowchart, Score.make("flowchart", FLOW, cues, { setups: SETUPS, duration: 4000 }))

const middle = (view: Mark.Box) => [view.x + view.width / 2, view.y + view.height / 2]

describe("a cut to a set-up", () => {
  it("frames its subject as a Camera cue of the same subject and pad does, at once, and the whole drawing for full", () => {
    const timeline = resolved([cut("close", "usps", 1000), cut("back", "wide", 2000)])
    expect(timeline.problems).toEqual([])
    const camera = Score.resolve(Flowchart, Score.make("flowchart", FLOW, [{ _tag: "Camera", at: { ms: 1000 }, duration: 0, on: { node: "usps" }, pad: 8 }], { duration: 4000 }))
    expect(Score.frame(timeline, 1000).view).toEqual(Score.frame(camera, 1000).view)
    expect(Score.frame(timeline, 1500).view).toEqual(Score.frame(camera, 1500).view)
    expect(Score.frame(timeline, 999).view).toEqual(View.whole(timeline.first.picture))
    expect(Score.frame(timeline, 2500).view).toEqual(View.whole(timeline.first.picture))
    expect(timeline.changes.map((change) => change.after.setup)).toEqual(["usps", "wide"])
    expect(Cue.channelOf(cut("close", "usps", 0))).toBe("camera")
  })

  it("pushes in on its subject until the next change of the camera: a quarter wider at first, its framing by the end", () => {
    const timeline = resolved([cut("in", "push", 1000), cut("back", "wide", 3000)])
    expect(timeline.problems).toEqual([])
    const close = Score.frame(resolved([cut("close", "usps", 1000)]), 1500).view
    const widths = [1000, 1500, 2000, 2500, 2999].map((ms) => Score.frame(timeline, ms).view.width)
    expect(widths[0]).toBeCloseTo(close.width * 1.25, 6)
    for (let at = 1; at < widths.length; at++) expect(widths[at]).toBeLessThan(widths[at - 1] ?? 0)
    expect(widths[4]).toBeCloseTo(close.width, 1)
    // Held on its subject's middle all the while.
    for (const ms of [1000, 2000, 2999]) middle(Score.frame(timeline, ms).view).forEach((value, at) => expect(value).toBeCloseTo(middle(close)[at] ?? NaN, 6))
  })

  it("drifts a hand-held view a little round its framing, as a function of the time", () => {
    const timeline = resolved([cut("held", "shaky", 1000)])
    expect(timeline.problems).toEqual([])
    const framed = Score.frame(Score.resolve(Flowchart, Score.make("flowchart", FLOW, [{ _tag: "Camera", at: { ms: 1000 }, duration: 0, on: { node: "usps" }, pad: 16 }], { duration: 4000 })), 1500).view
    const views = [1100, 1500, 1900, 2700].map((ms) => Score.frame(timeline, ms).view)
    for (const view of views) {
      expect(Math.abs(view.x - framed.x)).toBeLessThanOrEqual(framed.width / 100 + 1e-9)
      expect(Math.abs(view.y - framed.y)).toBeLessThanOrEqual(framed.width / 100 + 1e-9)
      expect([view.width, view.height]).toEqual([framed.width, framed.height])
    }
    expect(new Set(views.map((view) => `${view.x},${view.y}`)).size).toBe(views.length)
  })

  it("shows a frame a step through a push or a hand-held, and one at a still set-up's rest", () => {
    const pushed = Score.times(resolved([cut("in", "push", 1000), cut("back", "wide", 3000)]), 10)
    expect(pushed.filter((ms) => ms > 1000 && ms < 3000)).toHaveLength(19)
    expect(Score.times(resolved([cut("close", "usps", 1000)]), 10)).toEqual([0, 1000, 4000])
  })

  it("is a problem where a cue names a set-up the score hasn't, with the near name, or one whose subject isn't drawn", () => {
    const timeline = Score.resolve(Flowchart, Score.make("flowchart", FLOW, [cut("typo", "usp", 1000), cut("gone", "post", 2000)], {
      setups: { ...SETUPS, post: { kind: "close", on: { node: "post" } } }
    }))
    expect(timeline.problems.map((problem) => [problem.code, problem.path, problem.change])).toEqual([
      ["cue-no-setup", "/cues/0/setup", { op: "replace", path: "/cues/0/setup", value: "usps" }],
      ["cue-no-part", "/cues/1/setup", undefined]
    ])
  })

  it("is left by a Camera cue, and is data a score's Schema reads and writes back", () => {
    const timeline = resolved([cut("close", "usps", 1000), { _tag: "Camera", id: "free", at: { ms: 2000 }, on: null }])
    expect(timeline.changes.map((change) => change.after.setup)).toEqual(["usps", null])
    const score = Score.make("flowchart", FLOW, [cut("close", "usps", 1000)], { setups: SETUPS })
    expect(Schema.encodeSync(Score.Score)(Schema.decodeUnknownSync(Score.Score)(score))).toEqual(score)
  })
})
