import { describe, expect, it } from "@effect/vitest"
import { pipe, Schema } from "effect"
import { Drag } from "effect-diagram/drag"
import { Cue, Score } from "effect-diagram/score"
import { Flowchart } from "effect-diagram/types"

// A score is data (REWRITE.md at f57f40e5a, step 7): a type's model and its cues, one Schema of seven kinds, each anchored on a
// time, a word of a line, the end of another cue or the latest of several, its edits JSON Patch operations.

const FLOW: Flowchart.Model = {
  title: "Paying for postage",
  nodes: [{ id: "maya", label: "Maya" }, { id: "usps", label: "Postal Service" }],
  edges: [{ from: "maya", to: "usps" }]
}

/** One cue of each of the seven kinds, as an agent writes them. */
const CUES: ReadonlyArray<unknown> = [
  { _tag: "Edit", id: "comes", at: { ms: 0 }, patch: [{ op: "add", path: "/nodes/-", value: { id: "box", label: "Box" } }], order: "reading", trace: true },
  { _tag: "Vary", at: { line: "L05", word: "pay", nth: 1, delay: -100 }, align: "lands", duration: 900, patch: [{ op: "replace", path: "/nodes/0/label", value: "Maya pays" }] },
  { _tag: "Step", at: { after: "comes" }, step: 0 },
  { _tag: "Pin", at: { after: "comes", delay: 200 }, part: "node:usps" },
  { _tag: "Camera", at: { max: [{ ms: 400 }, { line: "L06" }] }, on: { node: "usps" }, pad: 24 },
  { _tag: "Follow", at: { ms: 1200 }, on: "node", until: { line: "L06", word: "postage" } },
  { _tag: "Drag", at: { ms: 2000 }, part: "node:box", to: "after Postal Service" }
]

const decode = Schema.decodeUnknownSync(Score.Score)

describe("a score's data", () => {
  it("reads a score with one cue of each kind, and writes it back as it was", () => {
    const score = decode({ type: "flowchart", model: FLOW, cues: CUES, words: { L05: [["pay", 1000, 1300]] }, duration: 3000 })
    expect(score.cues.map((cue) => cue._tag)).toEqual(["Edit", "Vary", "Step", "Pin", "Camera", "Follow", "Drag"])
    expect(score.cues.map(Cue.channelOf)).toEqual(["model", "model", "light", "light", "camera", "camera", "model"])
    expect(Schema.encodeSync(Score.Score)(score)).toEqual({ type: "flowchart", model: FLOW, cues: CUES, words: { L05: [["pay", 1000, 1300]] }, duration: 3000 })
  })

  it("holds a cue to its kind, its edits to JSON Patch's three and its anchor to the four", () => {
    const one = (cue: unknown) => () => decode({ type: "flowchart", model: FLOW, cues: [cue] })
    expect(one({ _tag: "Look", at: { ms: 0 } })).toThrow()
    expect(one({ _tag: "Edit", at: { ms: 0 }, patch: [{ op: "move", from: "/nodes/0", path: "/nodes/1" }] })).toThrow(/add|remove|replace/)
    expect(one({ _tag: "Step", at: { beat: 2 }, step: 0 })).toThrow()
    expect(one({ _tag: "Step", at: { line: "L05", word: "pay", nth: 0 }, step: 0 })).toThrow()
    expect(one({ _tag: "Edit", at: { ms: 0 }, patch: [], overlap: 2 })).toThrow()
    expect(one({ _tag: "Pin", at: { ms: 0 }, part: null })).not.toThrow()
  })

  it("is a type's own score where its Schema is the type's: the model is held to the type's Model", () => {
    const flow = Schema.decodeUnknownSync(Score.schemaOf(Flowchart.Model))
    expect(flow({ type: "flowchart", model: FLOW, cues: [] }).model).toEqual(FLOW)
    expect(() => flow({ type: "flowchart", model: { nodes: "none" }, cues: [] })).toThrow()
    expect(decode({ type: "flowchart", model: { nodes: "none" }, cues: [] }).model).toEqual({ nodes: "none" })
  })

  it("is made from a model and cues, a cue added data-first or in a pipe", () => {
    const step: Cue.Cue = { _tag: "Step", at: { ms: 0 }, step: 0 }
    const pin: Cue.Cue = { _tag: "Pin", at: { after: "x" }, part: "node:maya" }
    const score = Score.make("flowchart", FLOW, [step], { duration: 1000 })
    expect(score).toEqual({ type: "flowchart", model: FLOW, cues: [step], duration: 1000 })
    expect(Score.cue(score, pin)).toEqual({ ...score, cues: [step, pin] })
    expect(pipe(score, Score.cue(pin))).toEqual(Score.cue(score, pin))
    expect(Cue.LENGTH.Edit).toBe(600)
  })
})

// Resolved on its type (step 7: "a score is read like Effect's Cron: data, with getters that take a time"): each
// anchor in milliseconds, each change's span, each moment's model and drawing, every problem at once.

/** The two lines the beat of postage-payment says, as its cue table times them, in milliseconds. */
const WORDS: Cue.Words = {
  L05: [["To", 16570, 16680], ["mail", 16680, 16970], ["the", 16970, 17210], ["box,", 17210, 17570], ["Maya", 17850, 17890], ["has", 17890, 18120], ["to", 18120, 18270], ["pay", 18270, 18490], ["the", 18550, 18730], ["Postal", 18730, 19190], ["Service.", 19190, 19810]],
  L06: [["That", 20669, 20889], ["payment", 20939, 21449], ["is", 21459, 21609], ["called", 21609, 22039], ["postage.", 22059, 22589]]
}

const WALKED: Flowchart.Model = { ...FLOW, steps: [{ nodes: ["maya"], note: "Maya pays." }, { nodes: ["usps"], note: "The Postal Service takes it." }] }

const BOX = { op: "add", path: "/nodes/-", value: { id: "box", label: "Box" } } as const

describe("a score resolved", () => {
  it("anchors each cue in milliseconds: on a time, a word as said, the nth time, a word it starts, after a cue, the latest of several", () => {
    const score = Score.make("flowchart", WALKED, [
      { _tag: "Edit", id: "box", at: { line: "L05", word: "box" }, duration: 150, patch: [BOX] },
      { _tag: "Step", at: { line: "L05", word: "to", nth: 2 }, step: 0 },
      { _tag: "Pin", at: { line: "L06", word: "post" }, part: "node:box" },
      { _tag: "Camera", at: { after: "box", delay: 100 }, on: { node: "box" } },
      { _tag: "Vary", at: { line: "L05", word: "pay" }, align: "lands", duration: 900, patch: [{ op: "replace", path: "/nodes/0/label", value: "Maya pays" }] },
      { _tag: "Step", at: { max: [{ ms: 20000 }, { line: "L06" }], delay: -69 }, step: 1 }
    ], { words: WORDS })
    const timeline = Score.resolve(Flowchart, score)
    expect(timeline.problems).toEqual([])
    expect(timeline.changes.map((change) => [change.cue._tag, change.start, change.end])).toEqual([
      ["Edit", 17210, 17360],
      ["Vary", 17370, 18270],
      ["Camera", 17460, 18460],
      ["Step", 18120, 18420],
      ["Step", 20600, 20900],
      ["Pin", 22059, 22359]
    ])
    // Each moment goes on from the one before it: the box drawn from the Edit on, the label from the Vary.
    const [edit, vary, , step] = timeline.changes
    expect(edit?.before.picture.marks.some((mark) => mark.id === "node:box")).toBe(false)
    expect(edit?.after.picture.marks.some((mark) => mark.id === "node:box")).toBe(true)
    expect(vary?.after.model).toEqual({ ...WALKED, nodes: [{ id: "maya", label: "Maya pays" }, { id: "usps", label: "Postal Service" }, { id: "box", label: "Box" }] })
    expect([step?.after.step, timeline.changes.at(-1)?.after.pin, timeline.changes.at(-1)?.after.camera]).toEqual([0, "node:box", { node: "box" }])
    expect(timeline.duration).toBe(22359)
  })

  it("says every problem at once, each at its path, and leaves its change out", () => {
    const score = Score.make("flowchart", FLOW, [
      { _tag: "Pin", at: { ms: 0 }, part: "node:box" },
      { _tag: "Edit", id: "a", at: { line: "L07" }, patch: [BOX] },
      { _tag: "Edit", at: { line: "L05", word: "pey" }, patch: [BOX] },
      { _tag: "Edit", at: { after: "nobody" }, patch: [BOX] },
      { _tag: "Edit", id: "b", at: { after: "c" }, patch: [BOX] },
      { _tag: "Edit", id: "c", at: { after: "b" }, patch: [BOX] },
      { _tag: "Edit", at: { ms: 100 }, patch: [{ op: "replace", path: "/nodes", value: "none" }] },
      { _tag: "Edit", at: { ms: 1000 }, patch: [{ op: "add", path: "/edges/-", value: { from: "maya", to: "nobody" } }] },
      { _tag: "Edit", at: { ms: 2000 }, patch: [BOX] },
      { _tag: "Edit", at: { ms: 2100 }, patch: [] },
      { _tag: "Step", at: { ms: 3000 }, step: 0 },
      { _tag: "Drag", at: { ms: 4000 }, part: "node:box", to: "Befor “Maya”" },
      { _tag: "Camera", at: { ms: 50, delay: -100 }, on: null }
    ], { words: WORDS, duration: 1000 })
    const timeline = Score.resolve(Flowchart, score, { drag: Drag.performer(Drag.of(Flowchart)) })
    expect(timeline.problems.map((each) => [each.code, each.path, each.severity])).toEqual([
      ["cue-no-line", "/cues/1/at/line", "error"],
      ["cue-no-word", "/cues/2/at/word", "error"],
      ["cue-no-cue", "/cues/3/at/after", "error"],
      ["cue-cycle", "/cues/4/at", "error"],
      ["cue-too-soon", "/cues/12/at", "warning"],
      ["cue-no-part", "/cues/0/part", "error"],
      ["cue-state", "/cues/6/patch", "error"],
      ["cue-state", "/cues/7/patch", "error"],
      ["cue-overlap", "/cues/9/at", "error"],
      ["cue-no-steps", "/cues/10/step", "error"],
      ["cue-no-choice", "/cues/11/to", "error"],
      ["cue-past-end", "/duration", "warning"]
    ])
    // Where a near name is there, the fix is the edit that names it.
    expect(timeline.problems.find((each) => each.code === "cue-no-word")?.change).toEqual({ op: "replace", path: "/cues/2/at/word", value: "pay" })
    expect(timeline.problems.find((each) => each.code === "cue-no-choice")?.change).toEqual({ op: "replace", path: "/cues/11/to", value: "Before “Maya”" })
    expect(timeline.changes.map((change) => [change.cue._tag, change.start])).toEqual([["Camera", 0], ["Edit", 2000]])
    expect(timeline.duration).toBe(2600)
  })

  it("drags a part to the choice its label names, by the type's drag the host gives", () => {
    const withBox: Flowchart.Model = { ...FLOW, nodes: [...FLOW.nodes, { id: "box", label: "Box" }] }
    const score = Score.make("flowchart", withBox, [{ _tag: "Drag", at: { ms: 0 }, part: "node:box", to: "Before “Maya”" }])
    const timeline = Score.resolve(Flowchart, score, { drag: Drag.performer(Drag.of(Flowchart)) })
    expect(timeline.problems).toEqual([])
    expect(timeline.changes[0]?.after.model).toEqual({ ...FLOW, nodes: [{ id: "box", label: "Box" }, ...FLOW.nodes] })
    expect(Score.resolve(Flowchart, score).problems.map((each) => [each.code, each.path])).toEqual([["cue-no-drag", "/cues/0"]])
  })
})

describe("a score's getters", () => {
  /** Three seconds with two changes of 600 ms: an Edit at 500 and a Step at 2000. */
  const timeline = Score.resolve(Flowchart, Score.make("flowchart", WALKED, [
    { _tag: "Edit", at: { ms: 500 }, patch: [BOX] },
    { _tag: "Step", at: { ms: 2000 }, duration: 600, step: 1 }
  ], { duration: 3000 }))

  it("say what shows at a time: the moment, and each channel's change playing with its share", () => {
    const now = Score.at(timeline, 800)
    expect([now.model?.change.cue._tag, now.model?.share, now.light, now.moment]).toEqual(["Edit", 0.5, undefined, timeline.changes[0]?.after])
    expect(Score.at(timeline, 0).moment).toBe(timeline.first)
    expect(Score.at(timeline, 1500)).toEqual({ ms: 1500, moment: timeline.changes[0]?.after })
    // Held to the score's start and end, and a time within half a millisecond of a change's end is on it.
    expect(Score.at(timeline, -5).ms).toBe(0)
    expect(Score.at(timeline, 9000).ms).toBe(3000)
    expect(Score.at(timeline, 1099.6).model).toBeUndefined()
    expect(Score.at(timeline, 1099.4).model?.share).toBeCloseTo(0.999, 3)
    expect(Score.at(800)(timeline)).toEqual(now)
  })

  it("say the points before and after a time, and where each change starts", () => {
    expect(timeline.points).toEqual([0, 500, 1100, 2000, 2600, 3000])
    expect([Score.next(timeline, 0), Score.next(timeline, 499.7), Score.next(timeline, 2600), Score.next(timeline, 3000)]).toEqual([500, 1100, 3000, undefined])
    expect([Score.prev(timeline, 3000), Score.prev(timeline, 500.3), Score.prev(timeline, 0)]).toEqual([2600, 0, undefined])
    expect(Score.starts(timeline)).toEqual([500, 2000])
  })

  it("wait a frame while a change plays, landing on its end, and from a rest to the next point: 3 s with two changes is 40 frames at 30 fps, not 91", () => {
    expect([Score.wait(timeline, 0, 30), Score.wait(timeline, 500, 30), Score.wait(timeline, 1100, 30), Score.wait(timeline, 3000, 30)]).toEqual([500, 1000 / 30, 900, undefined])
    const times = Score.times(timeline, 30)
    expect(times).toHaveLength(40)
    expect(Math.floor(timeline.duration / (1000 / 30)) + 1).toBe(91)
    // Every point is a frame, exactly.
    for (const point of timeline.points) expect(times).toContain(point)
    expect(Score.times(30)(timeline)).toEqual(times)
  })
})
