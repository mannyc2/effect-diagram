/**
 * A quadrant chart's points and names: how Mermaid writes each, what checking and reading aloud say of them, the step a
 * key moves a point by, and where a point stands in the four tiles. Places are compared with the tiles, never with a
 * number of pixels; a dot's radius and outline are the ones the model gives in px.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Testing from "@effect-diagram/testing/testing/text"
import { QuadrantChart } from "@effect-diagram/types/types/quadrant"
import { mermaid } from "@effect-diagram/types/types/quadrant/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(QuadrantChart, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const draw = (model: QuadrantChart, width = 1440) => td.drawing().succeedEffect(model, { width })
const { box, leaded, lines, mark } = TestDiagram.Asserts
const near = (n: number) => expect.closeTo(n, 4)

describe("a statement of Mermaid's quadrantChart", () => {
  const cases: ReadonlyArray<readonly [line: string, model: Omit<QuadrantChart, "points">]> = [
    ["x-axis Low effort --> High effort", { xAxis: { low: "Low effort", high: "High effort" } }],
    ["x-axis Low-effort", { xAxis: { low: "Low-effort" } }],
    ["y-axis \"Low, or none\" ---> \"High\"", { yAxis: { low: "Low, or none", high: "High" } }],
    ["y-axis Low -->", { yAxis: { low: "Low →" } }],
    ["quadrant-1 Big bets", { quadrants: { topRight: "Big bets" } }],
    ["quadrant-2 \"Quick: wins\"", { quadrants: { topLeft: "Quick: wins" } }],
    ["quadrant-3 \"`Fill-ins`\"", { quadrants: { bottomLeft: "Fill-ins" } }],
    ["quadrant-4 Money pits", { quadrants: { bottomRight: "Money pits" } }],
    ["quadrant-4 \"\"", {}],
    ["classDef hot radius: 12", { classes: { hot: { radius: 12 } } }],
    ["classDef hot color: #fA0, stroke-color: 102030, stroke-width: 0px", {
      classes: { hot: { color: "#fA0", strokeColor: "#102030", strokeWidth: 0 } }
    }]
  ]
  for (const [line, model] of cases) {
    it(`reads ${line}`, () => {
      expect(read(`quadrantChart\n${line}`)).toEqual({ model: { ...model, points: [] }, problems: [] })
    })
  }

  const values: ReadonlyArray<readonly [said: string, x: number]> = [
    ["0", 0],
    ["1", 1],
    ["1.0", 1],
    [".25", 0.25],
    ["0.25", 0.25],
    ["00.5", 0.5],
    ["01", 1]
  ]
  for (const [said, x] of values) {
    it(`reads a point's ${said} as ${x}`, () => {
      expect(read(`quadrantChart\nDocs: [${said}, 0.5]`).model?.points).toEqual([{ label: "Docs", x, y: 0.5 }])
    })
  }

  it("keeps the points in their order, each with the class and the style it takes", () => {
    const { model } = read(
      "quadrantChart\nB:::hot: [0.1, 0.9] radius: 0\nA : [0.9, 0.1]\nclassDef hot radius: 7\nclassDef cold radius: 8"
    )
    expect(model).toEqual({
      points: [{ label: "B", class: "hot", x: 0.1, y: 0.9, radius: 0 }, { label: "A", x: 0.9, y: 0.1 }],
      classes: { hot: { radius: 7 }, cold: { radius: 8 } }
    })
  })

  const wrong: ReadonlyArray<readonly [line: string, says: string]> = [
    ["x-axis A --> B --> C", "an axis has two ends: A --> B --> C"],
    ["A: [0.1, 0.2] size: 3", "not a style: size: 3"],
    ["A: [0.1, 0.2] radius: 3, color: red", "not a style: color: red"],
    ["A: [0.1, 0.2] radius: 2.5", "not a style: radius: 2.5"],
    ["A: [0.1, 0.2] color: #ffff", "not a style: color: #ffff"],
    ["A: [0.1, 0.2] stroke-width: 3", "not a style: stroke-width: 3"],
    ["classDef hot radius", "not a style: radius"],
    ["A: [1.01, 0.2]", "does not read: A: [1.01, 0.2]"],
    ["A: [0.2, -0.1]", "does not read: A: [0.2, -0.1]"],
    ["quadrant-5 Rest", "does not read: quadrant-5 Rest"],
    ["classDef hot", "does not read: classDef hot"]
  ]
  for (const [line, says] of wrong) {
    it(`says ${says}, where it stands`, () => {
      const { model, problems } = read(`quadrantChart\n  ${line}\n  B: [0.5, 0.5]`)
      expect(Array.map(problems, (p) => [p.code, p.severity, p.span])).toEqual([
        ["syntax", "error", { line: 2, column: 3, endLine: 2, endColumn: 3 + line.length }]
      ])
      expect(problems[0]?.message).toContain(says)
      expect(model).toBe(undefined)
    })
  }
})

describe("a quadrant chart written as Mermaid", () => {
  it("is its axes, its quadrants, its classes and its points, a line each, its size as config", () => {
    const { problems, text } = write({
      title: "Bets",
      width: 600,
      height: 300,
      xAxis: { low: "Low", high: "High: effort" },
      yAxis: { low: "Little" },
      quadrants: { topRight: "Big bets", topLeft: "Quick wins", bottomLeft: "Fill-ins", bottomRight: "Money pits" },
      points: [
        { label: "Docs", x: 0.2, y: 0.8 },
        {
          label: "A, B",
          x: 1,
          y: 0,
          class: "hot",
          radius: 12,
          color: "#ff0000",
          strokeColor: "#00ff0f",
          strokeWidth: 5
        }
      ],
      classes: { hot: { radius: 9, strokeWidth: 1 } }
    })
    expect([lines(text), problems]).toEqual([[
      "config:",
      "quadrantChart:",
      "chartWidth: 600",
      "chartHeight: 300",
      "quadrantChart",
      "title Bets",
      "x-axis Low --> \"High: effort\"",
      "y-axis Little",
      "quadrant-1 Big bets",
      "quadrant-2 Quick wins",
      "quadrant-3 Fill-ins",
      "quadrant-4 Money pits",
      "classDef hot radius: 9, stroke-width: 1px",
      "Docs: [0.2, 0.8]",
      "\"A, B\":::hot: [1, 0] radius: 12, color: #ff0000, stroke-color: #00ff0f, stroke-width: 5px"
    ], []])
  })

  const names: ReadonlyArray<readonly [name: string, why: string, quoted: boolean]> = [
    ["Fill-ins 2", "letters, digits, spaces and hyphens", false],
    ["Café", "letters of any language", false],
    ["Subtitle", "a keyword inside a word", false],
    ["Title deeds", "a keyword first", true],
    ["The x-axis", "a keyword after a space", true],
    ["quadrant-1 again", "a quadrant's keyword", true],
    ["a_b", "a mark that is no hyphen", true],
    ["a -", "a hyphen last", true]
  ]
  for (const [name, why, quoted] of names) {
    it(`writes a name with ${why} ${quoted ? "in" : "without"} quotes, and it reads back`, () => {
      const model: QuadrantChart = { points: [{ label: name, x: 0.5, y: 0.25 }] }
      const { problems, text } = write(model)
      expect([lines(text)[1], problems]).toEqual([`${quoted ? `"${name}"` : name}: [0.5, 0.25]`, []])
      expect(read(text).model).toEqual(model)
    })
  }

  const refused: ReadonlyArray<readonly [name: string, model: QuadrantChart, says: string]> = [
    [
      "an x-axis with a high end alone",
      { xAxis: { high: "High" }, points: [] },
      "Mermaid reads no x-axis with a high end and no low one"
    ],
    ["a quote in an axis's end", { xAxis: { low: "a \"b\"" }, points: [] }, "Mermaid reads no name \"a \\\"b\\\"\""],
    ["a quote in a quadrant's name", { quadrants: { topLeft: "\"" }, points: [] }, "Mermaid reads no name \"\\\"\""],
    ["a point's name of spaces", { points: [{ label: "  ", x: 0, y: 0 }] }, "Mermaid reads no name \"  \""]
  ]
  for (const [name, model, says] of refused) {
    it(`says Mermaid cannot read ${name}`, () => {
      expect(Array.map(write(model).problems, (p) => [p.code, p.severity, p.message])).toContainEqual([
        "unsupported",
        "error",
        says
      ])
    })
  }
})

describe("what checking a quadrant chart says", () => {
  const point = { label: "Docs", x: 0.5, y: 0.5 }
  const cases: ReadonlyArray<
    readonly [
      name: string,
      model: QuadrantChart,
      said: ReadonlyArray<readonly [code: string, at: string, fix: unknown]>
    ]
  > = [
    ["a point and no name", { points: [point] }, []],
    ["a name and no point", { quadrants: { bottomLeft: "Rest" }, points: [] }, []],
    ["neither", { points: [] }, [["quadrantChart/empty", "/points", undefined]]],
    ["a class that is defined", { points: [{ ...point, class: "a" }], classes: { a: {} } }, []],
    ["a class where none is defined", { points: [{ ...point, class: "a" }] }, [
      ["quadrantChart/class", "/points/Docs/class", undefined]
    ]],
    ["a class like none defined", { points: [{ ...point, class: "a" }], classes: { warm: {} } }, [
      ["quadrantChart/class", "/points/Docs/class", [{ op: "replace", path: "/points/Docs/class", value: "warm" }]]
    ]],
    ["colours of CSS", { points: [{ ...point, color: "red", strokeColor: "rgb(1, 2, 3)" }] }, []],
    ["a dot's outline that is no colour", { points: [{ ...point, strokeColor: "reddish" }] }, [
      ["quadrantChart/color", "/points/Docs/strokeColor", undefined]
    ]],
    ["a class's fill that is no colour", { points: [point], classes: { a: { color: "reddish" } } }, [
      ["quadrantChart/color", "/classes/a/color", undefined]
    ]]
  ]
  for (const [name, model, said] of cases) {
    it(`says ${said.length === 0 ? "nothing" : said[0]?.[0]} of ${name}`, () => {
      expect(Array.map(Diagram.problems(QuadrantChart, model), (p) => [p.code, p.at, p.fix])).toEqual(said)
    })
  }
})

describe("a quadrant chart read aloud", () => {
  it("says its axes' ends, its quadrants, and each point with the tile it is in, a middle one up and right", () => {
    expect(Diagram.describe(QuadrantChart, {
      title: "Bets",
      xAxis: { low: "Low effort" },
      yAxis: { high: "High impact" },
      quadrants: { topRight: "Big bets", bottomLeft: "Fill-ins" },
      points: [
        { label: "A", x: 0.5, y: 0.5 },
        { label: "B", x: 0.49, y: 0.5 },
        { label: "C", x: 0.49, y: 0.49 },
        { label: "D", x: 0.5, y: 0.49 }
      ]
    })).toBe(
      "Bets: a quadrant chart of 4 points, across from Low effort to high, up from low to High impact, quadrants top " +
        "right Big bets and bottom left Fill-ins: A at 0.5, 0.5 (top right); B at 0.49, 0.5 (top left); " +
        "C at 0.49, 0.49 (bottom left); D at 0.5, 0.49 (bottom right)."
    )
  })

  it("says no axes and no quadrants where it has none", () => {
    expect(Diagram.describe(QuadrantChart, { points: [{ label: "A", x: 0, y: 1 }] })).toBe(
      "A quadrant chart of 1 point: A at 0, 1 (top left)."
    )
  })
})

layer(Testing.TestTextMetrics.layer())("a key on a quadrant chart's point", (it) => {
  it.effect("moves it a twentieth across or up, and never past the chart", () =>
    Effect.gen(function*() {
      const model: QuadrantChart = { points: [{ label: "a/b", x: 0.2, y: 0.8 }, { label: "c", x: 1, y: 0 }] }
      const { scene } = yield* draw(model)
      const keys = (id: string) =>
        Array.map(
          DragTarget.moves(QuadrantChart, model, scene, { collection: "points", id }),
          (c) => [c.label, c.patch]
        )
      // A drop sets both of a point's values, so a key's edit says the one it leaves too.
      const set = (id: string, x: number, y: number) => [
        { op: "replace", path: `/points/${id}/x`, value: x },
        { op: "replace", path: `/points/${id}/y`, value: y }
      ]
      const middle = keys("a/b")
      expect(middle).toHaveLength(4)
      expect(middle).toEqual(expect.arrayContaining([
        ["Set a/b to 0.15 across and 0.8 up", set("a~1b", 0.15, 0.8)],
        ["Set a/b to 0.25 across and 0.8 up", set("a~1b", 0.25, 0.8)],
        ["Set a/b to 0.2 across and 0.75 up", set("a~1b", 0.2, 0.75)],
        ["Set a/b to 0.2 across and 0.85 up", set("a~1b", 0.2, 0.85)]
      ]))
      const corner = keys("c")
      expect(corner).toHaveLength(2)
      expect(corner).toEqual(expect.arrayContaining([
        ["Set c to 0.95 across and 0 up", set("c", 0.95, 0)],
        ["Set c to 1 across and 0.05 up", set("c", 1, 0.05)]
      ]))
    }))
})

layer(Testing.TestTextMetrics.layer())("a quadrant chart's drawing", (it) => {
  const points = [
    { label: "a", x: 0, y: 0 },
    { label: "b", x: 0.25, y: 0.9 },
    { label: "c", x: 0.6, y: 0.3 },
    { label: "d", x: 1, y: 1 }
  ]
  const wide: QuadrantChart = {
    width: 600,
    height: 300,
    xAxis: { low: "Left", high: "Right" },
    yAxis: { low: "Down", high: "Up" },
    quadrants: { topRight: "One", topLeft: "Two", bottomLeft: "Three", bottomRight: "Four" },
    points
  }
  /** The plot, from the top left tile's corner to the bottom right one's. */
  const placed = (model: QuadrantChart, width?: number) =>
    Effect.map(draw(model, width), ({ scene }) => {
      const first = box(scene, "quadrant.topLeft")
      const last = box(scene, "quadrant.bottomRight")
      const middle = (id: string) => {
        const b = box(scene, id)
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
      }
      const plot = {
        x: first.x,
        y: first.y,
        width: last.x + last.width - first.x,
        height: last.y + last.height - first.y
      }
      const share = (id: string) => [(middle(id).x - plot.x) / plot.width, (middle(id).y - plot.y) / plot.height]
      return { scene, plot, share }
    })

  it.effect("puts each point as far across and up the plot as its values say, at any width", () =>
    Effect.gen(function*() {
      for (const width of [1440, 390]) {
        const { share } = yield* placed(wide, width)
        expect(Array.map(points, (p) => share(`points/${p.label}`)), `${width}`).toEqual(
          Array.map(points, (p) => [near(p.x), near(1 - p.y)])
        )
      }
    }))

  it.effect("puts the four tiles at the plot's corners, the same size, as far apart across as down", () =>
    Effect.gen(function*() {
      const { scene } = yield* placed(wide)
      const one = box(scene, "quadrant.topRight")
      const two = box(scene, "quadrant.topLeft")
      const three = box(scene, "quadrant.bottomLeft")
      const four = box(scene, "quadrant.bottomRight")
      expect([one.x, one.y, three.x, three.y]).toEqual([four.x, two.y, two.x, four.y])
      expect(Array.map([one, three, four], (b) => [b.width, b.height])).toEqual(
        Array.map([one, three, four], () => [near(two.width), near(two.height)])
      )
      const across = one.x - (two.x + two.width)
      expect(across).toBeCloseTo(three.y - (two.y + two.height), 6)
      expect(across).toBeGreaterThan(0)
    }))

  it.effect("writes each axis's ends at the middle of the half they name", () =>
    Effect.gen(function*() {
      const { plot, scene, share } = yield* placed(wide)
      expect([share("xAxis.low")[0], share("xAxis.high")[0]]).toEqual([near(0.25), near(0.75)])
      const down = (id: string) => {
        const line = leaded(scene, id)
        return (line.y + line.height / 2 - plot.y) / plot.height
      }
      expect([down("yAxis.high"), down("yAxis.low")]).toEqual([near(0.25), near(0.75)])
      expect(box(scene, "xAxis.low").y).toBeGreaterThan(plot.y + plot.height)
      const high = box(scene, "yAxis.high")
      const low = box(scene, "yAxis.low")
      expect(high.x + high.width).toBeLessThan(plot.x)
      expect(high.x + high.width).toBeCloseTo(low.x + low.width, 4)
    }))

  it.effect("keeps the plot's shape where it is drawn narrower", () =>
    Effect.gen(function*() {
      // The chart's margins, which its size counts, are narrower in less than 600 px: both rooms are under that.
      const bare: QuadrantChart = { width: 500, height: 250, points }
      const full = (yield* placed(bare, 560)).plot
      const less = (yield* placed(bare, 390)).plot
      expect(less.width).toBeLessThan(full.width)
      expect(less.width / less.height).toBeCloseTo(full.width / full.height, 4)
    }))

  it.effect("draws a dot with 5 px round its middle, else its class's radius, else its own, and outlines it so too", () =>
    Effect.gen(function*() {
      const at = { x: 0.5, y: 0.5 }
      const { scene } = yield* draw({
        points: [
          { ...at, label: "plain" },
          { ...at, label: "class", class: "big" },
          { ...at, label: "own", class: "big", radius: 7, strokeWidth: 2 },
          { ...at, label: "none", class: "gone" }
        ],
        classes: { big: { radius: 20, color: "#ff0000", strokeColor: "#00ff00", strokeWidth: 4 } }
      })
      const dot = (label: string) => mark(scene, `points/${label}`)
      // An outline lies half outside the dot, so the dots are measured by their own shape.
      const shape = (label: string) => {
        const { paint } = dot(label)
        return [paint?.fill, paint?.stroke, paint?.strokeWidth]
      }
      expect(shape("class")).toEqual(["#ff0000", "#00ff00", 4])
      expect(shape("own")).toEqual(["#ff0000", "#00ff00", 2])
      expect(shape("plain")).toEqual(shape("none"))
      const width = (label: string) => box(scene, `points/${label}`).width
      expect(width("plain")).toBeCloseTo(10, 4)
      expect(width("class") - width("own")).toBeCloseTo(26, 4)
    }))

  it.effect("says a point's name and values to one who hears it", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ points: [{ label: "Docs", x: 0.125, y: 0.8 }] })
      expect(mark(scene, "points/Docs").label).toBe("Docs: 0.13, 0.8")
    }))
})
