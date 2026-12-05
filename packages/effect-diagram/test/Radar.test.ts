import { describe, expect, it } from "@effect/vitest"
import * as Data from "effect-diagram/Data"
import * as Diagram from "effect-diagram/Diagram"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Radar } from "effect-diagram/types/radar"
import type { Model_ as Model } from "effect-diagram/types/radar"
import { mermaid } from "effect-diagram/types/radar/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import docs from "./corpus/radar-docs.json" with { type: "json" }

const read = (text: string) => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isFailure(r)) throw new Error(JSON.stringify(r.failure.reason))
  return { model: r.success.model as Model, problems: r.success.problems }
}
const examples = docs.map((text, i) => ({ name: `radar #${i}`, text }))
const models = examples.map((e) => read(e.text).model)
const draw = (model: Model, width = 768) =>
  Effect.runSync(Diagram.draw(Radar)(model, { width }).pipe(Effect.provide(Testing.fixedText())))
const codes = (problems: ReadonlyArray<{ readonly code: string }>) => problems.map((p) => p.code)
const mark = (scene: Scene.Scene, id: string) => {
  const m = scene.marks.find((k) => k.id === id)
  if (m === undefined) throw new Error(`no mark ${id}`)
  return m
}
const three: Model = {
  axes: [{ id: "a" }, { id: "b" }, { id: "c" }],
  curves: [{ id: "x", values: [1, 2, 3] }, { id: "y", values: [3, 2, 1] }]
}

describe("Radar", () => {
  it.effect("passes every law, on its own models and the corpus's", () =>
    Effect.gen(function*() {
      for (const options of [{}, { models }]) {
        const results = yield* Testing.laws(Radar, options)
        expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
      }
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's three examples", () =>
    Effect.gen(function*() {
      expect(yield* Testing.corpus(mermaid, examples)).toEqual({ law: "corpus", ok: true, held: 3, total: 3 })
    }))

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
    expect(Result.isFailure(Mermaid.read([mermaid])("radar-beta\n  axis a, b\n  curve c{a: 1}"))).toBe(true)
    const { model, problems } = read(
      "---\nconfig:\n  radar:\n    width: 400\n    curveTension: 0.1\n---\nradar-beta\n  axis a, b, c\n" +
        "  curve c{a: 1, b: 2, c: 3, d: 4}\n  ticks 2.5"
    )
    expect([model.width, model.ticks, model.curves[0]?.values]).toEqual([400, 3, [1, 2, 3]])
    expect(problems.map((p) => [p.code, p.severity])).toEqual([["lossy", "info"], ["lossy", "info"], ["lossy", "info"]])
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
    const { text, problems } = Mermaid.write(mermaid)(model)
    expect([problems, text.includes("width: 500")]).toEqual([[], true])
    expect(read(text).model).toEqual(model)
    const refused = Mermaid.write(mermaid)({ ...three, axes: [{ id: "a.b" }, ...three.axes.slice(1)], min: -1 })
    expect(refused.problems.map((p) => [p.code, p.severity, p.message.slice(0, 32)])).toEqual([
      ["unsupported", "error", "Mermaid's radar reads no id a.b"],
      ["unsupported", "error", "Mermaid's radar reads no -1"],
      ["unsupported", "error", "Mermaid would not read this back"]
    ])
  })

  it("checks the axes, the scale and each curve's values, a fix where one is safe", () => {
    const at = (m: Model) => draw(m).problems.filter((p) => p.code.startsWith("radar/") || p.code === "omitted")
    expect(at({ axes: [], curves: [] }).map((p) => p.code)).toEqual(["radar/empty"])
    expect(at({ axes: [{ id: "a" }], curves: [{ id: "x", values: [1] }] }).map((p) => p.code)).toEqual(["radar/axes"])
    expect(at({ ...three, max: 0 }).map((p) => [p.code, p.at])).toEqual([["radar/range", "/max"], [
      "radar/range",
      "/curves"
    ]])
    const off = at({ ...three, curves: [{ id: "x", values: [1] }] })
    expect(off.map((p) => [p.code, p.at, p.fix?.[0]])).toEqual([
      ["omitted", "/curves/x", { op: "replace", path: "/curves/x/values", value: [1, 0, 0] }]
    ])
    const twice = Diagram.problems(Radar)({ axes: [{ id: "a" }, { id: "a" }], curves: [] })
    expect(twice.map((p) => [p.code, p.at])).toEqual([["duplicate-id", "/axes/1"]])
  })

  it("reads CSV: the header names the axes, each row is a curve", () => {
    const ok = Data.csv(Radar)("player,Speed,Pass rate\nAnn,3,\"1,000\"\n")
    expect(Result.isSuccess(ok) && ok.success).toEqual({
      axes: [{ id: "Speed" }, { id: "Pass-rate", label: "Pass rate" }],
      curves: [{ id: "Ann", values: [3, 1000] }]
    })
  })

  it("draws every input at 390, 768 and 1440 inside the room, every axis named, nothing overlapping", () => {
    for (const model of models) {
      for (const width of [390, 768, 1440]) {
        const { problems, scene } = draw(model, width)
        expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
        expect(Scene.lint(scene).filter((p) => p.code !== "small-target")).toEqual([])
        expect(codes(problems)).not.toContain("scrolls")
        for (const axis of model.axes) expect(mark(scene, `axes/${axis.id}.name`)._tag).toBe("Text")
      }
    }
  })

  it("puts the legend beside the circle, and below it in a narrow room", () => {
    const [wide, narrow] = [draw(models[0]!, 768), draw(models[0]!, 390)]
    expect([wide.scene.fit.form, narrow.scene.fit.form]).toEqual(["beside", "below"])
    expect(codes(narrow.problems)).toContain("form-changed")
    const legend = Scene.bounds([mark(narrow.scene, "curves/a.swatch")])
    expect(legend.y).toBeGreaterThan(Scene.bounds([mark(narrow.scene, "axes/h.name")]).y)
  })

  it("sizes the circle, sets the legend's gap and nudges a name with layout rules", () => {
    const rules = (...r: NonNullable<NonNullable<Model["layout"]>["rules"]>) => draw({ ...three, layout: { rules: r } })
    const ring = (s: Scene.Scene) => Scene.bounds([mark(s, "ring.5")])
    expect(ring(rules({ _tag: "Size", targets: ["radar"], width: 100 }).scene).width).toBeCloseTo(100, 6)
    const plain = draw(three).scene
    const gapped = rules({ _tag: "Gap", from: "radar", to: "legend", axis: "x", min: 40 }).scene
    const x = (s: Scene.Scene) => Scene.bounds([mark(s, "curves/x.swatch")]).x
    expect(x(gapped) - x(plain)).toBeCloseTo(16, 6)
    const name = (s: Scene.Scene) => Scene.bounds([mark(s, "axes/a.name")])
    expect(name(rules({ _tag: "Nudge", targets: ["axes/a"], dy: 1 }).scene).y - name(plain).y).toBeCloseTo(14, 6)
  })

  it("reports a rule it does not honour and an engine that is not its own", () => {
    const { problems } = draw({ ...three, layout: { engine: "layered", rules: [{ _tag: "Order", targets: ["a"] }] } })
    expect(problems.map((p) => [p.code, p.at])).toEqual([
      ["unknown-engine", "/layout/engine"],
      ["unhonored", "/layout/rules/0"]
    ])
  })

  it("draws each curve's dash in its legend swatch, so a sixth curve in the first's colour reads apart", () => {
    const curves = Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, values: [1, 2, 3] }))
    const { scene } = draw({ ...three, curves })
    const paint = (id: string) => mark(scene, id).paint
    expect(paint("curves/c5.outline")?.dash).toBeDefined()
    expect(paint("curves/c5.swatch")?.dash).toEqual(paint("curves/c5.outline")?.dash)
    expect(paint("curves/c5.swatch")?.stroke).toBe(paint("curves/c0.swatch")?.fill)
    expect(paint("curves/c0.swatch")?.dash).toBeUndefined()
  })

  it("keeps curve fill wash light enough for overlapping outlines to hold 3:1 contrast (WCAG 1.4.11)", () => {
    const { scene } = draw(models[2]!, 1440)
    expect(mark(scene, "curves/c1").paint?.opacity).toBeLessThanOrEqual(0.1)
    expect(mark(scene, "curves/c3.outline").paint?.stroke).toBe("categorical.5")
  })
})
