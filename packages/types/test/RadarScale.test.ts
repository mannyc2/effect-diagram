/**
 * A radar's statements, its scale and its curves: what each Mermaid line leaves in the model, what checking says of the
 * scale, and how far from the middle a value is drawn, by the angle and the share of a spoke worked out by hand.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Data from "@effect-diagram/doc/Data"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Radar } from "@effect-diagram/types/types/radar"
import { mermaid } from "@effect-diagram/types/types/radar/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { isEllipse, isPath } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Radar, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const draw = (model: Radar, width = 1440) => td.drawing().succeedEffect(model, { width })
const { box, leaded, lines, mark } = TestDiagram.Asserts
const near = (n: number) => expect.closeTo(n, 3)

const abc = [{ id: "a" }, { id: "b" }, { id: "c" }]
const three: Radar = { axes: abc, curves: [{ id: "x", values: [1, 2, 3] }] }

describe("a statement of Mermaid's radar", () => {
  const options: ReadonlyArray<readonly [line: string, model: Omit<Radar, "axes" | "curves">]> = [
    ["title Grades", { title: "Grades" }],
    ["showLegend false", { legend: false }],
    ["showLegend true", { legend: true }],
    ["ticks 0", { ticks: 0 }],
    ["ticks 32", { ticks: 32 }],
    ["min 2.5", { min: 2.5 }],
    ["max 10", { max: 10 }],
    ["graticule circle", { graticule: "circle" }],
    ["graticule polygon", { graticule: "polygon" }],
    ["min 1, max 9, ticks 4", { min: 1, max: 9, ticks: 4 }]
  ]
  for (const [line, model] of options) {
    it(`reads ${line}`, () => {
      expect(read(`radar-beta\n${line}`)).toEqual({ model: { ...model, axes: [], curves: [] }, problems: [] })
    })
  }

  const curves: ReadonlyArray<readonly [line: string, curve: Radar["curves"][number]]> = [
    ["curve x{1, 2.5, .5}", { id: "x", values: [1, 2.5, 0.5] }],
    ["curve x[\"The x, or \\\"ex\\\"\"]{1,2,3}", { id: "x", label: "The x, or \"ex\"", values: [1, 2, 3] }],
    ["curve x[\"x\"]{1, 2, 3}", { id: "x", values: [1, 2, 3] }],
    ["curve x{1, , 2}", { id: "x", values: [1, 2] }],
    ["curve x{}", { id: "x", values: [] }],
    ["curve x{c: 3, a 1, b : 2}", { id: "x", values: [1, 2, 3] }],
    ["curve x{a: 1, b: 2, c: 3, a: 9}", { id: "x", values: [1, 2, 3] }]
  ]
  for (const [line, curve] of curves) {
    it(`reads ${line}, its values in the axes' order`, () => {
      expect(read(`radar-beta\n${line}\naxis a, b\naxis c`)).toEqual({
        model: { axes: abc, curves: [curve] },
        problems: []
      })
    })
  }

  const wrong: ReadonlyArray<readonly [line: string, says: string]> = [
    ["curve x{1, two, 3}", "not a value: two"],
    ["curve x{1, b: 2, 3}", "the curve x gives some values by axis and some in order"],
    ["ticks many", "the ticks are a number: many"],
    ["graticule square", "does not read: graticule square"],
    ["showLegend maybe", "does not read: showLegend maybe"],
    ["spoke a", "does not read: spoke a"]
  ]
  for (const [line, says] of wrong) {
    it(`says ${says}`, () => {
      const { model, problems } = read(`radar-beta\naxis a, b, c\n${line}`)
      expect(Array.map(problems, (p) => [p.code, p.severity, p.span?.line])).toEqual([["syntax", "error", 3]])
      expect(problems[0]?.message).toContain(says)
      expect(model).toBe(undefined)
    })
  }

  it("says which axes a curve by axis has no value for, or that there is no axis", () => {
    const says = (text: string) => Array.map(read(`radar-beta\n${text}`).problems, (p) => [p.code, p.message])
    expect(says("axis a, b, c\ncurve x{b: 1}")).toEqual([["syntax", "the curve x gives values by axis, none for a, c"]])
    // A text with an error gives no model, and says its errors alone: not that b is left out.
    expect(says("curve x{b: 1}")).toEqual([["syntax", "the curve x gives values by axis, the chart has no axes"]])
  })

  it("leaves out a value for an axis the chart has not, and says so", () => {
    const { model, problems } = read("radar-beta\naxis a, b, c\ncurve x{a: 1, z: 7, b: 2, c: 3, y: 8}")
    expect(model).toEqual(three)
    expect(Array.map(problems, (p) => [p.code, p.message])).toEqual([
      ["lossy", "the curve x gives values for axes the chart has not: z, y"]
    ])
  })

  it("takes a whole number of ticks from 0 to 32, and says what it made of another", () => {
    for (const [said, ticks] of [["2.2", 3], ["33", 32]] as const) {
      const { model, problems } = read(`radar-beta\nticks ${said}`)
      expect(model?.ticks).toBe(ticks)
      expect(Array.map(problems, (p) => [p.code, p.at, p.message])).toEqual([
        ["lossy", "/ticks", `ticks ${said} is ${ticks}`]
      ])
    }
  })
})

describe("a radar written as Mermaid", () => {
  it("is an axis, a curve and an option a line, its size as config", () => {
    const { problems, text } = write({
      title: "Grades",
      axes: [{ id: "math", label: "Math & \"more\"" }, { id: "art" }, { id: "pe", label: "PE" }],
      curves: [{ id: "alice", label: "Alice", values: [85, 1e-7, 70] }, { id: "bob", values: [1, 2, 3] }],
      width: 400,
      height: 300,
      legend: false,
      ticks: 3,
      min: 0,
      max: 100,
      graticule: "polygon"
    })
    expect([lines(text), problems]).toEqual([[
      "config:",
      "radar:",
      "width: 400",
      "height: 300",
      "radar-beta",
      "title Grades",
      "axis math[\"Math & \\\"more\\\"\"]",
      "axis art",
      "axis pe[\"PE\"]",
      "curve alice[\"Alice\"]{85, 0.0000001, 70}",
      "curve bob{1, 2, 3}",
      "showLegend false",
      "ticks 3",
      "min 0",
      "max 100",
      "graticule polygon"
    ], []])
  })

  it("says each number under 0 that Mermaid cannot read, once each", () => {
    const { problems } = write({ ...three, min: -5, max: -1, curves: [{ id: "x", values: [0, -2, 3] }] })
    expect(
      Array.map(
        Array.filter(problems, (p) => String.startsWith(p.message, "Mermaid reads no -")),
        (p) => [p.severity, p.message]
      )
    )
      .toEqual(Array.map(["-2", "-5", "-1"], (n) => ["error", `Mermaid reads no ${n} in a radar chart`]))
  })

  const names: ReadonlyArray<readonly [id: string, reads: boolean]> = [
    ["_a", true],
    ["axis1", true],
    ["a-b", true],
    ["max", false],
    ["ticks", false],
    ["circle", false],
    ["titled", false],
    ["1a", false]
  ]
  for (const [id, reads] of names) {
    it(`${reads ? "takes" : "refuses"} the name ${id} for an axis and for a curve`, () => {
      const errors = (model: Radar) => Array.some(write(model).problems, (p) => p.severity === "error")
      expect([
        errors({ ...three, axes: [{ id }, ...three.axes.slice(1)] }),
        errors({ ...three, curves: [{ id, values: [1, 2, 3] }] })
      ]).toEqual([!reads, !reads])
    })
  }
})

describe("what checking a radar says", () => {
  const x = (...values: ReadonlyArray<number>) => [{ id: "x", values }]
  const cases: ReadonlyArray<readonly [name: string, model: Radar, code?: string, at?: string, says?: string]> = [
    ["three axes and no curve", { axes: abc, curves: [] }],
    ["one axis and no curve", { axes: [{ id: "a" }], curves: [] }],
    [
      "neither axes nor curves",
      { axes: [], curves: [] },
      "radar/empty",
      "/axes",
      "the radar has no axes or curves to draw"
    ],
    [
      "two axes",
      { axes: abc.slice(0, 2), curves: x(1, 2) },
      "radar/axes",
      "/axes",
      "the radar has 2 of the 3 axes a shape needs"
    ],
    [
      "a curve and no axis",
      { axes: [], curves: x() },
      "radar/axes",
      "/axes",
      "the radar has 0 of the 3 axes a shape needs"
    ],
    ["a top above the middle", { axes: abc, curves: x(1, 2, 3), min: 1, max: 2 }],
    [
      "a top at the middle",
      { axes: abc, curves: x(1, 2, 3), min: 2, max: 2 },
      "radar/range",
      "/max",
      "the scale runs from 2 to 2; it is drawn to 3"
    ],
    [
      "values that are all 0",
      { axes: abc, curves: x(0, 0, 0) },
      "radar/range",
      "/min",
      "the scale runs from 0 to 0; it is drawn to 1"
    ],
    [
      "a middle above every value",
      { axes: abc, curves: x(1, 2, 3), min: 7 },
      "radar/range",
      "/min",
      "the scale runs from 7 to 3; it is drawn to 8"
    ],
    ["a top at the middle with no curve", { axes: abc, curves: [], min: 2, max: 2 }]
  ]
  for (const [name, model, code, at, says] of cases) {
    it(`says ${code ?? "nothing"} of ${name}`, () => {
      expect(Array.map(Diagram.problems(Radar, model), (p) => [p.code, p.at, p.message])).toEqual(
        code === undefined ? [] : [[code, at, says]]
      )
    })
  }

  it("reads aloud the scale and each curve's values by axis", () => {
    const model: Radar = {
      title: "Grades",
      axes: [{ id: "math", label: "Math" }, { id: "art" }],
      curves: [{ id: "alice", label: "Alice", values: [85, 70.5] }, { id: "bob", values: [1, 90] }]
    }
    expect(Diagram.describe(Radar, model)).toBe(
      "Grades: a radar chart of 2 curves and 2 axes, from 0 at the middle to 90 at the rim: Alice, Math 85, art 70.5; bob, Math 1, art 90."
    )
    expect(Diagram.describe(Radar, { ...model, min: 10, max: 5 })).toContain("from 10 at the middle to 11 at the rim")
  })
})

it.effect("a radar's CSV gives each name an id, and keeps the name beside an id that differs", () =>
  Effect.gen(function*() {
    const model = yield* Data.csv(Radar)("name, Top speed ,range,!!!\nCar A,1,2,3\n*,4,5,6\n")
    expect(model).toEqual({
      axes: [{ id: "Top-speed", label: "Top speed" }, { id: "range" }, { id: "c3", label: "!!!" }],
      curves: [{ id: "Car-A", label: "Car A", values: [1, 2, 3] }, { id: "c2", label: "*", values: [4, 5, 6] }]
    })
  }))

/** The numbers of a path's outline, x and y in turn. */
const pointsOf = (scene: Scene.Scene, id: string): ReadonlyArray<number> => {
  const m = mark(scene, id)
  return isPath(m) ? m.outline.contours[0]?.points ?? [] : []
}
/** A curve's corners by the spokes: each one's turn clockwise from the top, and its share of the spoke. */
const corners = (scene: Scene.Scene, first: string, curve: string, n: number) => {
  const [cx = NaN, cy = NaN, ...rest] = pointsOf(scene, `axes/${first}#spoke`)
  const [x = NaN, y = NaN] = rest.slice(-2)
  const rim = Math.hypot(x - cx, y - cy)
  const p = pointsOf(scene, `curves/${curve}`)
  // The outline starts at the first corner, then has three points a side, the last of them the next corner.
  return Array.makeBy(n, (i) => {
    const dx = (p[i * 6] ?? NaN) - cx
    const dy = (p[i * 6 + 1] ?? NaN) - cy
    return { x: dx / rim, y: dy / rim }
  })
}
const corner = (i: number, n: number, share: number) => ({
  x: near(share * Math.sin((2 * Math.PI * i) / n)),
  y: near(-share * Math.cos((2 * Math.PI * i) / n))
})

layer(Testing.TestTextMetrics.layer())("a radar's curve", (it) => {
  const axes = Array.map(["a", "b", "c", "d", "e"], (id) => ({ id }))
  const cases: ReadonlyArray<
    readonly [
      name: string,
      model: Omit<Radar, "axes" | "curves">,
      values: ReadonlyArray<number>,
      shares: ReadonlyArray<number>
    ]
  > = [
    ["from 0 to its largest value", {}, [10, 40, 20, 0, 30], [0.25, 1, 0.5, 0, 0.75]],
    ["from the least to the top it gives", { min: 10, max: 50 }, [20, 50, 10, 30, 40], [0.25, 1, 0, 0.5, 0.75]],
    ["straight-sided just the same", { graticule: "polygon", max: 40 }, [10, 40, 20, 0, 30], [0.25, 1, 0.5, 0, 0.75]],
    ["held at the ends where a value is past them", { min: 10, max: 50 }, [0, 90, 30, 50, 10], [0, 1, 0.5, 1, 0]],
    ["a unit tall where the top is not above the middle", { min: 2, max: 2 }, [2, 2.5, 3, 2.25, 2], [
      0,
      0.5,
      1,
      0.25,
      0
    ]]
  ]
  for (const [name, model, values, shares] of cases) {
    it.effect(`has its corners clockwise from the top, on a scale ${name}`, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw({ ...model, axes, curves: [{ id: "x", values }] })
        expect(corners(scene, "a", "x", 5)).toEqual(Array.map(shares, (share, i) => corner(i, 5, share)))
      }))
  }

  it.effect("is straight between its corners on straight-sided rings, and bends on round ones", () =>
    Effect.gen(function*() {
      const off = (graticule: "circle" | "polygon") =>
        Effect.map(draw({ ...three, graticule }), ({ scene }) => {
          // How far the first side's own points lie from the line between its ends.
          const [x0 = NaN, y0 = NaN, x1 = NaN, y1 = NaN, x2 = NaN, y2 = NaN, x3 = NaN, y3 = NaN] = pointsOf(
            scene,
            "curves/x"
          )
          const from = (x: number, y: number) => Math.abs((x3 - x0) * (y - y0) - (y3 - y0) * (x - x0))
          return Math.max(from(x1, y1), from(x2, y2)) / Math.hypot(x3 - x0, y3 - y0)
        })
      expect(yield* off("polygon")).toBeCloseTo(0, 6)
      expect(yield* off("circle")).toBeGreaterThan(1)
    }))

  it.effect("past the scale is said, with the axis and the value", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw({
        axes: [{ id: "a", label: "Art" }, { id: "b" }, { id: "c" }],
        curves: [{ id: "x", label: "Ann", values: [12, 5, 1] }, { id: "y", values: [2, 3, 10] }],
        min: 2,
        max: 10
      })
      expect(Array.map(problems, (p) => [p.code, p.at, p.message])).toEqual([
        ["radar/range", "/curves", "past the scale, drawn at its end: Ann Art 12, Ann c 1"]
      ])
    }))

  it.effect("with too few or too many values is not drawn, and is said with the values that fit", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({
        axes: abc,
        curves: [{ id: "x", values: [4, 5] }, { id: "y", label: "Y", values: [4, 5, 6, 7] }, {
          id: "z",
          values: [7, 8, 9]
        }],
        min: 1
      })
      const fix = (id: string, value: ReadonlyArray<number>) => [{ op: "replace", path: `/curves/${id}/values`, value }]
      expect(Array.map(problems, (p) => [p.code, p.at, p.message, p.fix])).toEqual([
        ["omitted", "/curves/x", "x has 2 values for 3 axes; it is not drawn", fix("x", [4, 5, 1])],
        ["omitted", "/curves/y", "Y has 4 values for 3 axes; it is not drawn", fix("y", [4, 5, 6])]
      ])
      expect(Array.filter(Array.map(scene.marks, (m) => m.id), (id) => /^curves\/\w(#outline)?$/.test(id))).toEqual([
        "curves/z",
        "curves/z#outline"
      ])
    }))

  it.effect("says its values by axis to one who hears it", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ ...three, axes: [{ id: "a", label: "Art" }, ...abc.slice(1)] })
      expect(mark(scene, "curves/x#outline").label).toBe("x: Art 1, b 2, c 3")
    }))
})

layer(Testing.TestTextMetrics.layer())("a radar's rings", (it) => {
  const rings = (scene: Scene.Scene) => Array.filter(scene.marks, (m) => String.startsWith(m.id, "ring."))
  const cases: ReadonlyArray<readonly [name: string, ticks: number | undefined, n: number]> = [
    ["five where it gives no number", undefined, 5],
    ["as many as it gives", 3, 3],
    ["none where it gives 0", 0, 0]
  ]
  for (const [name, ticks, n] of cases) {
    it.effect(`are ${name}, evenly from the middle to the rim`, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw({ ...three, width: 200, ...(ticks !== undefined && { ticks }) })
        // The circle is as wide as the smaller of the width and the height left out, 320.
        const widths = Array.map(rings(scene), (m) => box(scene, m.id).width)
        expect(widths).toEqual(Array.map(Array.range(1, 5).slice(0, n), (i) => near((200 * i) / n)))
        expect(Array.every(rings(scene), isEllipse)).toBe(true)
      }))
  }

  it.effect("are straight-sided through every spoke with a polygon, and round again with two axes", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ ...three, graticule: "polygon", ticks: 2 })
      expect(Array.map(rings(scene), isPath)).toEqual([true, true])
      const [cx = NaN, cy = NaN] = pointsOf(scene, "axes/a#spoke")
      const tip = pointsOf(scene, "axes/b#spoke").slice(-2)
      expect(pointsOf(scene, "ring.2").slice(6, 8)).toEqual(Array.map(tip, near))
      expect(pointsOf(scene, "ring.1").slice(6, 8)).toEqual([
        near(((tip[0] ?? NaN) + cx) / 2),
        near(((tip[1] ?? NaN) + cy) / 2)
      ])
      const two = (yield* draw({ axes: abc.slice(0, 2), curves: [], graticule: "polygon", ticks: 2 })).scene
      expect(Array.map(rings(two), isEllipse)).toEqual([true, true])
    }))

  it.effect("have each axis's name past their rim, on the side its spoke points to", () =>
    Effect.gen(function*() {
      const axes = Array.map(["north", "east", "south", "west"], (id) => ({ id }))
      const { scene } = yield* draw({ axes, curves: [] })
      const rim = box(scene, "ring.5")
      const at = (id: string) => box(scene, `axes/${id}#name`)
      const north = at("north")
      const east = at("east")
      const south = at("south")
      const west = at("west")
      expect(north.y + north.height).toBeLessThan(rim.y)
      expect(east.x).toBeGreaterThan(rim.x + rim.width)
      expect(south.y).toBeGreaterThan(rim.y + rim.height)
      expect(west.x + west.width).toBeLessThan(rim.x)
      const middleX = rim.x + rim.width / 2
      const middleY = rim.y + rim.height / 2
      const level = (id: string) => {
        const line = leaded(scene, `axes/${id}#name`)
        return line.y + line.height / 2
      }
      expect([north.x + north.width / 2, south.x + south.width / 2]).toEqual([near(middleX), near(middleX)])
      expect([level("east"), level("west")]).toEqual([near(middleY), near(middleY)])
    }))

  it.effect("have a legend of the curves beside them unless it is off or there is no curve", () =>
    Effect.gen(function*() {
      const legend = (model: Radar) =>
        Effect.map(draw(model), ({ scene }) => Array.length(Array.filter(scene.marks, (m) => m.role === "legend")) > 0)
      expect([
        yield* legend(three),
        yield* legend({ ...three, legend: true }),
        yield* legend({ ...three, legend: false }),
        yield* legend({ ...three, curves: [] })
      ]).toEqual([true, true, false, false])
    }))
})
