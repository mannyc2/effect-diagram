/**
 * A pie's slices: what each Mermaid line and config key leaves in the model, what checking and reading aloud say, how
 * far round each slice goes, and where its share and the legend stand. A slice's angle is worked out from its share.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Pie } from "@effect-diagram/types/types/pie"
import { mermaid } from "@effect-diagram/types/types/pie/mermaid"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { isPath } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Pie, mermaid)
const read = td.reading().all
const write = td.writing().succeed
const draw = (model: Pie, width = 1440) => td.drawing().succeedEffect(model, { width })
const { box, leaded, lines, mark } = TestDiagram.Asserts
const near = (n: number) => expect.closeTo(n, 3)

/** Slices named a, b, c and so on, of these values. */
const of = (values: ReadonlyArray<number>, more: Omit<Pie, "slices"> = {}): Pie => ({
  ...more,
  slices: Array.map(values, (value, i) => ({ label: globalThis.String.fromCharCode(97 + i), value }))
})

describe("a statement of Mermaid's pie", () => {
  const headers: ReadonlyArray<readonly [header: string, model: Omit<Pie, "slices">]> = [
    ["pie", {}],
    ["pie showData", { showData: true }],
    ["pie title Pets adopted", { title: "Pets adopted" }],
    ["pie showData title Pets", { showData: true, title: "Pets" }],
    ["pie\ntitle Pets", { title: "Pets" }],
    ["pie\naccTitle: Pets", { title: "Pets" }],
    ["pie\naccDescr: By count", { description: "By count" }]
  ]
  for (const [header, model] of headers) {
    it(`reads ${String.replace(header, "\n", ", then ")}`, () => {
      expect(read(`${header}\n"a" : 2`)).toEqual({ model: of([2], model), problems: [] })
    })
  }

  const slices: ReadonlyArray<readonly [line: string, slice: Pie["slices"][number]]> = [
    ["\"Dogs\" : 386", { label: "Dogs", value: 386 }],
    ["\"Dogs: big\":0", { label: "Dogs: big", value: 0 }],
    ["\"The \\\"best\\\"\" : 1.25", { label: "The \"best\"", value: 1.25 }],
    ["Dogs and cats : 3", { label: "Dogs and cats", value: 3 }]
  ]
  for (const [line, slice] of slices) {
    it(`reads ${line}`, () => {
      expect(read(`pie\n  ${line}`)).toEqual({ model: { slices: [slice] }, problems: [] })
    })
  }

  it("keeps a slice's first value where it is named again, and says so", () => {
    const { model, problems } = read("pie\n\"a\" : 1\n\"b\" : 2\n\"a\" : 3")
    expect(model).toEqual(of([1, 2]))
    expect(Array.map(problems, (p) => [p.code, p.message])).toEqual([
      ["lossy", "the slice a is named twice; its first value is kept"]
    ])
  })

  it("says a line that is no slice, where it stands", () => {
    for (const line of ["\"a\" 3", "\"a\" : many", "\"a\" :"]) {
      const { model, problems } = read(`pie\n  ${line}\n  "b" : 2`)
      expect(model, line).toBe(undefined)
      expect(Array.map(problems, (p) => [p.code, p.severity, p.span?.line, p.span?.column]), line).toEqual([
        ["syntax", "error", 2, 3]
      ])
    }
  })
})

describe("a Mermaid pie's config", () => {
  const cases: ReadonlyArray<readonly [config: string, model: Omit<Pie, "slices">, says?: string]> = [
    ["donutHole: 0.4", { ring: 0.4 }],
    ["donutHole: 0.9", { ring: 0.9 }],
    ["donutHole: 0", {}],
    ["donutHole: 0.95", { ring: 0.9 }, "donutHole 0.95 leaves no ring to see; drawn at 0.9"],
    ["donutHole: -0.5", {}, "donutHole -0.5 is no hole; drawn as a whole pie"],
    ["textPosition: 0", { labelAt: 0 }],
    ["textPosition: 0.75", { labelAt: 0.75 }],
    ["textPosition: 1.5", { labelAt: 1 }, "textPosition 1.5 is off the pie; drawn at 1"],
    ["textPosition: -0.5", { labelAt: 0 }, "textPosition -0.5 is off the pie; drawn at 0"],
    ["legendPosition: left", { legend: "left" }],
    ["legendPosition: center", { legend: "center" }],
    ["legendPosition: right", {}]
  ]
  for (const [config, model, says] of cases) {
    it(`reads ${config}${says === undefined ? "" : ", held to what can be drawn, and says so"}`, () => {
      const got = read(`---\nconfig:\n  pie:\n    ${config}\n---\npie\n"a" : 2`)
      expect(got.model).toEqual(of([2], model))
      expect(Array.map(got.problems, (p) => [p.code, p.message])).toEqual(
        says === undefined ? [] : [["unsupported", says]]
      )
    })
  }

  it("says a value that is of another kind, and keeps none of it", () => {
    for (const config of ["donutHole: wide", "textPosition: true", "legendPosition: under"]) {
      const { model, problems } = read(`---\nconfig:\n  pie:\n    ${config}\n---\npie\n"a" : 2`)
      expect([model, problems.length], config).toEqual([of([2]), 1])
    }
  })
})

it("a pie is written as its header, its title and a slice a line, the rest as config", () => {
  const model: Pie = {
    title: "Pets",
    showData: true,
    ring: 0.5,
    labelAt: 0.6,
    legend: "top",
    slices: [{ label: "The \"best\"", value: 386 }, { label: "Cats", value: 1e-7 }]
  }
  const { problems, text } = write(model)
  expect([lines(text), problems]).toEqual([[
    "config:",
    "pie:",
    "donutHole: 0.5",
    "textPosition: 0.6",
    "legendPosition: top",
    "pie showData",
    "title Pets",
    "\"The \\\"best\\\"\" : 386",
    "\"Cats\" : 0.0000001"
  ], []])
  expect(read(text).model).toEqual(model)
})

describe("what checking a pie says", () => {
  const cases: ReadonlyArray<readonly [name: string, model: Pie, code?: string]> = [
    ["a slice of 0 beside another", of([0, 1])],
    ["no slices", of([]), "pie/no-slices"],
    ["slices that are all 0", of([0, 0]), "pie/empty"]
  ]
  for (const [name, model, code] of cases) {
    it(`says ${code ?? "nothing"} of ${name}`, () => {
      expect(Array.map(Diagram.problems(Pie, model), (p) => [p.code, p.severity, p.at])).toEqual(
        code === undefined ? [] : [[code, "warning", "/slices"]]
      )
    })
  }
})

describe("a pie read aloud", () => {
  const cases: ReadonlyArray<readonly [name: string, model: Pie, says: string]> = [
    [
      "each slice's value and share",
      of([75, 22.5, 2.5], { title: "Pets" }),
      "Pets: a pie chart of 3 slices, 100 in all: a 75 (75%); b 22.5 (23%); c 2.5 (2.5%)."
    ],
    ["a ring", of([4], { ring: 0.1 }), "A ring chart of 1 slice, 4 in all: a 4 (100%)."],
    ["no hole as a pie", of([4], { ring: 0 }), "A pie chart of 1 slice, 4 in all: a 4 (100%)."],
    ["no share where all is 0", of([0, 0]), "A pie chart of 2 slices, 0 in all: a 0; b 0."]
  ]
  for (const [name, model, says] of cases) {
    it(`says ${name}`, () => {
      expect(Diagram.describe(Pie, model)).toBe(says)
    })
  }
})

const TURN = 2 * Math.PI
const pointsOf = (scene: Scene.Scene, id: string): ReadonlyArray<number> => {
  const m = mark(scene, id)
  return isPath(m) ? m.outline.contours[0]?.points ?? [] : []
}
/** A slice's rim from the pie's middle: its turn from the top at each end, from 0 to 1, and its radius. */
const rim = (scene: Scene.Scene, id: string) => {
  const p = pointsOf(scene, `slices/${id}#rim`)
  const { x: cx, y: cy } = scene.points["center"] ?? { x: NaN, y: NaN }
  const turn = ([x = NaN, y = NaN]: ReadonlyArray<number>) => {
    const t = Math.atan2(x - cx, cy - y) / TURN
    return t < -1e-6 ? t + 1 : t
  }
  const [x = NaN, y = NaN] = p
  return { from: turn(p), to: turn(p.slice(-2)), radius: Math.hypot(x - cx, y - cy), cx, cy }
}
const middle = (b: Scene.Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })

layer(Testing.TestTextMetrics.layer())("a pie's slices", (it) => {
  it.effect("go clockwise from the top, each as far round as its share, on one circle", () =>
    Effect.gen(function*() {
      // Of 16: a sixteenth, three, two and ten sixteenths. The one of 0 has no slice.
      const { scene } = yield* draw(of([1, 3, 0, 2, 10]))
      const all = Array.map(["a", "b", "d", "e"], (id) => rim(scene, id))
      expect(Array.map(all, (r) => r.from)).toEqual(Array.map([0, 1 / 16, 4 / 16, 6 / 16], near))
      expect(Array.map(all.slice(0, 3), (r) => r.to)).toEqual(Array.map([1 / 16, 4 / 16, 6 / 16], near))
      expect(Array.map(all, (r) => r.radius)).toEqual(Array.map(all, () => near(all[0]?.radius ?? NaN)))
      expect(Array.some(scene.marks, (m) => m.id === "slices/c")).toBe(false)
    }))

  it.effect("alone are the whole circle, with the share under its middle", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw(of([5]))
      const b = box(scene, "slices/a#rim")
      expect([b.width, b.height]).toEqual([near(2 * rim(scene, "a").radius), near(2 * rim(scene, "a").radius)])
      expect(middle(box(scene, "slices/a#share")).y).toBeGreaterThan(rim(scene, "a").cy)
      expect(problems).toEqual([])
    }))

  const places: ReadonlyArray<readonly [name: string, more: Omit<Pie, "slices">, at: number]> = [
    ["seven tenths out in a pie", {}, 0.7],
    ["at the middle of a ring's band", { ring: 0.5 }, 0.75],
    ["where the pie says", { labelAt: 0.4 }, 0.4],
    ["where the ring says", { ring: 0.4, labelAt: 0.8 }, 0.8]
  ]
  for (const [name, more, at] of places) {
    it.effect(`have their share ${name}, on the line that halves them`, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw(of([1, 1], more))
        const { cx, cy, radius } = rim(scene, "a")
        const right = middle(leaded(scene, "slices/a#share"))
        const left = middle(leaded(scene, "slices/b#share"))
        expect([(right.x - cx) / radius, right.y - cy]).toEqual([near(at), near(0)])
        expect([(left.x - cx) / radius, left.y - cy]).toEqual([near(-at), near(0)])
      }))
  }

  it.effect("leave a ring's hole as wide as it says, and none in a pie", () =>
    Effect.gen(function*() {
      const least = (model: Pie) =>
        Effect.map(draw(model), ({ scene }) => {
          const { cx, cy, radius } = rim(scene, "a")
          const p = pointsOf(scene, "slices/a")
          const far = Array.map(
            Array.range(0, p.length / 2 - 1),
            (i) => Math.hypot((p[2 * i] ?? NaN) - cx, (p[2 * i + 1] ?? NaN) - cy) / radius
          )
          return Number.ReducerMin.combineAll(far)
        })
      expect(yield* least(of([3, 1], { ring: 0.6 }))).toBeCloseTo(0.6, 4)
      expect(yield* least(of([3, 1]))).toBeCloseTo(0, 4)
    }))

  it.effect("that are all 0 leave one empty circle", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([0, 0]))
      expect(Array.filter(Array.map(scene.marks, (m) => m.id), (id) => id === "empty" || String.endsWith(id, "#rim")))
        .toEqual([
          "empty"
        ])
    }))

  it.effect("say their value and share to one who hears them", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([1500, 500]))
      expect(mark(scene, "slices/a").label).toBe("a: 1,500 (75%)")
    }))
})

layer(Testing.TestTextMetrics.layer())("a pie's legend", (it) => {
  /** The box of the pie and the box of its legend, and the legend's own marks. */
  const both = (model: Pie, width?: number) =>
    Effect.map(draw(model, width), ({ problems, scene }) => {
      const legend = Array.filter(scene.marks, (m) => m.role === "legend")
      const pie = Scene.bounds(Array.filter(scene.marks, (m) => String.endsWith(m.id, "#rim")))
      return { pie, legend: Scene.bounds(legend), scene, problems }
    })
  const right = (b: Scene.Box) => b.x + b.width
  const bottom = (b: Scene.Box) => b.y + b.height
  const cases: ReadonlyArray<
    readonly [legend: Pie["legend"], where: string, is: (legend: Scene.Box, pie: Scene.Box) => boolean]
  > = [
    [undefined, "right of the pie", (l, p) => l.x > right(p)],
    ["right", "right of the pie", (l, p) => l.x > right(p)],
    ["left", "left of the pie", (l, p) => right(l) < p.x],
    ["top", "over the pie", (l, p) => bottom(l) < p.y],
    ["bottom", "under the pie", (l, p) => l.y > bottom(p)]
  ]
  for (const [legend, where, is] of cases) {
    it.effect(`is ${where} for ${legend ?? "none given"}`, () =>
      Effect.gen(function*() {
        const got = yield* both(of([1, 2, 3], legend === undefined ? {} : { legend }))
        expect(is(got.legend, got.pie)).toBe(true)
        expect(got.problems).toEqual([])
      }))
  }

  it.effect("is in a ring's hole where it fits, and under the pie where it does not, which is said", () =>
    Effect.gen(function*() {
      const held = yield* both(of([1, 2], { legend: "center", ring: 0.9 }))
      // A row a slice, from the top of the first one's line to the foot of the second's.
      const first = leaded(held.scene, "slices/a#name")
      const last = leaded(held.scene, "slices/b#name")
      const { cx, cy } = rim(held.scene, "a")
      expect([middle(held.legend).x, (first.y + bottom(last)) / 2]).toEqual([near(cx), near(cy)])
      // Nothing is said of the legend; a band of a tenth of 120 px is too thin for a share's line of 16.
      expect(Array.map(held.problems, (p) => p.at)).toEqual(["/slices"])
      const moved = yield* both(of([1, 2], { legend: "center" }))
      expect(moved.legend.y).toBeGreaterThan(bottom(moved.pie))
      expect(Array.map(moved.problems, (p) => [p.code, p.at, p.message])).toEqual([
        ["moved-label", "/legend", "the legend does not fit in the ring's hole; it is below"]
      ])
    }))

  it.effect("beside a pie that has no room for it is said, with the fix that leaves its place open", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw(of([1, 2], { legend: "left" }), 200)
      expect(Array.map(Array.filter(problems, (p) => p.code === "too-narrow"), (p) => [p.at, p.message, p.fix]))
        .toEqual([
          ["/legend", "the legend at the left keeps the pie from fitting 200 px", [{ op: "remove", path: "/legend" }]]
        ])
    }))

  it.effect("has a row a slice, down in their order, with the value where the pie shows its data", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw(of([1, 0, 3], { showData: true }))
      const y = (id: string, name: string) => box(scene, `slices/${id}#${name}`).y
      for (const id of ["a", "b", "c"]) {
        expect([y(id, "value"), y(id, "legend-share")], id).toEqual([y(id, "name"), y(id, "name")])
      }
      expect(y("b", "name") - y("a", "name")).toBeCloseTo(y("c", "name") - y("b", "name"), 4)
      expect(y("b", "name")).toBeGreaterThan(y("a", "name"))
      const x = (name: string) => box(scene, `slices/a#${name}`)
      expect([
        right(x("swatch")) < x("name").x,
        right(x("name")) < x("value").x,
        right(x("value")) < x("legend-share").x
      ])
        .toEqual([true, true, true])
      const plain = (yield* draw(of([1, 0, 3]))).scene
      expect(Array.some(plain.marks, (m) => String.endsWith(m.id, "#value"))).toBe(false)
    }))

  it.effect("gives way to a name at each slice past eight, on the side the slice is on, a legend asked for being said", () =>
    Effect.gen(function*() {
      const eight = yield* draw(of(Array.makeBy(8, () => 1)))
      expect(Array.some(eight.scene.marks, (m) => m.role === "legend")).toBe(true)
      const model = of(Array.makeBy(10, () => 1), { legend: "right" })
      const { problems, scene } = yield* draw(model)
      expect(Array.some(scene.marks, (m) => m.role === "legend")).toBe(false)
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["moved-label", "/legend"]])
      const { cx } = rim(scene, "a")
      const name = (id: string) => box(scene, `slices/${id}#name`)
      // Five slices down the right, then five up the left.
      const down = Array.map(["a", "b", "c", "d", "e"], name)
      const up = Array.map(["f", "g", "h", "i", "j"], name)
      expect([Array.every(down, (b) => b.x > cx), Array.every(up, (b) => right(b) < cx)]).toEqual([true, true])
      const gaps = (all: ReadonlyArray<Scene.Box>) => Array.zipWith(all, all.slice(1), (a, b) => b.y > a.y)
      expect([gaps(down), gaps(up)]).toEqual([Array.replicate(true, 4), Array.replicate(false, 4)])
      expect(leaded(scene, "slices/a#figure").y).toBeCloseTo(bottom(leaded(scene, "slices/a#name")), 4)
    }))
})
