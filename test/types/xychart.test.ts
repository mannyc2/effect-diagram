import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Picture } from "effect-diagram"
import { Mermaid } from "effect-diagram/mermaid"
import { XyChart } from "effect-diagram/types"
import { encoded } from "../harness.ts"

const read = (text: string) => {
  const result = Mermaid.XyChart.decode(text)
  if (Result.isFailure(result)) throw new Error(result.failure.message)
  return result.success
}

const sample = 'xychart\n  title "Sales"\n  x-axis "Month" [jan, feb, mar]\n  y-axis "Revenue" 0 --> 100\n  bar "Plan" [50, 60, 70]\n  line "Actual" [40, 65 "peak", 90]\n'

describe("xychart", () => {
  const model = read(sample)

  it("reads a chart", () => {
    expect(model.title).toBe("Sales")
    expect(model.xAxis).toEqual({ title: "Month", categories: ["jan", "feb", "mar"] })
    expect(model.yAxis).toEqual({ title: "Revenue", min: 0, max: 100 })
    expect(model.series).toEqual([
      { kind: "bar", title: "Plan", values: [50, 60, 70] },
      { kind: "line", title: "Actual", values: [40, 65, 90], labels: ["", "peak", ""] }
    ])
  })

  it("leaves a scale the data makes out of the model", () => {
    const plain = read("xychart\n bar [1, 2, 3]\n")
    expect(plain.xAxis).toBeUndefined()
    expect(plain.yAxis).toBeUndefined()
    expect(read("xychart horizontal\n x-axis 0 --> 10\n line [1, 2]\n")).toMatchObject({ orientation: "horizontal", xAxis: { min: 0, max: 10 } })
  })

  it("round-trips through Mermaid", () => {
    for (const text of [sample, "xychart\n bar [1, 2, 3]\n", "---\nconfig:\n  xyChart:\n    width: 400\n    showDataLabel: true\n---\nxychart horizontal\n  x-axis \"x\" 1 --> 3\n  y-axis \"y\"\n  line [3, 1, 2]\n"]) {
      const parsed = read(text)
      expect(read(encoded(Mermaid.XyChart, parsed))).toEqual(parsed)
    }
  })

  it("draws a bar for each value, a line and a dot for each point, the axes and a legend", () => {
    const picture = XyChart.type.draw(model)
    expect(Picture.withRole(picture, "bar")).toHaveLength(3)
    expect(Picture.withRole(picture, "line")).toHaveLength(1)
    expect(Picture.withRole(picture, "point")).toHaveLength(3)
    expect(Picture.withRole(picture, "legend").map((mark) => mark.of)).toEqual([["series", 0, "title"], ["series", 1, "title"]])
    expect(Picture.withRole(picture, "axis-label").length).toBeGreaterThan(3)
    expect(Picture.withRole(picture, "point-label")).toHaveLength(1)
    expect(Picture.problems(picture)).toEqual([])
  })

  it("draws a taller bar for a larger value, in the series' own tone", () => {
    const picture = XyChart.type.draw(model)
    const bars = Picture.withRole(picture, "bar")
    const heights = bars.map((mark) => (mark.shape.type === "box" ? mark.shape.height : 0))
    expect(heights[0]).toBeLessThan(heights[1] ?? 0)
    expect(heights[1]).toBeLessThan(heights[2] ?? 0)
    expect(bars[0]?.fill).toBe("series-1")
    expect(Picture.find(picture, "line:Actual")?.stroke).toBe("series-2")
  })

  it("names a series' marks by its title, or by its kind where it has none, which a reorder keeps, and two of one name apart", () => {
    const ids = (text: string): ReadonlyArray<string> => XyChart.type.draw(read(text)).marks.filter((mark) => mark.of[0] === "series").map((mark) => mark.id).sort()
    const titled = ids(sample)
    expect(titled).toEqual(expect.arrayContaining(["bar:Plan:0", "line:Actual", "point:Actual:2", "point:Actual:1:label", "legend:Plan", "legend:Actual:swatch"]))
    expect(ids(sample.replace('  bar "Plan" [50, 60, 70]\n  line "Actual" [40, 65 "peak", 90]', '  line "Actual" [40, 65 "peak", 90]\n  bar "Plan" [50, 60, 70]'))).toEqual(titled)
    // With each value written by its bar.
    expect(ids("---\nconfig:\n  xyChart:\n    showDataLabel: true\n---\nxychart\n bar [1, 2]\n line [2, 1]\n bar [3, 4]\n")).toEqual(
      ["bar:bar#2:0", "bar:bar#2:1", "bar:bar:0", "bar:bar:1", "line:line", "point:line:0", "point:line:1", "value:bar#2:0", "value:bar#2:1", "value:bar:0", "value:bar:1"]
    )
  })

  it("lays a horizontal chart's bars out down the page", () => {
    const picture = XyChart.type.draw({ ...model, orientation: "horizontal" })
    const bars = Picture.withRole(picture, "bar").map((mark) => (mark.shape.type === "box" ? mark.shape : undefined))
    expect(bars[0] && bars[1] && bars[0].y < bars[1].y).toBe(true)
    expect(Picture.problems(picture)).toEqual([])
  })

  it("names the model's axis each axis mark draws, whichever way the chart is turned", () => {
    // The model's x axis holds the categories and its y axis the values. A vertical chart puts the categories
    // along the bottom, and a horizontal one down the left.
    const sides = (picture: ReturnType<typeof XyChart.type.draw>, side: "left" | "bottom") =>
      ["axis", "tick", "label", "title"].map((part) => picture.marks.find((mark) => mark.id === `${part}:${side}` || mark.id.startsWith(`${part}:${side}:`))?.of[0])
    const upright = XyChart.type.draw(model)
    expect(sides(upright, "bottom")).toEqual(["xAxis", "xAxis", "xAxis", "xAxis"])
    expect(sides(upright, "left")).toEqual(["yAxis", "yAxis", "yAxis", "yAxis"])
    const turned = XyChart.type.draw({ ...model, orientation: "horizontal" })
    expect(sides(turned, "left")).toEqual(["xAxis", "xAxis", "xAxis", "xAxis"])
    expect(sides(turned, "bottom")).toEqual(["yAxis", "yAxis", "yAxis", "yAxis"])
  })

  // Mermaid's lexer ends a string at the next quote and takes nothing in it as an escape, so a backslash is itself.
  it("writes a backslash in each string as itself and reads the same chart back", () => {
    const chart = read('xychart\n  title "C:\\sales"\n  x-axis "a\\b" ["q\\1", "q2\\"]\n  y-axis "c\\d" 0 --> 10\n  bar "e\\\\f" [3, 4]\n  line "up\\" [1 "g\\h", 2]\n')
    expect(chart).toMatchObject({
      title: "C:\\sales",
      xAxis: { title: "a\\b", categories: ["q\\1", "q2\\"] },
      yAxis: { title: "c\\d" },
      series: [{ title: "e\\\\f" }, { title: "up\\", labels: ["g\\h", ""] }]
    })
    const written = encoded(Mermaid.XyChart, chart)
    expect(read(written)).toEqual(chart)
  })

  it("chooses round numbers for a scale it makes", () => {
    const picture = XyChart.type.draw(read("xychart\n bar [3, 17, 42]\n"))
    const labels = Picture.withRole(picture, "axis-label").flatMap((mark) => mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")) ?? [])
    expect(labels).toContain("0")
    expect(labels).toContain("45")
  })

  it("is the same drawing for the same model, and narrows for the room it's given", () => {
    expect(XyChart.type.draw(model)).toEqual(XyChart.type.draw(model))
    expect(XyChart.type.draw(model, { room: 400 }).width).toBe(400)
  })

  it("says every value in a table", () => {
    const words = XyChart.type.describe(model)
    expect(words).toContain("| jan | 50 | 40 |")
    expect(words).toContain("peak: 65")
  })

  describe("check", () => {
    it("finds a series with no values, a label list of the wrong length, and an empty category row", () => {
      const found = XyChart.type.check({ xAxis: { categories: [] }, series: [{ kind: "bar", values: [] }, { kind: "line", values: [1, 2], labels: ["a"] }] })
      expect(found.map((problem) => problem.code).sort()).toEqual(["xychart-empty-series", "xychart-labels", "xychart-no-categories"])
    })
  })
})
