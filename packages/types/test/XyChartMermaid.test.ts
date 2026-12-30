/** An XY chart as Mermaid writes it: each statement, each mistake at its place, the config, and the text a model gives. */
import { XyChart } from "@effect-diagram/types/types/xychart"
import { mermaid } from "@effect-diagram/types/types/xychart/mermaid"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(XyChart, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const { lines } = TestDiagram.Asserts

const none = { series: [], rows: [] }
const bare = (...labels: ReadonlyArray<string>) => Array.map(labels, (label) => ({ label, values: [] }))
/** Rows named 1, 2 and so on, a value of each series on each. */
const numbered = (...values: ReadonlyArray<ReadonlyArray<number | null>>) =>
  Array.map(values, (v, i) => ({ label: `${i + 1}`, values: v }))

describe("a line of a Mermaid xychart", () => {
  const cases: ReadonlyArray<readonly [line: string, model: XyChart]> = [
    ["title Sales of a year", { ...none, title: "Sales of a year" }],
    ["title \"Sales \\\"net\\\"\"", { ...none, title: "Sales \"net\"" }],
    ["accTitle: Sales", { ...none, title: "Sales" }],
    ["accDescr: By month", { ...none, description: "By month" }],
    ["x-axis [jan, \"feb, 2\", mar 3]", { series: [], rows: bare("jan", "feb, 2", "mar 3") }],
    ["x-axis Month\n  bar [1]", { x: { title: "Month" }, series: [{ kind: "bar" }], rows: numbered([1]) }],
    ["x-axis \"Month 1\" [jan]", { x: { title: "Month 1" }, series: [], rows: bare("jan") }],
    ["x-axis Weight 0 --> 9", { ...none, x: { title: "Weight", min: 0, max: 9 } }],
    ["x-axis -5 --> +5.5", { ...none, x: { min: -5, max: 5.5 } }],
    ["x-axis -.5-->1", { ...none, x: { min: -0.5, max: 1 } }],
    ["y-axis Revenue", { ...none, y: { title: "Revenue" } }],
    ["y-axis \"Revenue\" 10 --> 200", { ...none, y: { title: "Revenue", min: 10, max: 200 } }],
    ["y-axis 3 --> 7", { ...none, y: { min: 3, max: 7 } }],
    ["bar [1, -2, +3, .5]", { series: [{ kind: "bar" }], rows: numbered([1], [-2], [3], [0.5]) }],
    ["bar revenue [1]", { series: [{ kind: "bar", title: "revenue" }], rows: numbered([1]) }],
    ["line \"the target\" [4.5]", { series: [{ kind: "line", title: "the target" }], rows: numbered([4.5]) }],
    ["line [5 \"peak, \\\"q\\\"\", 6]", {
      series: [{ kind: "line" }],
      rows: [{ label: "1", values: [5], notes: ["peak, \"q\""] }, { label: "2", values: [6], notes: [""] }]
    }],
    ["bar [1]\n  line [2, 3]", {
      series: [{ kind: "bar" }, { kind: "line" }],
      rows: numbered([1, 2], [null, 3])
    }],
    // Four steps from 0 to 9, and from 0 to 1 to six decimals.
    ["x-axis 0 --> 9\n  bar [5, 6, 7, 8]", {
      x: { min: 0, max: 9 },
      series: [{ kind: "bar" }],
      rows: [{ label: "0", values: [5] }, { label: "3", values: [6] }, { label: "6", values: [7] }, {
        label: "9",
        values: [8]
      }]
    }],
    ["bar [5, 6, 7, 8]\n  x-axis 0 --> 1", {
      x: { min: 0, max: 1 },
      series: [{ kind: "bar" }],
      rows: [
        { label: "0", values: [5] },
        { label: "0.333333", values: [6] },
        { label: "0.666667", values: [7] },
        { label: "1", values: [8] }
      ]
    }],
    ["x-axis 4 --> 9\n  line [7]", {
      x: { min: 4, max: 9 },
      series: [{ kind: "line" }],
      rows: [{ label: "4", values: [7] }]
    }],
    ["x-axis [a, b]\n  x-axis 0 --> 1\n  bar [5, 6]", {
      x: { min: 0, max: 1 },
      series: [{ kind: "bar" }],
      rows: [{ label: "0", values: [5] }, { label: "1", values: [6] }]
    }],
    ["x-axis 0 --> 1\n  x-axis [a, b]\n  bar [5, 6]", {
      series: [{ kind: "bar" }],
      rows: [{ label: "a", values: [5] }, { label: "b", values: [6] }]
    }],
    ["x-axis [a, b]\n  x-axis Letters\n  bar [5, 6]", {
      x: { title: "Letters" },
      series: [{ kind: "bar" }],
      rows: [{ label: "a", values: [5] }, { label: "b", values: [6] }]
    }]
  ]
  for (const [line, model] of cases) {
    it(`reads ${line}`, () => {
      expect(read(`xychart\n  ${line}`)).toEqual({ model, problems: [] })
    })
  }

  it("runs down or across as its first line says, and by the config where that line says nothing", () => {
    const way = (text: string) => read(text).model?.orientation
    const config = (header: string) => way(`---\nconfig:\n  xyChart:\n    chartOrientation: horizontal\n---\n${header}`)
    expect([way("xychart"), way("xychart-beta vertical"), way("xychart horizontal")]).toEqual([
      undefined,
      "vertical",
      "horizontal"
    ])
    expect([config("xychart"), config("xychart vertical")]).toEqual(["horizontal", "vertical"])
  })

  it("reads its size, its values and its legend from the config", () => {
    const { model, problems } = read(
      "---\nconfig:\n  xyChart:\n    width: 700\n    height: 300\n    showDataLabel: true\n    showLegend: false\n"
        + "    showDataLabelOutsideBar: true\n---\nxychart"
    )
    expect([model, problems]).toEqual([{ ...none, width: 700, height: 300, showValues: true, legend: false }, []])
  })
})

describe("a wrong line of a Mermaid xychart", () => {
  const cases: ReadonlyArray<readonly [line: string, says: string]> = [
    ["y-axis [a, b]", "y-axis takes a title, then min --> max, and no categories"],
    ["bar [1, many, 3]", "not a value: many"],
    ["line [1, 2 peak]", "not a value: 2 peak"],
    ["bar 1, 2", "does not read: bar 1, 2; expected a title, an axis"],
    ["x-axis 3 -->", "does not read: x-axis 3 -->"],
    ["pie [1]", "does not read: pie [1]"]
  ]
  for (const [line, says] of cases) {
    it(`says a syntax error of ${line} at its place`, () => {
      const { model, problems } = read(`xychart\n  bar [1]\n    ${line}\n  bar [2]`)
      expect(Array.map(problems, (p) => [p.code, p.severity, p.span])).toEqual([
        ["syntax", "error", { line: 3, column: 5, endLine: 3, endColumn: 5 + line.length }]
      ])
      expect(problems[0]?.message).toContain(says)
      expect(model).toBe(undefined)
    })
  }

  it("says at a series' line the values past the categories, which it leaves out, and a bar's words", () => {
    const { model, problems } = read("xychart\n  x-axis [a, b]\n  line \"target\" [1, 2, 3, 4]\n  bar [5 \"x\", 6]")
    expect(model?.rows).toEqual([{ label: "a", values: [1, 5] }, { label: "b", values: [2, 6] }])
    expect(Array.map(problems, (p) => [p.code, p.at, p.span?.line, p.message])).toEqual([
      ["lossy", "/series/0", 3, "line target has 4 values for 2 categories: 3, 4 not kept"],
      ["lossy", "/series/1", 4, "bar 2: point labels are kept for lines only"]
    ])
  })
})

describe("an XY chart written as Mermaid", () => {
  const full: XyChart = {
    orientation: "horizontal",
    title: "Sales",
    x: { title: "Month" },
    y: { title: "Revenue", min: 0, max: 10 },
    series: [{ kind: "bar", title: "rev" }, { kind: "line" }],
    rows: [
      { label: "jan", values: [1, 4], notes: ["", "peak"] },
      { label: "feb 2", values: [2.5, 5], notes: ["", ""] }
    ]
  }
  const one = [{ kind: "bar" as const }]
  const cases: ReadonlyArray<
    readonly [name: string, model: XyChart, lines: ReadonlyArray<string>, lost: ReadonlyArray<string>]
  > = [
    ["each field on its line", full, [
      "xychart horizontal",
      "title \"Sales\"",
      "x-axis \"Month\" [jan, \"feb 2\"]",
      "y-axis \"Revenue\" 0 --> 10",
      "bar \"rev\" [1, 2.5]",
      "line [4 \"peak\", 5]"
    ], []],
    ["rows named 1, 2 with no axis", { series: one, rows: numbered([5], [6]) }, ["xychart", "bar [5, 6]"], []],
    [
      "rows named 2, 1 with one",
      {
        series: one,
        rows: [{ label: "2", values: [5] }, { label: "1", values: [6] }]
      },
      ["xychart", "x-axis [2, 1]", "bar [5, 6]"],
      []
    ],
    [
      "a word of the grammar as a row's name in quotes",
      {
        series: one,
        rows: [{ label: "title", values: [1] }, { label: "Bar", values: [2] }, { label: "bars", values: [3] }]
      },
      ["xychart", "x-axis [\"title\", \"Bar\", bars]", "bar [1, 2, 3]"],
      []
    ],
    [
      "a numeric axis as its range",
      {
        x: { min: 0, max: 10 },
        series: one,
        rows: [{ label: "0", values: [1] }, { label: "10", values: [2] }]
      },
      ["xychart", "x-axis 0 --> 10", "bar [1, 2]"],
      []
    ],
    ["no line for an axis of one end", { y: { min: 3 }, series: one, rows: numbered([5]) }, ["xychart", "bar [5]"], [
      "/y"
    ]],
    ["the values before a gap", { series: one, rows: numbered([1], [null], [3]) }, ["xychart", "bar [1]"], [
      "/rows/2",
      "/rows/3"
    ]],
    ["a title of no words in front matter", { title: "", series: one, rows: numbered([1]) }, [
      "title: \"\"",
      "xychart",
      "bar [1]"
    ], []]
  ]
  for (const [name, model, expected, lost] of cases) {
    it(`writes ${name}`, () => {
      const { problems, text } = write(model)
      expect(lines(text)).toEqual(expected)
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual(Array.map(lost, (at) => ["lossy", at]))
    })
  }

  it("writes what no line says as config, which reads back the same", () => {
    const model: XyChart = {
      width: 700,
      height: 300,
      showValues: true,
      legend: false,
      series: one,
      rows: numbered([1])
    }
    const { problems, text } = write(model)
    expect(lines(text)).toEqual([
      "config:",
      "xyChart:",
      "width: 700",
      "height: 300",
      "showDataLabel: true",
      "showLegend: false",
      "xychart",
      "bar [1]"
    ])
    expect([read(text).model, problems]).toEqual([model, []])
  })

  const refused: ReadonlyArray<readonly [at: string, model: XyChart, says: string]> = [
    ["a title", { ...full, title: "a \"b\"" }, "title \"a \\\"b\\\"\" in title"],
    ["an x axis's title", { ...full, x: { title: "50%%" } }, "title \"50%%\" in x"],
    ["a y axis's title", { ...full, y: { title: "\"" } }, "title \"\\\"\" in y"],
    [
      "a series' title",
      { ...full, series: [{ kind: "bar", title: "%%" }, { kind: "line" }] },
      "title \"%%\" in series"
    ],
    ["a row's name", { series: one, rows: [{ label: "%%", values: [1] }] }, "label \"%%\" in rows"],
    ["a point's words", {
      series: [{ kind: "line" }],
      rows: [{ label: "1", values: [1], notes: ["%%"] }]
    }, "notes \"%%\" in rows"]
  ]
  for (const [at, model, says] of refused) {
    it(`says that Mermaid reads no quote and no comment's mark in ${at}`, () => {
      const errors = Array.filter(write(model).problems, (p) => p.severity === "error")
      expect(Array.map(errors, (p) => [p.code, p.message])).toEqual([["unsupported", `Mermaid reads no ${says}`]])
    })
  }
})
