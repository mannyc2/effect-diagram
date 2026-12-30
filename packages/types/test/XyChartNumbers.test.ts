/**
 * An XY chart's values: the range their axis takes, what checking and drawing say of them, the step a key moves one by,
 * and how long and where a bar is for its value. Bars are compared with each other, never with a number of pixels.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Data from "@effect-diagram/doc/Data"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { resolve, XyChart } from "@effect-diagram/types/types/xychart"
import { mermaid } from "@effect-diagram/types/types/xychart/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { isPath, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(XyChart, mermaid)
const draw = (model: XyChart, width = 768) => td.drawing().succeedEffect(model, { width })
const { box, mark } = TestDiagram.Asserts

/** A chart of one series, its rows named a, b, c and so on. */
const one = (kind: "bar" | "line", values: ReadonlyArray<number | null>, y?: XyChart["y"]): XyChart => ({
  ...(y === undefined ? {} : { y }),
  series: [{ kind }],
  rows: Array.map(values, (v, i) => ({ label: globalThis.String.fromCharCode(97 + i), values: [v] }))
})

describe("the range an XY chart's value axis takes, on round numbers", () => {
  const cases: ReadonlyArray<readonly [name: string, model: XyChart, range: readonly [number, number]]> = [
    ["0 to the greatest bar", one("bar", [30, 80]), [0, 80]],
    ["the least bar to 0 where all are below it", one("bar", [-30, -80]), [-80, 0]],
    ["the least to the greatest bar about 0", one("bar", [-30, 80]), [-30, 80]],
    ["the least to the greatest point of a line", one("line", [80, 30, 50]), [30, 80]],
    ["0 to a line's one value", one("line", [50, 50]), [0, 50]],
    ["a line's one value below 0 to 0", one("line", [-50]), [-50, 0]],
    ["0 to 1 where every value is 0", one("line", [0, 0]), [0, 1]],
    ["the author's range, which holds every value", one("bar", [30, 80], { min: 20, max: 200 }), [20, 200]],
    ["the author's range written high first", one("line", [30, 80], { min: 200, max: 20 }), [20, 200]],
    ["the author's low end to the greatest", one("line", [30, 80], { min: 10 }), [10, 80]],
    ["the least to the author's high end", one("line", [30, 80], { max: 130 }), [30, 130]],
    ["the author's range widened for a value over it", one("line", [30, 80], { min: 20, max: 50 }), [20, 80]],
    ["the author's range widened for a value under it", one("line", [30, 80], { min: 50, max: 100 }), [30, 100]],
    ["the author's range with no row", { ...one("line", [], { min: 20, max: 70 }) }, [20, 70]],
    ["at most 10 to the 300th", one("bar", [1e305, 5]), [0, 1e300]],
    ["at least minus 10 to the 300th", one("bar", [-1e305, -5]), [-1e300, 0]]
  ]
  for (const [name, model, [min, max]] of cases) {
    it(`is ${name}`, () => {
      const [only] = resolve([model])
      expect([only?.y?.min, only?.y?.max]).toEqual([min, max])
    })
  }

  it("is the union of its siblings', kept beside each axis's title, or each its own", () => {
    const charts = [one("line", [30, 80], { title: "kg" }), one("line", [-20, 50])]
    expect(Array.map(resolve(charts), (c) => c.y)).toEqual([{ title: "kg", min: -20, max: 80 }, { min: -20, max: 80 }])
    expect(resolve(charts, { scale: { y: "independent" } })).toEqual(charts)
  })

  it("shares the numeric axes across apart from the value axes", () => {
    const at = (min: number, max: number): XyChart => ({ ...one("line", [30, 80]), x: { title: "t", min, max } })
    const charts = [at(5, 9), at(2, 7), one("line", [30, 90])]
    expect(Array.map(resolve(charts, { scale: { y: "independent" } }), (c) => [c.x, c.y])).toEqual([
      [{ title: "t", min: 2, max: 9 }, undefined],
      [{ title: "t", min: 2, max: 9 }, undefined],
      [undefined, undefined]
    ])
    expect(Array.map(resolve(charts, { scale: { x: "independent" } }), (c) => [c.x?.min, c.y?.max])).toEqual([
      [5, 90],
      [2, 90],
      [undefined, 90]
    ])
  })
})

describe("what checking an XY chart says", () => {
  const bar = [{ kind: "bar" as const }]
  const line = { kind: "line" as const }
  type Said = readonly [code: string, at: string, value: unknown]
  const cases: ReadonlyArray<readonly [name: string, model: XyChart, said: ReadonlyArray<Said>]> = [
    ["a sound chart", { series: bar, rows: [{ label: "a", values: [1], notes: [""] }] }, []],
    ["no series and no rows", { series: [], rows: [] }, [
      ["xychart/no-series", "/series", undefined],
      ["xychart/no-rows", "/rows", undefined]
    ]],
    ["more values than series", { series: bar, rows: [{ label: "a/b", values: [1, null, 3] }] }, [
      ["xychart/values", "/rows/a~1b/values", [1]]
    ]],
    ["fewer values than series", { series: [...bar, line, line], rows: [{ label: "a", values: [1] }] }, [
      ["xychart/values", "/rows/a/values", [1, null, null]]
    ]],
    ["more notes than series", { series: bar, rows: [{ label: "a", values: [1], notes: ["x", "y"] }] }, [
      ["xychart/notes", "/rows/a/notes", ["x"]]
    ]],
    ["fewer notes than series", { series: [line, line], rows: [{ label: "a", values: [1, 2], notes: ["x"] }] }, [
      ["xychart/notes", "/rows/a/notes", ["x", ""]]
    ]],
    ["an axis across with a start alone", { ...one("line", [1]), x: { min: 3 } }, [["xychart/axis", "/x", undefined]]],
    ["an axis across with an end alone", { ...one("line", [1]), x: { max: 3 } }, [["xychart/axis", "/x", undefined]]],
    ["an axis from high to low", one("line", [1], { title: "kg", min: 9, max: 0 }), [
      ["xychart/axis", "/y", { title: "kg", min: 0, max: 9 }]
    ]],
    ["an axis of one value", { ...one("line", [1]), x: { min: 4, max: 4 } }, [["xychart/axis", "/x", {
      min: 4,
      max: 4
    }]]],
    ["an axis with a title alone", { ...one("line", [1]), x: { title: "t" } }, []],
    ["an axis from low to high", { ...one("line", [1]), x: { min: 4, max: 5 } }, []]
  ]
  for (const [name, model, said] of cases) {
    it(`says ${said.length === 0 ? "nothing" : said[0]?.[0]} of ${name}`, () => {
      expect(
        Array.map(Diagram.problems(XyChart, model), (p) => {
          const [fix] = p.fix ?? []
          return [
            p.code,
            p.severity,
            p.at,
            fix !== undefined && "value" in fix ? [fix.op, fix.path, fix.value] : undefined
          ]
        })
      ).toEqual(Array.map(said, ([code, at, value]) => [
        code,
        "warning",
        at,
        value === undefined ? undefined : ["replace", at, value]
      ]))
    })
  }

  it("names the values it leaves out, and what an axis of one end is drawn as", () => {
    const says = (model: XyChart) => Diagram.problems(XyChart, model)[0]?.message
    expect(says({ series: bar, rows: [{ label: "a", values: [1, 2, 3] }] })).toBe(
      "a has 3 values for 1 series: 2, 3 are not drawn"
    )
    expect(says({ series: bar, rows: [{ label: "a", values: [] }] })).toBe(
      "a has 0 values for 1 series: the rest are drawn as gaps"
    )
    expect(says({ ...one("line", [1]), x: { min: 3 } })).toContain("it is drawn as categories")
    expect(says(one("line", [1], { min: 3 }))).toContain("the data sets the range")
  })

  it("says its title, its series by kind, how many categories and the first of them", () => {
    const rows = Array.map(["a", "b", "c", "d", "e"], (label) => ({ label, values: [1, 2, 3] }))
    const model: XyChart = { title: "Sales", y: { title: "kg" }, series: [...bar, ...bar, line], rows }
    expect(Diagram.describe(XyChart, model)).toBe(
      "Sales: a chart of 2 bar series and 1 line series in 5 categories, kg up: a; b; c; d and 1 more."
    )
    expect(Diagram.describe(XyChart, { series: [], rows: [] })).toBe("A chart of no series.")
    expect(Diagram.describe(XyChart, one("line", [1]))).toBe("A chart of 1 line series in 1 category: a.")
  })
})

layer(Testing.TestTextMetrics.layer())("an XY chart from a table", (it) => {
  it.effect("takes a series' kind from its header, no title from an empty one, and a gap from an empty cell", () =>
    Effect.gen(function*() {
      expect(yield* Data.csv(XyChart)(",bar: net,line:, costs \nq1,1,,\"2,500\"\nq2,,4,5\n")).toEqual({
        series: [{ kind: "bar", title: "net" }, { kind: "line" }, { kind: "bar", title: "costs" }],
        rows: [{ label: "q1", values: [1, null, 2500] }, { label: "q2", values: [null, 4, 5] }]
      })
    }))
})

layer(Testing.TestTextMetrics.layer())("what a key does to an XY chart's row", (it) => {
  /** What each key sets the row's value to, in the keys' order. */
  const keys = (model: XyChart, id: string) =>
    Effect.map(
      draw(model),
      ({ scene }) =>
        Array.map(DragTarget.moves(XyChart, model, scene, { collection: "rows", id }), (c) => [
          c.label,
          ...Array.map(c.patch, (op) => [op.path, "value" in op ? op.value : undefined])
        ])
    )
  const cases: ReadonlyArray<readonly [name: string, model: XyChart, row: string, down: number, up: number]> = [
    ["a twentieth of the bars from 0 to 100", one("bar", [20, 100]), "a", 15, 25],
    ["a twentieth of the bars from -100 to 0", one("bar", [-20, -100]), "b", -105, -95],
    ["a twentieth of the line's 80", one("line", [20, 100]), "b", 96, 104],
    ["a twentieth of the author's 200", one("bar", [20, 100], { min: 0, max: 200 }), "a", 10, 30],
    ["a twentieth from the author's low end", one("bar", [20, 30], { min: 10 }), "b", 29, 31],
    ["a twentieth to the author's high end", one("bar", [20, 30], { max: 60 }), "b", 27, 33],
    ["a tenth of the value where all are the same", one("line", [40, 40]), "a", 36, 44],
    ["one where all are 0", one("line", [0, 0]), "a", -1, 1],
    // A twentieth of 2.468 is 0.1234.
    ["a step to hundredths", one("bar", [1, 2.468]), "a", 0.88, 1.12],
    ["a step under a twentieth as it is", one("bar", [0.2, 0.4]), "a", 0.18, 0.22]
  ]
  for (const [name, model, row, down, up] of cases) {
    it.effect(`moves its value by ${name}`, () =>
      Effect.gen(function*() {
        const path = `/rows/${row}/values/0`
        expect(yield* keys(model, row)).toEqual([
          [`Set ${row} to ${down}`, [path, down]],
          [`Set ${row} to ${up}`, [path, up]]
        ])
      }))
  }

  it.effect("stops at the ends of the author's range", () =>
    Effect.gen(function*() {
      const model = one("bar", [0, 100], { min: 0, max: 100 })
      expect(yield* keys(model, "a")).toEqual([["Set a to 5", ["/rows/a/values/0", 5]]])
      expect(yield* keys(model, "b")).toEqual([["Set b to 95", ["/rows/b/values/0", 95]]])
    }))

  it.effect("does nothing on a gap, nor on a row of two series", () =>
    Effect.gen(function*() {
      expect(yield* keys(one("bar", [null, 100]), "a")).toEqual([])
      const two: XyChart = { series: [{ kind: "bar" }, { kind: "bar" }], rows: [{ label: "a", values: [1, 2] }] }
      expect(yield* keys(two, "a")).toEqual([])
    }))
})

layer(Testing.TestTextMetrics.layer())("an XY chart's bars and points", (it) => {
  const bottom = (s: Scene.Scene, id: string) => box(s, id).y + box(s, id).height
  const right = (s: Scene.Scene, id: string) => box(s, id).x + box(s, id).width
  const middle = (s: Scene.Scene, id: string) => box(s, id).x + box(s, id).width / 2
  const near = (n: number) => expect.closeTo(n, 4)

  it.effect("are as tall as their values from the same line up, and down below 0", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(one("bar", [30, 10, -20]))
      const unit = box(scene, "rows/b#0").height / 10
      expect([box(scene, "rows/a#0").height, box(scene, "rows/c#0").height]).toEqual([near(30 * unit), near(20 * unit)])
      expect([bottom(scene, "rows/b#0"), box(scene, "rows/c#0").y]).toEqual([
        near(bottom(scene, "rows/a#0")),
        near(bottom(scene, "rows/a#0"))
      ])
    }))

  it.effect("stand in even steps, each over its name", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(one("bar", [30, 10, 20]))
      const [a, b, c] = Array.map(["a", "b", "c"], (id) => middle(scene, `rows/${id}#0`))
      expect(c).toBeCloseTo(2 * (b ?? 0) - (a ?? 0), 4)
      for (const id of ["a", "b", "c"]) {
        expect(middle(scene, `rows/${id}#label`)).toBeCloseTo(middle(scene, `rows/${id}#0`), 4)
        expect(box(scene, `rows/${id}#label`).y).toBeGreaterThan(bottom(scene, `rows/${id}#0`))
      }
    }))

  it.effect("of one row stand side by side in the series' order, as wide as each other, about the row's name", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({
        series: [{ id: "x", kind: "bar" }, { id: "y", kind: "bar" }, { id: "z", kind: "bar" }],
        rows: [{ label: "a", values: [3, 5, 4] }, { label: "b", values: [1, 2, 6] }]
      })
      const [x, y, z] = Array.map(["x", "y", "z"], (id) => box(scene, `rows/a#${id}`))
      expect([y?.width, z?.width]).toEqual([near(x?.width ?? 0), near(x?.width ?? 0)])
      expect([y?.x, z?.x]).toEqual([near(right(scene, "rows/a#x")), near(right(scene, "rows/a#y"))])
      expect(middle(scene, "rows/a#y")).toBeCloseTo(middle(scene, "rows/a#label"), 4)
      expect(box(scene, "rows/b#x").x).toBeGreaterThan(right(scene, "rows/a#z"))
    }))

  it.effect("run across from the same line where the chart is horizontal, each beside its name", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ ...one("bar", [30, 10, -20]), orientation: "horizontal" })
      const unit = box(scene, "rows/b#0").width / 10
      expect([box(scene, "rows/a#0").width, box(scene, "rows/c#0").width]).toEqual([near(30 * unit), near(20 * unit)])
      expect([box(scene, "rows/a#0").x, right(scene, "rows/c#0")]).toEqual([
        near(box(scene, "rows/b#0").x),
        near(box(scene, "rows/b#0").x)
      ])
      for (const id of ["a", "b", "c"]) {
        const bar = box(scene, `rows/${id}#0`)
        const label = box(scene, `rows/${id}#label`)
        expect([label.y < bar.y + bar.height / 2, label.y + label.height > bar.y + bar.height / 2]).toEqual([
          true,
          true
        ])
        expect(right(scene, `rows/${id}#label`)).toBeLessThan(bar.x)
      }
    }))

  it.effect("have their values over them, or under them below 0, where the chart shows them", () =>
    Effect.gen(function*() {
      const model = one("bar", [30, 1234.5, -20])
      const { scene } = yield* draw({ ...model, showValues: true })
      const words = (id: string) => {
        const k = mark(scene, `rows/${id}#0#value`)
        return isText(k) ? k.lines : []
      }
      expect([words("a"), words("b"), words("c")]).toEqual([["30"], ["1,234.5"], ["-20"]])
      expect(bottom(scene, "rows/a#0#value")).toBeLessThan(box(scene, "rows/a#0").y)
      expect(box(scene, "rows/c#0#value").y).toBeGreaterThan(bottom(scene, "rows/c#0"))
      const plain = (yield* draw(model)).scene
      expect(Array.filter(plain.marks, (k) => String.endsWith(k.id, "#value"))).toEqual([])
    }))

  it.effect("of a numeric axis run from its one end to the other, each on its number", () =>
    Effect.gen(function*() {
      const model: XyChart = {
        x: { min: 0, max: 10 },
        series: [{ kind: "line" }],
        rows: Array.map([0, 5, 10], (n) => ({ label: `${n}`, values: [n * n] }))
      }
      const { scene } = yield* draw(model)
      const ticks = Array.flatMap(
        scene.marks,
        (k) => (isText(k) && String.startsWith(k.id, "axis.category.")
          ? [[Array.join(k.lines, ""), middle(scene, k.id)] as const]
          : [])
      )
      const tick = new Map(ticks)
      expect([middle(scene, "rows/0#0"), middle(scene, "rows/10#0")]).toEqual([
        near(tick.get("0") ?? 0),
        near(tick.get("10") ?? 0)
      ])
      expect(middle(scene, "rows/5#0")).toBeCloseTo(((tick.get("0") ?? 0) + (tick.get("10") ?? 0)) / 2, 4)
    }))

  it.effect("are joined by a line cut at each gap, a point alone by none", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(one("line", [1, 5, null, 3, null, 2, 4, 6]))
      const line = mark(scene, "series/#0")
      const runs = isPath(line) ? Array.map(line.outline.contours, (c) => [c.points[0], c.points.at(-2)]) : []
      expect(runs).toEqual([
        [near(middle(scene, "rows/a#0")), near(middle(scene, "rows/b#0"))],
        [near(middle(scene, "rows/f#0")), near(middle(scene, "rows/h#0"))]
      ])
    }))
})

layer(Testing.TestTextMetrics.layer())("what drawing an XY chart says", (it) => {
  const line = { kind: "line" as const }
  const cases: ReadonlyArray<
    readonly [name: string, model: XyChart, said: ReadonlyArray<readonly [code: string, at: string, message: string]>]
  > = [
    ["a series with no value and no title", { series: [line, line], rows: [{ label: "a", values: [1, null] }] }, [
      ["omitted", "/series/#1", "the line series #1 has no value to draw"]
    ]],
    ["a series with no value and its title in the legend", {
      series: [line, { ...line, title: "none" }],
      rows: [{ label: "a", values: [1, null] }]
    }, []],
    ["a series with no value and its title in no legend", {
      legend: false,
      series: [line, { ...line, title: "none" }],
      rows: [{ label: "a", values: [1, null] }]
    }, [["omitted", "/series/#1", "the line series none has no value to draw"]]],
    ["a row of a numeric axis with no value", { ...one("line", [1, null, 3]), x: { min: 0, max: 2 } }, [
      ["omitted", "/rows/b", "b has no value to draw"]
    ]],
    ["a row of an axis of names with no value", one("line", [1, null, 3]), []],
    ["a width over the room's", { ...one("bar", [1, 2]), width: 900 }, [
      ["xychart/resized", "/width", "the chart asks for 900 px; drawn 768 px wide, to fit its room"]
    ]],
    ["a width under 320 px", { ...one("bar", [1, 2]), width: 100 }, [
      ["xychart/resized", "/width", "the chart asks for 100 px; drawn 320 px wide, the narrowest an XY chart is drawn"]
    ]],
    ["a width it is drawn at", { ...one("bar", [1, 2]), width: 500 }, []],
    ["a value over the author's range", one("line", [30, 80, 5], { min: 20, max: 60 }), [
      ["xychart/range", "/y", "the value axis (20 to 60) is widened to hold b 80, c 5"]
    ]],
    ["values at the ends of the author's range", one("line", [20, 60], { min: 20, max: 60 }), []]
  ]
  for (const [name, model, said] of cases) {
    it.effect(`says ${said.length === 0 ? "nothing" : said[0]?.[0]} of ${name}`, () =>
      Effect.gen(function*() {
        const { problems } = yield* draw(model)
        expect(Array.map(problems, (p) => [p.code, p.at, p.message])).toEqual(said)
      }))
  }

  it.effect("says a value past what a scale holds, drawn at its end", () =>
    Effect.gen(function*() {
      const said = (v: number) =>
        Effect.map(draw(one("line", [v])), ({ problems }) =>
          Array.map(Array.filter(problems, (p) => p.code === "xychart/range"), (p) => [p.at, p.message]))
      expect(yield* said(1e305)).toEqual([["/rows", "values past ±10³⁰⁰ are drawn at ±10³⁰⁰"]])
      expect(yield* said(-1e305)).toEqual([["/rows", "values past ±10³⁰⁰ are drawn at ±10³⁰⁰"]])
      expect(yield* said(1e300)).toEqual([])
    }))

  it.effect("draws the legend's words for the titled series alone, and none where the chart asks for none", () =>
    Effect.gen(function*() {
      const model: XyChart = {
        series: [{ id: "r", kind: "bar", title: "revenue" }, { id: "n", kind: "bar" }, {
          id: "t",
          kind: "line",
          title: "target"
        }],
        rows: [{ label: "a", values: [1, 2, 3] }]
      }
      const words = (s: Scene.Scene) =>
        Array.flatMap(s.marks, (k) => (isText(k) && k.role === "legend" ? [[k.part, Array.join(k.lines, " ")]] : []))
      expect(words((yield* draw(model)).scene)).toEqual([["series/r", "revenue"], ["series/t", "target"]])
      expect(words((yield* draw({ ...model, legend: false })).scene)).toEqual([])
    }))
})
