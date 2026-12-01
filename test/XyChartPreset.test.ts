// The xy chart as a preset of the chart grammar (REWRITE.md at f57f40e5a, step 4, item 15): drawn through stages, so a figure's
// look reaches its layout and its pieces, each mark that draws a value naming its place across as its row, and a
// horizontal chart the vertical one on a flipped coordinate. One fact for each, read off the figure's drawing.
import { describe, expect, it } from "@effect/vitest"
import { Result } from "effect"
import { Figure, Mark, Part, Picture } from "effect-diagram"
import { XyChart } from "effect-diagram/types"
import { examples } from "./reading.ts"

const SALES = XyChart.make({
  title: "Sales",
  xAxis: { title: "Month", categories: ["Jan", "Feb", "Mar"] },
  yAxis: { title: "Units" },
  showValues: true,
  series: [
    { kind: "bar", title: "Shop", values: [40, 75, 60] },
    { kind: "line", title: "Online", values: [20, 50, 90], labels: ["low", "", "peak"] }
  ]
})

const DATA = new Set(["bar", "point", "data-label", "point-label"])

/** What a mark's words say, its lines joined by a space. */
const said = (mark: Mark.Mark): string => mark.words?.lines.map((line) => line.runs.map((run) => run.text).join("")).join(" ") ?? ""

describe("the xy chart, as a preset", () => {
  it("draws through stages, its figure with no look as the type draws the model", () => {
    const staged = Figure.stages(Figure.make(XyChart), SALES)
    if (Result.isFailure(staged)) throw new Error("The chart doesn't draw")
    expect(staged.success.layout).toBeDefined()
    expect(staged.success.paint).toEqual(XyChart.type.draw(SALES))
  })

  it("names the place across that each bar, dot and value's words draw as its row, and no guide's", () => {
    const picture = XyChart.type.draw(SALES)
    const data = picture.marks.filter((mark) => DATA.has(mark.role))
    expect(data.map((mark) => mark.row)).toEqual(["Jan", "Feb", "Mar", "Jan", "Feb", "Mar", "Jan", "Feb", "Mar", "Jan", "Mar"])
    expect(picture.marks.filter((mark) => !DATA.has(mark.role)).every((mark) => mark.row === undefined)).toBe(true)
  })

  it("draws a horizontal chart's bars from one base across, by their values, down the page in order", () => {
    const picture = XyChart.type.draw({ ...SALES, orientation: "horizontal" })
    const bars = Picture.withRole(picture, "bar").map((mark) => Mark.bounds(mark))
    expect(new Set(bars.map((box) => box.x)).size).toBe(1)
    expect(bars[1]!.width / bars[0]!.width).toBeCloseTo(75 / 40, 1)
    expect(bars.every((box, at) => at === 0 || box.y > bars[at - 1]!.y)).toBe(true)
  })

  it("leaves out a series a figure's rule hides, from its marks and the legend", () => {
    const hidden = Figure.draw(Figure.make(XyChart, { rules: [{ select: { series: "series.1" }, set: { hidden: true } }] }), SALES)
    expect(Picture.withRole(hidden, "point")).toEqual([])
    expect(Picture.find(hidden, "line:Online")).toBe(undefined)
    expect(Picture.withRole(hidden, "legend").map(said)).toEqual(["Shop"])
    expect(Picture.withRole(hidden, "bar")).toHaveLength(3)
  })

  it("writes the look's title in place of the model's, and draws no legend where the look hides it", () => {
    const looked = Figure.draw(Figure.make(XyChart, { guides: { title: { words: "Units sold" }, legend: { shown: false } } }), SALES)
    expect(Picture.withRole(looked, "title").map(said)).toEqual(["Units sold"])
    expect(Picture.withRole(looked, "legend")).toEqual([])
    expect(Picture.withRole(looked, "legend-swatch")).toEqual([])
  })

  it("writes each legend row's words from the look's template", () => {
    const looked = Figure.draw(Figure.make(XyChart, { guides: { legend: { words: "{title} sales" } } }), SALES)
    expect(Picture.withRole(looked, "legend").map(said)).toEqual(["Shop sales", "Online sales"])
  })

  it("leaves out the legend's rows that would pass the picture's foot", () => {
    const many = XyChart.type.draw({ height: 100, series: Array.from({ length: 10 }, (_, at) => ({ kind: "line" as const, title: `Line ${at + 1}`, values: [at, at + 1] })) })
    const rows = Picture.withRole(many, "legend").map((mark) => Mark.bounds(mark))
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(10)
    expect(rows.every((box) => box.y + box.height <= many.height)).toBe(true)
  })

  it("puts the legend past the words beside a flipped chart's points", () => {
    const flipped = XyChart.type.draw({ orientation: "horizontal", series: [{ kind: "bar", title: "Shop", values: [40, 75, 60] }, { kind: "line", values: [20, 50, 100], labels: ["", "", "the peak"] }] })
    const words = Picture.withRole(flipped, "point-label").map((mark) => Mark.bounds(mark))
    const legend = Picture.withRole(flipped, "legend-swatch").map((mark) => Mark.bounds(mark))
    expect(legend[0]!.x).toBeGreaterThan(Math.max(...words.map((box) => box.x + box.width)))
  })

  it("draws only the values the named places hold", () => {
    const short = XyChart.type.draw({ xAxis: { categories: ["Jan", "Feb"] }, series: [{ kind: "bar", values: [1, 2, 3] }] })
    expect(Picture.withRole(short, "bar").map((mark) => mark.row)).toEqual(["Jan", "Feb"])
  })

  it("numbers the places across from 1 to as many as the first series' values where none are named", () => {
    const counted = XyChart.type.draw({ series: [{ kind: "line", values: [3, 5, 4] }] })
    const across = Picture.withRole(counted, "axis-label").filter((mark) => mark.id.startsWith("label:bottom")).map(said)
    expect([across[0], across.at(-1)]).toEqual(["1", "3"])
  })

  it("draws no base for its bars where its scale has no size", () => {
    const flat = XyChart.type.draw({ series: [{ kind: "line", values: [-5e-323] }, { kind: "bar", values: [] }], xAxis: { min: -8e-223, max: 6e-323 } })
    expect(Picture.find(flat, "axis:base")).toBe(undefined)
  })

  it("lays out the instances its Schema gives, so a look's rules pick what they name, on every example", () => {
    for (const { at, module, model } of examples("xychart")) {
      const staged = Figure.stages(Figure.make(module), model)
      expect(Result.isSuccess(staged) && staged.success.parts, String(at)).toEqual(Part.instances(module.Model, model))
    }
  })
})
