import { expect, layer } from "@effect/vitest"
import { assertDefined } from "@effect/vitest/utils"
import * as Data from "effect-diagram/Data"
import * as Diagram from "effect-diagram/Diagram"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Radar } from "effect-diagram/types/radar"
import type { Model_ as Model } from "effect-diagram/types/radar"
import { mermaid } from "effect-diagram/types/radar/mermaid"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import docs from "./corpus/radar-docs.json" with { type: "json" }
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Radar, mermaid)
const reading = td.reading()
const read = reading.succeed
const write = td.writing().succeed
const draw = (model: Model, width = 768) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()
const { box, codes, mark } = TestDiagram.Asserts
const models = Array.map(docs, (text) => read(text).model)
const three: Model = {
  axes: [{ id: "a" }, { id: "b" }, { id: "c" }],
  curves: [{ id: "x", values: [1, 2, 3] }, { id: "y", values: [3, 2, 1] }]
}

layer(Testing.TestTextMetrics.layer())("Radar", (it) => {
  it.effect("passes every law, on its own models and the corpus's", () =>
    Effect.gen(function*() {
      for (const options of [{}, { models }]) yield* laws.verifyEffect(options)
    }))

  it.effect("the corpus law holds on Mermaid's three examples", () => laws.verifyCorpusEffect(docs, "radar", 3))

  it("reads axes and curves several to a line, values in order or by axis, and options on one line", () => {
    const { model, problems } = read(
      "radar-beta:\n  title Skills\n  accDescr: two players\n  axis s[\"Speed\"], p, r[\"Range \\\"far\\\"\"]\n" +
        "  curve a[\"Ann\"]{1, 2.5, 3}, b{r: 1, s 2,\n p: 3}\n  max 5, min 0, ticks 4\n  showLegend false\n  graticule polygon"
    )
    expect(problems).toEqual([])
    expect(model).toEqual({
      title: "Skills",
      description: "two players",
      axes: [{ id: "s", label: "Speed" }, { id: "p" }, { id: "r", label: "Range \"far\"" }],
      curves: [{ id: "a", label: "Ann", values: [1, 2.5, 3] }, { id: "b", values: [2, 3, 1] }],
      max: 5,
      min: 0,
      ticks: 4,
      legend: false,
      graticule: "polygon"
    })
  })

  it("refuses a curve by axis that misses an axis, and says what it cannot hold", () => {
    reading.fail("radar-beta\n  axis a, b\n  curve c{a: 1}")
    const { model, problems } = read(
      "---\nconfig:\n  radar:\n    width: 400\n    curveTension: 0.1\n---\nradar-beta\n  axis a, b, c\n" +
        "  curve c{a: 1, b: 2, c: 3, d: 4}\n  ticks 2.5"
    )
    expect([model.width, model.ticks, model.curves[0]?.values]).toEqual([400, 3, [1, 2, 3]])
    expect(Array.map(problems, (p) => [p.code, p.severity])).toEqual([["lossy", "info"], ["lossy", "info"], [
      "lossy",
      "info"
    ]])
  })

  it("writes what the model holds back as Mermaid and config, and refuses what Mermaid cannot read", () => {
    const model: Model = {
      ...three,
      title: "A \"quoted\" title",
      axes: [{ id: "a", label: "A, \"one\"" }, { id: "b" }, { id: "c" }],
      width: 500,
      legend: true,
      ticks: 3,
      max: 1e21,
      graticule: "circle"
    }
    const { text, problems } = write(model)
    expect([problems, String.includes(text, "width: 500")]).toEqual([[], true])
    expect(read(text).model).toEqual(model)
    const refused = write({ ...three, axes: [{ id: "a.b" }, ...three.axes.slice(1)], min: -1 })
    expect(Array.map(refused.problems, (p) => [p.code, p.severity, String.slice(p.message, 0, 64)])).toEqual([
      ["unsupported", "error", "Mermaid reads no -1 in a radar chart"],
      ["unsupported", "error", "Mermaid would not read this back: line 2: does not read: axis a."]
    ])
  })

  it.effect("checks the axes, the scale and each curve's values, a fix where one is safe", () =>
    Effect.gen(function*() {
      const at = (m: Model) =>
        draw(m).pipe(
          Effect.map((d) =>
            Array.filter(d.problems, (p) => String.startsWith(p.code, "radar/") || p.code === "omitted")
          )
        )
      expect(Array.map(yield* at({ axes: [], curves: [] }), (p) => p.code)).toEqual(["radar/empty"])
      expect(Array.map(yield* at({ axes: [{ id: "a" }], curves: [{ id: "x", values: [1] }] }), (p) => p.code)).toEqual([
        "radar/axes"
      ])
      expect(Array.map(yield* at({ ...three, max: 0 }), (p) => [p.code, p.at])).toEqual([["radar/range", "/max"], [
        "radar/range",
        "/curves"
      ]])
      const off = yield* at({ ...three, curves: [{ id: "x", values: [1] }] })
      expect(Array.map(off, (p) => [p.code, p.at, p.fix?.[0]])).toEqual([
        ["omitted", "/curves/x", { op: "replace", path: "/curves/x/values", value: [1, 0, 0] }]
      ])
      const twice = Diagram.problems(Radar, { axes: [{ id: "a" }, { id: "a" }], curves: [] })
      expect(Array.map(twice, (p) => [p.code, p.at])).toEqual([["duplicate-id", "/axes/1"]])
    }))

  it.effect("reads CSV: the header names the axes, each row is a curve", () =>
    Effect.gen(function*() {
      const read = yield* Data.csv(Radar)("player,Speed,Pass rate\nAnn,3,\"1,000\"\n")
      expect(read).toEqual({
        axes: [{ id: "Speed" }, { id: "Pass-rate", label: "Pass rate" }],
        curves: [{ id: "Ann", values: [3, 1000] }]
      })
    }))

  it.effect("draws every input at 390, 768 and 1440 inside the room, every axis named, nothing overlapping", () =>
    Effect.gen(function*() {
      for (const model of models) {
        for (const width of [390, 768, 1440]) {
          const { problems, scene } = yield* draw(model, width)
          expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
          expect(Array.filter(Scene.lint(scene), (p) => p.code !== "small-target")).toEqual([])
          expect(codes(problems)).not.toContain("scrolls")
          for (const axis of model.axes) expect(mark(scene, `axes/${axis.id}#name`)._tag).toBe("Text")
        }
      }
    }))

  it.effect("puts the legend beside the circle, and below it in a narrow room", () =>
    Effect.gen(function*() {
      const first = models[0]
      assertDefined(first)
      const wide = yield* draw(first, 768)
      const narrow = yield* draw(first, 390)
      expect([wide.scene.fit.form, narrow.scene.fit.form]).toEqual(["beside", "below"])
      expect(codes(narrow.problems)).toContain("form-changed")
      expect(box(narrow.scene, "curves/a#swatch").y).toBeGreaterThan(box(narrow.scene, "axes/h#name").y)
    }))

  it.effect("sizes the circle, sets the legend's gap and nudges a name with layout rules", () =>
    Effect.gen(function*() {
      const rules = (...r: NonNullable<NonNullable<Model["layout"]>["rules"]>) =>
        draw({ ...three, layout: { rules: r } })
      expect(box((yield* rules({ _tag: "Size", targets: ["radar"], width: 100 })).scene, "ring.5").width).toBeCloseTo(
        100,
        6
      )
      const plain = (yield* draw(three)).scene
      const gapped = (yield* rules({ _tag: "Gap", from: "radar", to: "legend", axis: "x", min: 40 })).scene
      expect(box(gapped, "curves/x#swatch").x - box(plain, "curves/x#swatch").x).toBeCloseTo(16, 6)
      const nudged = (yield* rules({ _tag: "Nudge", targets: ["axes/a"], dy: 1 })).scene
      expect(box(nudged, "axes/a#name").y - box(plain, "axes/a#name").y).toBeCloseTo(14, 6)
    }))

  it.effect("reports a rule it does not honour and an engine that is not its own", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw({
        ...three,
        layout: { engine: "layered", rules: [{ _tag: "Order", targets: ["a"] }] }
      })
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([
        ["unknown-engine", "/layout/engine"],
        ["unhonored", "/layout/rules/0"]
      ])
    }))

  it.effect("draws each curve's dash in its legend swatch, so a sixth curve in the first's colour reads apart", () =>
    Effect.gen(function*() {
      const curves = globalThis.Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, values: [1, 2, 3] }))
      const { scene } = yield* draw({ ...three, curves })
      const paint = (id: string) => mark(scene, id).paint
      expect(paint("curves/c5#outline")?.dash).toBeDefined()
      expect(paint("curves/c5#swatch")?.dash).toEqual(paint("curves/c5#outline")?.dash)
      expect(paint("curves/c5#swatch")?.stroke).toBe(paint("curves/c0#swatch")?.fill)
      expect(paint("curves/c0#swatch")?.dash).toBeUndefined()
    }))

  it.effect("keeps curve fill wash light enough for overlapping outlines to hold 3:1 contrast (WCAG 1.4.11)", () =>
    Effect.gen(function*() {
      const second = models[2]
      assertDefined(second)
      const { scene } = yield* draw(second, 1440)
      expect(mark(scene, "curves/c1").paint?.opacity).toBeLessThanOrEqual(0.1)
      expect(mark(scene, "curves/c3#outline").paint?.stroke).toBe("categorical.5")
    }))

  it("writes its header with no colon", () => {
    const text = "radar-beta\n" +
      "  axis a\n" +
      "  axis b\n" +
      "  axis c\n" +
      "  curve x{1, 2, 3}\n"
    expect(write(read(text).model).text).toBe(text)
  })
})
