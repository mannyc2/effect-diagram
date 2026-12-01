import { describe, expect, it } from "@effect/vitest"
import { Figure, type Look, Mark, Picture, Problem, Type, View } from "effect-diagram"
import { Score } from "effect-diagram/score"
import { Review } from "effect-diagram/score/review"
import { Flowchart, Gantt } from "effect-diagram/types"

// A score told cue by cue, for review (REWRITE.md at f57f40e5a, step 7, video idea 4: "Check pacing, not just correctness"): which
// parts came, went, moved and changed in each cue, with their boxes and words, so a video can check that a label
// stays up long enough to read and nothing lands under its caption band, and the same in words, so an agent reviews
// a video without watching it. And sheets of one figure over a list of looks or of states (the character engine's
// idea 6), so a reviewer, a person or an agent, sees every one of them in one still.

const FLOW: Flowchart.Model = { title: "Paying for postage", layout: { type: "flow", direction: "right" }, nodes: [{ id: "maya", label: "Maya" }], edges: [] }

const timeline = Score.resolve(
  Flowchart,
  Score.make("flowchart", FLOW, [
    { _tag: "Edit", id: "usps", at: { ms: 0 }, duration: 600, patch: [{ op: "add", path: "/nodes/-", value: { id: "usps", label: "Postal Service" } }] },
    { _tag: "Edit", id: "pays", at: { after: "usps" }, duration: 900, trace: true, patch: [{ op: "add", path: "/edges/-", value: { from: "maya", to: "usps", label: "pays" } }] },
    { _tag: "Vary", id: "named", at: { after: "pays" }, duration: 500, patch: [{ op: "replace", path: "/edges/0/label", value: "postage" }] },
    { _tag: "Pin", id: "lit", at: { after: "named" }, duration: 500, part: "edge:maya>usps" },
    { _tag: "Camera", id: "close", at: { after: "lit" }, duration: 500, on: { node: "usps" } }
  ])
)

describe("a score's facts, cue by cue", () => {
  const facts = Review.facts(timeline)

  it("gives each change's cue, kind, name and span", () => {
    expect(timeline.problems).toEqual([])
    expect(facts.map((fact) => [fact.cue, fact.kind, fact.id, fact.start, fact.end])).toEqual([
      [0, "Edit", "usps", 0, 600],
      [1, "Edit", "pays", 600, 1500],
      [2, "Vary", "named", 1500, 2000],
      [3, "Pin", "lit", 2000, 2500],
      [4, "Camera", "close", 2500, 3000]
    ])
  })

  it("names the parts that came, with their boxes and words, as the moment after the change draws them", () => {
    const usps = facts[0]?.came.find((seen) => seen.id === "node:usps")
    expect(usps?.words).toBe("Postal Service")
    const drawn = Score.frame(timeline, 600).picture.marks.find((mark) => mark.id === "node:usps")
    expect(usps?.box.width).toBeGreaterThanOrEqual(drawn?.shape.type === "box" ? drawn.shape.width : Infinity)
    expect(facts[1]?.came.map((seen) => seen.id)).toContain("edge:maya>usps")
    expect(facts[1]?.came.find((seen) => seen.id === "edge:maya>usps")?.words).toBe("pays")
    expect(facts[0]?.went).toEqual([])
    // What a change brings is its own, not the change before's: a frame on a change's start already holds it, unseen.
    expect([facts[0]?.came.map((seen) => seen.id), facts[0]?.changed]).toEqual([["node:usps"], []])
    expect(facts[1]?.came.map((seen) => seen.id)).toEqual(["edge:maya>usps"])
    // The Postal Service, put beside Maya once an edge joins them, moved.
    expect(facts[1]?.moved.map((seen) => seen.id)).toContain("node:usps")
  })

  it("names what changed in place, a label's new words and a part lit, and the view where a camera moves it", () => {
    expect(facts[2]?.changed.flatMap((seen) => (seen.words === undefined ? [] : [seen.words]))).toContain("postage")
    expect(facts[3]?.changed.length).toBeGreaterThan(0)
    expect(facts[3]?.came).toEqual([])
    expect(facts[2]?.view).toEqual(View.whole(timeline.changes[2]!.after.picture))
    expect(facts[4]?.view).toEqual(Score.frame(timeline, 3000).view)
    expect(facts[4]?.view).not.toEqual(facts[3]?.view)
    expect([facts[4]?.came, facts[4]?.went, facts[4]?.moved, facts[4]?.changed]).toEqual([[], [], [], []])
  })
})

describe("a score in words, cue by cue", () => {
  it("says each change's span, its cue and what it did, as a diff's words say it", () => {
    const said = Review.said(timeline)
    expect(said).toHaveLength(5)
    expect(said[0]).toMatch(/^0\.00 to 0\.60 s, Edit usps: Came: .*node:usps/)
    expect(said[2]).toMatch(/^1\.50 to 2\.00 s, Vary named: .*Changed: /)
    expect(said[4]).toMatch(/^2\.50 to 3\.00 s, Camera close: Nothing changed\. The view moves to /)
  })
})

describe("a score as a strip of stills", () => {
  const strip = Review.strip(timeline)
  const labels = Picture.listed(strip).filter((each) => each.role === "sheet-label").map((each) => each.words)

  it("draws each change's first frame and its last, two to a row, each under its cue and time", () => {
    expect(labels).toEqual([
      "Edit usps, 0.00 s", "Edit usps, 0.60 s",
      "Edit pays, 0.60 s", "Edit pays, 1.50 s",
      "Vary named, 1.50 s", "Vary named, 2.00 s",
      "Pin lit, 2.00 s", "Pin lit, 2.50 s",
      "Camera close, 2.50 s", "Camera close, 3.00 s"
    ])
    // The second still is the drawing once the Postal Service has come, each mark under its cell's number.
    expect(strip.marks.some((mark) => mark.id === "2/node:usps")).toBe(true)
    expect(strip.marks.some((mark) => mark.id === "1/edge:maya>usps")).toBe(false)
  })

  it("draws each still as its frame's view sees it, so the camera's last is the Postal Service close up", () => {
    const view = Score.frame(timeline, 3000).view
    const last = strip.marks.filter((mark) => mark.id.startsWith("10/"))
    expect(last.map((mark) => mark.id)).toContain("10/node:usps")
    expect(last.map((mark) => mark.id)).not.toContain("10/node:maya")
    const box = Picture.bounds({ ...strip, marks: last })
    expect(box.width).toBeLessThanOrEqual(view.width + 0.5)
  })

  it("is the first frame alone for a score with no change", () => {
    const still = Review.strip(Score.resolve(Flowchart, Score.make("flowchart", FLOW)))
    expect(Picture.listed(still).filter((each) => each.role === "sheet-label").map((each) => each.words)).toEqual(["0.00 s"])
  })
})

describe("a score as a gantt chart", () => {
  const chart = Review.gantt(timeline)

  it("is a gantt model, a section a channel and a task a change, its times in milliseconds", () => {
    expect(Problem.errors(Gantt.type.check(chart))).toEqual([])
    expect(chart.sections.map((section) => [section.name, section.tasks.map((task) => task.name)])).toEqual([
      ["model", ["Edit usps", "Edit pays", "Vary named"]],
      ["light", ["Pin lit"]],
      ["camera", ["Camera close"]]
    ])
    expect(chart.sections[0]?.tasks[1]).toEqual({ name: "Edit pays", id: "cue1", start: { type: "date", text: "600" }, end: { type: "duration", value: 900, unit: "ms" } })
  })

  it("draws a bar a change, as long as the change", () => {
    const bars = Type.still(Gantt.type, chart).marks.filter((mark) => mark.role === "task")
    expect(bars.map((bar) => bar.id)).toEqual(["task:cue0", "task:cue1", "task:cue2", "task:cue3", "task:cue4"])
    const width = (id: string) => Picture.bounds({ title: "", width: 0, height: 0, marks: bars.filter((bar) => bar.id === id) }).width
    expect(width("task:cue1") / width("task:cue0")).toBeCloseTo(900 / 600, 1)
  })
})

const LOOKS: Readonly<Record<string, Look.Look>> = {
  screen: {},
  print: { rules: [{ select: { node: "usps" }, set: { fill: "accent" } }] },
  quiet: { rules: [{ select: { node: "maya" }, set: { stroke: "muted" } }] }
}

const labelsOf = (sheet: Mark.Picture) => Picture.listed(sheet).filter((each) => each.role === "sheet-label").map((each) => each.words)

const markOf = (sheet: Mark.Picture, id: string) => sheet.marks.find((mark) => mark.id === id)

describe("a sheet of looks", () => {
  const sheet = Review.looks(Flowchart, FLOW, LOOKS)

  it("draws the model in each look, under its name, as a figure of the type with that look draws it", () => {
    expect(labelsOf(sheet)).toEqual(["screen", "print", "quiet"])
    for (const [at, look] of Object.values(LOOKS).entries()) {
      const drawn = Figure.draw(Figure.make(Flowchart, look), FLOW)
      expect(sheet.marks.filter((mark) => mark.id.startsWith(`${at + 1}/`)).map((mark) => [mark.id, mark.fill, mark.stroke])).toEqual(drawn.marks.map((mark) => [`${at + 1}/${mark.id}`, mark.fill, mark.stroke]))
    }
    expect(markOf(sheet, "2/node:maya")?.fill).not.toBe("accent")
  })

  it("lays them out as near a square as they go, or in the columns given", () => {
    // Three looks, two to a row: the third under the first.
    const left = (sheet: Mark.Picture, cell: number) => Mark.bounds(markOf(sheet, `${cell}/node:maya`) ?? { id: "", role: "", of: [], shape: { type: "box", x: NaN, y: NaN, width: 0, height: 0 } })
    expect(left(sheet, 3).x).toBeCloseTo(left(sheet, 1).x, 6)
    expect(left(sheet, 3).y).toBeGreaterThan(left(sheet, 1).y)
    expect(left(sheet, 2).x).toBeGreaterThan(left(sheet, 1).x)
    const tall = Review.looks(Flowchart, FLOW, LOOKS, { columns: 1 })
    expect([left(tall, 2).x, left(tall, 3).x]).toEqual([left(tall, 1).x, left(tall, 1).x])
  })

  it("is an empty picture where no look is given", () => {
    expect(Review.looks(Flowchart, FLOW, {}).marks).toEqual([])
  })
})

describe("a sheet of states", () => {
  const paid: Flowchart.Model = { ...FLOW, nodes: [...FLOW.nodes, { id: "usps", label: "Postal Service" }], edges: [{ from: "maya", to: "usps", label: "pays" }] }
  const sheet = Review.states(Flowchart, { start: FLOW, paid })

  it("draws each state under its name, as its type draws it", () => {
    expect(labelsOf(sheet)).toEqual(["start", "paid"])
    expect(sheet.marks.filter((mark) => mark.id.startsWith("2/")).map((mark) => mark.id)).toEqual(Type.still(Flowchart.type, paid).marks.map((mark) => `2/${mark.id}`))
    expect(markOf(sheet, "1/edge:maya>usps")).toBeUndefined()
    expect(markOf(sheet, "2/edge:maya>usps")).toBeDefined()
  })

  it("is an empty picture where no state is given", () => {
    expect(Review.states(Flowchart, {}).marks).toEqual([])
  })
})
