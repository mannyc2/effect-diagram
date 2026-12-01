/**
 * The problems a chart's check finds, each kind written once in the kit (src/internal/kit/Checks.ts): a number outside
 * its range, a word that isn't one of its choices, two rows with one key, and a problem only where something holds.
 * Held through the four charts' checks, as an agent reads them: each problem whole, its code, its words, its fix and
 * the change that makes it, and the problems in the order the check reads the model, row by row.
 */
import { describe, expect, it } from "@effect/vitest"
import { Problem } from "effect-diagram"
import { Pie, Quadrant, Radar, XyChart } from "effect-diagram/types"

const pie = (spec: Partial<Pie.Model>): Pie.Model => ({ slices: [{ label: "a", value: 1 }], ...spec })

describe("a number outside its range", () => {
  it("is a problem at its path, with the range's ends in its fix and the change its type gives", () => {
    expect(Pie.type.check(pie({ ring: 0.95 }))).toEqual([{
      code: "pie-ring",
      severity: "error",
      path: "ring",
      what: "The ring's hole is 0.95 of the radius",
      why: "A hole of more than 0.9 leaves no ring to see",
      fix: "Give the hole from 0 up to 0.9",
      change: Problem.set("ring", 0.5)
    }])
    expect(Quadrant.type.check({ points: [{ label: "a", x: 1.5, y: -0.25 }] }).map((problem) => [problem.code, problem.path, problem.fix, problem.change])).toEqual([
      ["quadrant-range", "points[0].x", "Give it a value from 0 to 1", Problem.set(["points", 0, "x"], 1)],
      ["quadrant-range", "points[0].y", "Give it a value from 0 to 1", Problem.set(["points", 0, "y"], 0)]
    ])
  })

  it("holds its ends, and none where the number is left out", () => {
    expect(Pie.type.check(pie({ ring: 0.9, labelAt: 0 }))).toEqual([])
    expect(Pie.type.check(pie({ ring: 0, labelAt: 1 }))).toEqual([])
    expect(Pie.type.check(pie({}))).toEqual([])
    expect(Pie.type.check(pie({ labelAt: 1.25 })).map((problem) => [problem.code, problem.fix, problem.change])).toEqual([
      ["pie-label-at", "Give a distance from 0 up to 1", Problem.set("labelAt", 0.75)]
    ])
  })

  it("holds a number that isn't finite outside every range, unbounded ones too", () => {
    expect(Pie.type.check(pie({ slices: [{ label: "a", value: Number.POSITIVE_INFINITY }, { label: "b", value: -1 }, { label: "c", value: 0 }] }))).toEqual([
      {
        code: "pie-value",
        severity: "error",
        path: "slices[0].value",
        what: "\"a\" has the value Infinity, which a slice can't have",
        why: "A slice's angle is its share of the total, which a negative or missing value has no meaning for",
        fix: "Give it a value of 0 or more"
      },
      {
        code: "pie-value",
        severity: "error",
        path: "slices[1].value",
        what: "\"b\" has the value -1, which a slice can't have",
        why: "A slice's angle is its share of the total, which a negative or missing value has no meaning for",
        fix: "Give it a value of 0 or more"
      }
    ])
    expect(XyChart.type.check({ series: [{ kind: "bar", values: [1, Number.NaN, -1e300] }] }).map((problem) => [problem.code, problem.path, problem.what, problem.fix])).toEqual([
      ["xychart-value", "series[0].values[1]", "A value is NaN", "Give it a number"]
    ])
    expect(Radar.type.check({ axes: [{ id: "a" }, { id: "b" }, { id: "c" }], curves: [{ id: "x", values: [1, Number.NEGATIVE_INFINITY, 2] }] }).map((problem) => [problem.code, problem.path])).toEqual([
      ["radar-value", "curves[0].values[1]"]
    ])
  })
})

describe("a word that isn't one of its choices", () => {
  it("is a problem with the choices listed in its fix, and no change where the type gives none", () => {
    const wrong = { ...pie({}), legend: "middle" } as unknown as Pie.Model
    expect(Pie.type.check(wrong)).toEqual([{
      code: "pie-legend",
      severity: "error",
      path: "legend",
      what: "The legend's place is \"middle\"",
      why: "The chart has no such place",
      fix: "Use one of left, right, top, bottom, center"
    }])
  })

  it("is none for each of the choices, or where the word is left out", () => {
    expect(Pie.LEGENDS.flatMap((legend) => Pie.type.check(pie({ legend })))).toEqual([])
  })
})

describe("two rows with one key", () => {
  it("is a problem at each row after the first, said with the first row's place", () => {
    const slices = [{ label: "a", value: 1 }, { label: "b", value: 2 }, { label: "a", value: 3 }, { label: "a", value: 4 }]
    expect(Pie.type.check(pie({ slices })).map((problem) => [problem.code, problem.path, problem.what, problem.fix])).toEqual([
      ["pie-duplicate", "slices[2].label", "Two slices are named \"a\"", "Rename slice 2, or add its value to slice 0"],
      ["pie-duplicate", "slices[3].label", "Two slices are named \"a\"", "Rename slice 3, or add its value to slice 0"]
    ])
  })

  it("finds each list's repeats apart, an axis's and a curve's", () => {
    const found = Radar.type.check({ axes: [{ id: "x" }, { id: "y" }, { id: "x" }], curves: [{ id: "x", values: [1, 2, 3] }, { id: "x", values: [1, 2, 3] }] })
    expect(found.map((problem) => [problem.code, problem.path, problem.fix])).toEqual([
      ["radar-axis-repeated", "axes[2].id", "Rename one of them"],
      ["radar-curve-repeated", "curves[1].id", "Rename one of them"]
    ])
  })

  it("keeps each row's problems together, in the rows' order", () => {
    const slices = [{ label: "a", value: 1 }, { label: "a", value: -1 }, { label: "b", value: -2 }]
    expect(Pie.type.check(pie({ slices })).map((problem) => problem.path)).toEqual(["slices[1].value", "slices[1].label", "slices[2].value"])
    const found = Radar.type.check({ axes: [{ id: "a" }, { id: "b" }, { id: "c" }], curves: [{ id: "x", values: [1] }, { id: "x", values: [1, 2, Number.NaN] }] })
    expect(found.map((problem) => [problem.code, problem.path])).toEqual([
      ["radar-values", "curves[0].values"],
      ["radar-curve-repeated", "curves[1].id"],
      ["radar-value", "curves[1].values[2]"]
    ])
  })
})

describe("a problem only where something holds", () => {
  it("is found where it holds, a series' labels only where it has them", () => {
    expect(XyChart.type.check({ series: [{ kind: "line", values: [1, 2], labels: ["a"] }, { kind: "line", values: [1, 2] }] })).toEqual([{
      code: "xychart-labels",
      severity: "error",
      path: "series[0].labels",
      what: "The series has 2 values and 1 label",
      why: "A label belongs to the value at its place, so the two lists have to be as long as each other",
      fix: "Give one label for each value, empty for none"
    }])
  })

  it("says a warning as one, and a pie's nothing to draw only where it has slices", () => {
    expect(Pie.type.check(pie({ slices: [{ label: "a", value: 0 }, { label: "b", value: 0 }] }))).toEqual([{
      code: "pie-empty",
      severity: "warning",
      path: "slices",
      what: "Every slice's value is 0",
      why: "Nothing has a share, so no slice is drawn",
      fix: "Give at least one slice a value above 0"
    }])
    expect(Pie.type.check(pie({ slices: [] })).map((problem) => [problem.code, problem.severity])).toEqual([["pie-no-slices", "warning"]])
  })

  it("is none where it doesn't hold, and keeps the change its type gives", () => {
    expect(XyChart.type.check({ xAxis: { min: 0, max: 10 }, yAxis: { min: 0, max: 1 }, series: [{ kind: "bar", values: [1] }] })).toEqual([])
    expect(XyChart.type.check({ xAxis: { min: 0, max: Number.NaN }, series: [{ kind: "bar", values: [1] }] }).map((problem) => [problem.code, problem.path, problem.fix])).toEqual([
      ["xychart-x-range", "xAxis", "Give a start and an end"]
    ])
    expect(Radar.type.check({ axes: [{ id: "a" }, { id: "b" }, { id: "c" }], curves: [], ticks: 2.5 }).map((problem) => [problem.code, problem.change])).toEqual([["radar-ticks", Problem.set("ticks", 5)]])
  })
})
