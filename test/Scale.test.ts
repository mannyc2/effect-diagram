/**
 * How a chart's numbers become places (src/internal/kit/Scale.ts): the round step a scale's ticks land on, a domain
 * the data makes, made round at both ends and kept to 0 where bars stand on it, a band's places and the room its bars
 * take, and the parts of a whole stacked one after another. Held through the xy chart's and the pie's drawings, which
 * are drawn on it, as a reader sees them.
 */
import { describe, expect, it } from "@effect/vitest"
import { Mark, Picture } from "effect-diagram"
import { Pie, XyChart } from "effect-diagram/types"

/** The words of a vertical chart's labels on its axis of values, from the bottom up. */
const valueLabels = (model: XyChart.Model): ReadonlyArray<string> =>
  Picture.withRole(XyChart.type.draw(model), "axis-label")
    .filter((mark) => mark.of[0] === "yAxis")
    .map((mark) => mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ") ?? "")

/** A line through two values, under a scale of its own or one it's given. */
const line = (values: ReadonlyArray<number>, yAxis?: XyChart.Range): XyChart.Model => ({ ...(yAxis === undefined ? {} : { yAxis }), series: [{ kind: "line", values }] })

/** Numbers each within a billionth of the one expected at its place. */
const near = (found: ReadonlyArray<number>, expected: ReadonlyArray<number>): void => expected.forEach((value, index) => expect(found[index]).toBeCloseTo(value, 9))

/** A picture's boxes of a role, in order. */
const boxes = (picture: Picture.Picture, role: string): ReadonlyArray<Mark.Box> =>
  Picture.withRole(picture, role).flatMap((mark) => (mark.shape.type === "box" ? [mark.shape] : []))

describe("a tick's step", () => {
  it("lands on 1, 2 or 5 times a power of ten, and a step below 1 is found by division, so 0.3 is written as itself", () => {
    expect(valueLabels(line([10, 90], { min: 0, max: 100 }))).toEqual(["0", "10", "20", "30", "40", "50", "60", "70", "80", "90", "100"])
    expect(valueLabels(line([1, 2], { min: 0, max: 20 }))).toEqual(["0", "2", "4", "6", "8", "10", "12", "14", "16", "18", "20"])
    expect(valueLabels(line([10, 20], { min: 0, max: 50 }))).toEqual(["0", "5", "10", "15", "20", "25", "30", "35", "40", "45", "50"])
    expect(valueLabels(line([0.1, 0.9], { min: 0, max: 1 }))).toEqual(["0", "0.1", "0.2", "0.3", "0.4", "0.5", "0.6", "0.7", "0.8", "0.9", "1"])
    expect(valueLabels(line([0.1, 0.2], { min: 0, max: 0.3 }))).toEqual(["0", "0.05", "0.1", "0.15", "0.2", "0.25", "0.3"])
  })
})

describe("a scale the data makes", () => {
  it("is made round at both ends, a step out from its least and its most value wherever they are, and leaves out a value that isn't a number", () => {
    expect(valueLabels(line([13, 97]))).toEqual(["10", "20", "30", "40", "50", "60", "70", "80", "90", "100"])
    expect(valueLabels(line([50, 97, 13]))).toEqual(valueLabels(line([13, 97])))
    expect(valueLabels(line([13, Number.NaN, 97]))).toEqual(valueLabels(line([13, 97])))
  })

  it("keeps 0 in it where bars stand on it, and not for a line", () => {
    expect(valueLabels({ series: [{ kind: "bar", values: [13, 97] }] })).toEqual(["0", ...valueLabels(line([13, 97]))])
    expect(valueLabels({ series: [{ kind: "bar", values: [-13, -97] }] }).at(-1)).toBe("0")
    expect(valueLabels(line([13, 97]))[0]).toBe("10")
  })

  it("widens a single value by half of it either way, and 0 to 0 up to 1", () => {
    expect(valueLabels(line([4, 4]))).toEqual(["2", "2.5", "3", "3.5", "4", "4.5", "5", "5.5", "6"])
    expect(valueLabels(line([0]))).toEqual(["0", "0.1", "0.2", "0.3", "0.4", "0.5", "0.6", "0.7", "0.8", "0.9", "1"])
  })
})

describe("a band", () => {
  it("puts each place in the middle of an equal step from the axis, and a place's bars across 0.7 of it", () => {
    const picture = XyChart.type.draw({ xAxis: { categories: ["a", "b", "c", "d"] }, series: [{ kind: "bar", values: [1, 2, 3, 4] }] })
    const bars = boxes(picture, "bar")
    const axis = picture.marks.find((mark) => mark.id === "axis:left")?.shape
    const left = axis?.type === "path" && axis.segments[0]?.[0] === "M" ? axis.segments[0][1] : Number.NaN
    const middles = bars.map((box) => box.x + box.width / 2)
    const steps = middles.slice(1).map((middle, index) => middle - (middles[index] ?? 0))
    const step = steps[0] ?? 0
    expect(step).toBeGreaterThan(0)
    near(steps, [step, step, step])
    near([((middles[0] ?? 0) - left) / step], [0.5])
    near(bars.map((box) => box.width / step), [0.7, 0.7, 0.7, 0.7])
  })
})

describe("a stack", () => {
  /** The angle each slice starts at, in degrees clockwise from the top: where its outer arc starts, about the middle it goes to. */
  const starts = (model: Pie.Model): ReadonlyArray<number> =>
    Picture.withRole(Pie.type.draw(model), "slice").flatMap((mark) => {
      if (mark.shape.type !== "path") return []
      const [first] = mark.shape.segments
      const middle = mark.shape.segments.at(-2)
      if (first?.[0] !== "M" || middle?.[0] !== "L") return []
      return [((Math.atan2(first[1] - middle[1], middle[2] - first[2]) * 180) / Math.PI + 360) % 360]
    })

  it("starts each part where the one before it ends, as a pie's slices go round from the top, and gives a part of nothing no room", () => {
    const pie = starts(Pie.make({ slices: [["a", 1], ["b", 1], ["c", 2]] }))
    expect(pie).toHaveLength(3)
    near(pie, [0, 90, 180])
    const gap = starts(Pie.make({ slices: [["none", 0], ["a", 3], ["b", 1]] }))
    expect(gap).toHaveLength(2)
    near(gap, [0, 270])
  })
})
