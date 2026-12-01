import { describe, expect, it } from "@effect/vitest"
import { Mark, Paint, Problem, Type, View } from "effect-diagram"
import { Cue, Score } from "effect-diagram/score"
import { Flowchart, Gantt, Pie, Treemap, XyChart } from "effect-diagram/types"

// A score's frame at any time (REWRITE.md at f57f40e5a, step 7: "frames that blend edits and walk numbers, orders from the model,
// a camera, lines drawn on"), drawn fresh from the timeline, so `Score.frame(timeline, ms)` is random access.

const FLOW: Flowchart.Model = {
  title: "Paying for postage",
  nodes: [{ id: "maya", label: "Maya" }, { id: "usps", label: "Postal Service" }],
  edges: [{ from: "maya", to: "usps" }],
  steps: [{ nodes: ["maya"], note: "Maya pays." }, { nodes: ["usps"], note: "The Postal Service takes it." }]
}

const timelineOf = (cues: ReadonlyArray<Cue.Cue>, model: Flowchart.Model = FLOW) => {
  const timeline = Score.resolve(Flowchart, Score.make("flowchart", model, cues, { duration: 2000 }))
  expect(timeline.problems).toEqual([])
  return timeline
}

/** A box to a millionth of a pixel. */
const near = (box: Mark.Box | undefined) => box === undefined ? undefined : [box.x, box.y, box.width, box.height].map((value) => Math.round(value * 1e6) / 1e6)
const markOf = (picture: Mark.Picture, id: string) => picture.marks.find((mark) => mark.id === id)

const BOX: Cue.Cue = { _tag: "Edit", at: { ms: 0 }, duration: 600, patch: [{ op: "add", path: "/nodes/-", value: { id: "box", label: "Box" } }, { op: "add", path: "/edges/-", value: { from: "usps", to: "box" } }] }

describe("a score's frame", () => {
  it("is the drawing itself between changes, the whole of it in view", () => {
    const timeline = timelineOf([{ ...BOX, at: { ms: 500 } }])
    const rest = Score.frame(timeline, 200)
    expect(rest.picture).toBe(timeline.first.picture)
    expect(rest.view).toEqual(View.whole(timeline.first.picture))
    expect(Score.frame(timeline, 1500).picture).toBe(timeline.changes[0]?.after.picture)
    expect(Score.frame(1500)(timeline)).toEqual(Score.frame(timeline, 1500))
  })

  it("keeps the whole in view through a change, from the view before it at its start to the view after at its end", () => {
    const timeline = timelineOf([{ ...BOX, at: { ms: 500 } }])
    const change = timeline.changes[0]
    if (change === undefined) throw new Error("no change")
    // The box makes the drawing bigger, and a frame of the change is drawn at the size of the bigger end: its view
    // still starts where the rest before it was, so the drawing doesn't jump at the change's start.
    expect(Score.frame(timeline, 500).view).toEqual(View.whole(timeline.first.picture))
    expect(Score.frame(timeline, 1100).view).toEqual(View.whole(change.after.picture))
    const midway = Score.frame(timeline, 800).view
    expect(midway.width).toBeGreaterThan(View.whole(timeline.first.picture).width)
    expect(midway.width).toBeLessThan(View.whole(change.after.picture).width)
  })

  it("plays an Edit as a staged motion: what comes arrives in its stage, the last", () => {
    // The box comes first in the list, so the boxes that stay move over, then it comes in.
    const timeline = timelineOf([{ ...BOX, patch: [{ op: "add", path: "/nodes/0", value: { id: "box", label: "Box" } }, { op: "add", path: "/edges/-", value: { from: "box", to: "maya" } }] }])
    const change = timeline.changes[0]
    if (change === undefined) throw new Error("no change")
    // Nothing leaves, so the two stages are what stays moving, then what comes arriving.
    expect(markOf(Score.frame(timeline, 200).picture, "node:maya")).not.toEqual(markOf(timeline.first.picture, "node:maya"))
    const early = Score.frame(timeline, 200).picture
    expect(markOf(early, "node:box")?.opacity).toBe(0)
    const late = Score.frame(timeline, 450).picture
    expect(markOf(late, "node:box")?.opacity).toBeGreaterThan(0)
    expect(markOf(late, "node:box")?.opacity).toBeLessThan(1)
    expect(Score.frame(timeline, 600).picture).toBe(change.after.picture)
    // In any order, a time is drawn the same.
    expect(Score.frame(timeline, 450)).toEqual(Score.frame(timeline, 450))
  })

  it("brings an Edit's parts in one after another in its order, as read, as drawn, by a list or by the type's steps", () => {
    const three: Cue.Cue = { _tag: "Edit", at: { ms: 0 }, duration: 900, patch: [{ op: "add", path: "/nodes/-", value: { id: "a", label: "A" } }, { op: "add", path: "/nodes/-", value: { id: "b", label: "B" } }], order: { list: "/nodes" } }
    const timeline = timelineOf([three])
    // Four parts in the list's order, each a quarter of the time: maya, usps, a, b. At 3/8 of the time, a hasn't come.
    const shown = (ms: number, id: string) => markOf(Score.frame(timeline, ms).picture, id)?.opacity ?? 1
    expect([shown(300, "node:a"), shown(300, "node:b")]).toEqual([0, 0])
    expect(shown(600, "node:a")).toBeGreaterThan(0)
    expect(shown(600, "node:b")).toBe(0)
    const reversed = timelineOf([{ ...three, order: ["node:b", "node:a"] }])
    expect(markOf(Score.frame(reversed, 300).picture, "node:b")?.opacity).toBeGreaterThan(0)
    expect(markOf(Score.frame(reversed, 300).picture, "node:a")?.opacity).toBe(0)
    const read = timelineOf([{ ...three, order: "reading" }])
    expect(Score.frame(read, 899).picture.marks.length).toBe(Score.frame(timeline, 899).picture.marks.length)
  })

  it("draws an Edit's coming lines on along their length, where it traces them", () => {
    const timeline = timelineOf([{ ...BOX, trace: true }])
    const line = markOf(Score.frame(timeline, 500).picture, "edge:usps>box")
    expect(line?.trace).toBeGreaterThan(0)
    expect(line?.trace).toBeLessThan(1)
    expect(line?.opacity).toBeUndefined()
    // A box isn't a line: it fades in.
    expect(markOf(Score.frame(timeline, 500).picture, "node:box")?.trace).toBeUndefined()
  })

  it("walks a Vary's numbers, drawing the model between, each slice of a pie keyed by its label as it moves", () => {
    const pie = Pie.make({ title: "Pets", slices: [["Dogs", 3], ["Cats", 1]] })
    const timeline = Score.resolve(Pie, Score.make("pie", pie, [{ _tag: "Vary", at: { ms: 0 }, duration: 1000, patch: [{ op: "replace", path: "/slices", value: [{ label: "Cats", value: 3 }, { label: "Dogs", value: 1 }] }] }]))
    expect(timeline.problems).toEqual([])
    const half = Score.frame(timeline, 500).picture
    // Keyed by label, Cats goes 1 to 3 and Dogs 3 to 1, as the type draws the model between: in the old order before
    // halfway, and the new one from it, as an order can't be between. Eased, halfway in time is 0.875 of the way.
    expect(half).toEqual(Type.still(Pie.type, { ...pie, slices: [{ label: "Cats", value: 2.75 }, { label: "Dogs", value: 1.25 }] }))
    // A tenth in, eased 0.271 of the way: 2 times that is 0.542, walked in hundredths, two decimals past the ends'.
    expect(Score.frame(timeline, 100).picture).toEqual(Type.still(Pie.type, { ...pie, slices: [{ label: "Dogs", value: 2.46 }, { label: "Cats", value: 1.54 }] }))
    expect(Score.frame(timeline, 0).picture).toEqual(timeline.first.picture)
    expect(Score.frame(timeline, 1000).picture).toBe(timeline.changes[0]?.after.picture)
  })

  it("walks a number in even steps of two decimals past its ends', so its words show no more, and rest on its end", () => {
    const tree = Treemap.make({ roots: [{ name: "Fees", value: 15 }, { name: "Stamps", value: 10 }] })
    const timeline = Score.resolve(Treemap, Score.make("treemap", tree, [{ _tag: "Vary", at: { ms: 0 }, duration: 1000, patch: [{ op: "replace", path: "/roots/0/value", value: 25 }] }]))
    expect(timeline.problems).toEqual([])
    const said = (ms: number) => (markOf(Score.frame(timeline, ms).picture, "node:Fees:value")?.words?.lines ?? []).flatMap((line) => line.runs.map((run) => run.text)).join("")
    // Every frame writes the value with two decimals at the most, where a blended number would write every one.
    for (let ms = 0; ms <= 1000; ms += 25) expect(said(ms)).toMatch(/^\d+(\.\d{1,2})?$/)
    expect([said(0), said(500), said(1000)]).toEqual(["15", "23.75", "25"])
    // Eased, the last moments before the end are within half a step of it: the value is its end's, and at rest.
    expect(said(999.4)).toBe("25")
    expect(markOf(Score.frame(timeline, 999.4).picture, "node:Fees:value")).toEqual(markOf(timeline.changes[0]!.after.picture, "node:Fees:value"))
  })

  // The two a sweep of the score laws found, every other cue a Pose: the model between the ends draws no tick 5 on
  // the gantt's axis, and no value over the bar chart's first two bars, though both ends draw them.
  it("keeps every mark both ends of a Vary draw in each frame between, where the model between draws it not", () => {
    const gantt: Gantt.Model = {
      title: "A Gantt Diagram",
      dateFormat: "YYYY-MM-DD",
      sections: [
        { name: "Section", tasks: [{ name: "A task", id: "a1", start: { type: "date", text: "2014-01-01" }, end: { type: "duration", value: 30, unit: "d" } }, { name: "Another task", start: { type: "after", ids: ["a1"] }, end: { type: "duration", value: 20, unit: "d" } }] },
        { name: "Another", tasks: [{ name: "Task in Another", start: { type: "date", text: "2014-01-12" }, end: { type: "duration", value: 12, unit: "d" } }, { name: "another task", end: { type: "duration", value: 24, unit: "d" } }] }
      ]
    }
    const swapped: ReadonlyArray<Problem.Edit> = [
      { op: "replace", path: "/sections/1/tasks/0/end/value", value: 24 },
      { op: "replace", path: "/sections/1/tasks/0/name", value: "another task" },
      { op: "remove", path: "/sections/1/tasks/0/start" },
      { op: "replace", path: "/sections/1/tasks/1/end/value", value: 12 },
      { op: "replace", path: "/sections/1/tasks/1/name", value: "Task in Another" },
      { op: "add", path: "/sections/1/tasks/1/start", value: { type: "date", text: "2014-01-12" } }
    ]
    const sales = [5000, 6000, 7500, 8200, 9500, 10500, 11000, 10200, 9200, 8500, 7000, 6000]
    const chart: XyChart.Model = {
      title: "Sales Revenue",
      xAxis: { categories: ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"] },
      yAxis: { title: "Revenue (in $)", min: 4000, max: 11000 },
      series: [{ kind: "bar", values: sales }, { kind: "line", values: sales }],
      showValues: true,
      width: 900,
      height: 600
    }
    const barred: ReadonlyArray<Problem.Edit> = [
      { op: "replace", path: "/series/0/values/0", value: 6000 },
      { op: "replace", path: "/series/0/values/1", value: 5000 },
      { op: "replace", path: "/series/1/kind", value: "bar" },
      { op: "add", path: "/series/2", value: { kind: "line", values: sales } }
    ]
    const gone = <Model>(timeline: Score.Timeline<Model>): ReadonlyArray<string> => {
      const change = timeline.changes[0]!
      const both = change.before.picture.marks.map((mark) => mark.id).filter((id) => change.after.picture.marks.some((mark) => mark.id === id))
      return Array.from({ length: 51 }, (_, at) => at * 20).flatMap((ms) => {
        const shown = new Set(Score.frame(timeline, ms).picture.marks.map((mark) => mark.id))
        return both.filter((id) => !shown.has(id)).map((id) => `${ms}: ${id}`)
      })
    }
    const ganttLine = Score.resolve(Gantt, Score.make("gantt", gantt, [{ _tag: "Vary", at: { ms: 0 }, duration: 1000, patch: swapped }]))
    const chartLine = Score.resolve(XyChart, Score.make("xychart", chart, [{ _tag: "Vary", at: { ms: 0 }, duration: 1000, patch: barred }]))
    expect([ganttLine.problems, chartLine.problems]).toEqual([[], []])
    expect([gone(ganttLine), gone(chartLine)]).toEqual([[], []])
  })

  it("lights a Step and a Pin, blended from the light before", () => {
    const timeline = timelineOf([{ _tag: "Step", at: { ms: 0 }, duration: 400, step: 1 }, { _tag: "Pin", at: { ms: 1000 }, duration: 0, part: "node:maya" }])
    const picture = timeline.first.picture
    const steps = Flowchart.type.steps?.(FLOW) ?? []
    expect(Score.frame(timeline, 400).picture).toEqual(Paint.lit(picture, { step: 1, steps }))
    expect(Score.frame(timeline, 1000).picture).toEqual(Paint.lit(picture, { pin: "node:maya", step: 1, steps }))
    const midway = Score.frame(timeline, 200).picture
    expect(midway).not.toEqual(picture)
    expect(midway).not.toEqual(Paint.lit(picture, { step: 1, steps }))
  })

  it("aims a Camera at the parts its selector picks, on the path between, and back at the whole", () => {
    const timeline = timelineOf([{ _tag: "Camera", at: { ms: 0 }, on: { node: "usps" }, pad: 10 }, { _tag: "Camera", at: { ms: 1000 }, duration: 500, on: null }])
    const picture = timeline.first.picture
    const usps = View.around(picture, ["node:usps"], 10)
    expect(Score.frame(timeline, 0).view).toEqual(View.whole(picture))
    expect(near(Score.frame(timeline, 1000).view)).toEqual(near(usps))
    expect(near(Score.frame(timeline, 999.9).view)).toEqual(near(usps))
    expect(Score.frame(timeline, 1500).view).toEqual(View.whole(picture))
    // Midway it is between the two middles, on the line from one to the other.
    const mid = Score.frame(timeline, 500).view
    const middle = (view: Mark.Box) => [view.x + view.width / 2, view.y + view.height / 2] as const
    const [x0, y0] = middle(View.whole(picture))
    const [x1, y1] = middle(usps ?? View.whole(picture))
    const [x, y] = middle(mid)
    expect((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)).toBeCloseTo(0, 3)
    expect(Math.min(x0, x1) <= x && x <= Math.max(x0, x1)).toBe(true)
  })

  it("keeps a Follow's part in view as it moves", () => {
    // Three wide boxes come in before it, so it moves far, and fast: a third of 300 ms.
    const wide = (id: string) => ({ op: "add", path: "/nodes/0", value: { id, label: `A much longer box called ${id}` } }) as const
    const moved: Cue.Cue = { _tag: "Edit", at: { ms: 0 }, duration: 300, patch: [wide("one"), wide("two"), wide("three")] }
    const timeline = timelineOf([moved, { _tag: "Follow", at: { ms: 0 }, on: { node: "usps" }, until: { ms: 300 } }])
    const travel = (ms: number) => View.around(Score.frame(timeline, ms).picture, ["node:usps"], 0)?.x ?? 0
    expect(travel(300) - travel(0)).toBeGreaterThan(150)
    for (const ms of Array.from({ length: 31 }, (_, step) => step * 10)) {
      const { picture, view } = Score.frame(timeline, ms)
      const box = View.around(picture, ["node:usps"], 0)
      if (box === undefined) throw new Error("no usps")
      expect(box.x >= view.x - 1e-6 && box.y >= view.y - 1e-6 && box.x + box.width <= view.x + view.width + 1e-6 && box.y + box.height <= view.y + view.height + 1e-6).toBe(true)
    }
  })
})
