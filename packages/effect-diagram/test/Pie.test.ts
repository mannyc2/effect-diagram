import { describe, expect, it } from "@effect/vitest"
import * as Data from "effect-diagram/Data"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as Mermaid from "effect-diagram/Mermaid"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Pie } from "effect-diagram/types/pie"
import type { Model_ as Model } from "effect-diagram/types/pie"
import { mermaid } from "effect-diagram/types/pie/mermaid"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Engine from "../src/internal/dragStart.ts"
import docs from "./corpus/pie-docs.json" with { type: "json" }
import real from "./corpus/pie-real.json" with { type: "json" }

const read = (text: string) => {
  const r = Mermaid.read([mermaid])(text)
  if (Result.isFailure(r)) throw new Error(JSON.stringify(r.failure.reason))
  return { model: r.success.model as Model, problems: r.success.problems }
}
const examples = [...docs, ...real].map((text, i) => ({ name: `pie #${i}`, text }))
const models = examples.map((e) => read(e.text).model)
const draw = (model: Model, width = 768) =>
  Effect.runSync(Diagram.draw(Pie)(model, { width }).pipe(Effect.provide(Testing.fixedText())))
const codes = (problems: ReadonlyArray<{ readonly code: string }>) => problems.map((p) => p.code)
const mark = (scene: Scene.Scene, id: string) => {
  const m = scene.marks.find((k) => k.id === id)
  if (m === undefined) throw new Error(`no mark ${id}`)
  return m
}
/** A slice's radius: the farthest point of its outline (control points aside) from the pie's centre. */
const radius = (scene: Scene.Scene, id: string) => {
  const m = mark(scene, id)
  const c = scene.points["center"] ?? { x: 0, y: 0 }
  const p = m._tag === "Path" ? m.outline.points : []
  let r = 0
  for (let i = 0; i + 1 < p.length; i += 6) r = Math.max(r, Math.hypot((p[i] ?? 0) - c.x, (p[i + 1] ?? 0) - c.y))
  return r
}

describe("Pie", () => {
  it.effect("passes every law, on its own models and the corpus's", () =>
    Effect.gen(function*() {
      for (const options of [{}, { models }]) {
        const results = yield* Testing.laws(Pie, options)
        expect(results.filter((r) => !r.ok).map((r) => `${r.law}: ${r.message}`)).toEqual([])
      }
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("the corpus law holds on Mermaid's two examples and the two real pies", () =>
    Effect.gen(function*() {
      expect(yield* Testing.corpus(mermaid, examples)).toEqual({ law: "corpus", ok: true, held: 4, total: 4 })
    }))

  it("reads the header, title, showData and slices; a repeated slice keeps its first value", () => {
    const { model, problems } = read(
      "pie showData title Pets adopted\n  \"Dogs\" : 386\n  \"Cats\" : 85.5\n  \"Dogs\" : 1"
    )
    expect(model).toEqual({
      title: "Pets adopted",
      showData: true,
      slices: [{ label: "Dogs", value: 386 }, { label: "Cats", value: 85.5 }]
    })
    expect(codes(problems)).toEqual(["lossy"])
    expect(read("pie\n  accTitle: Pets\n  accDescr: By kind\n  \"a\" : 1").model).toMatchObject({
      title: "Pets",
      description: "By kind"
    })
  })

  it("holds a hole over 0.9 at 0.9 and says so; a negative hole is a whole pie, said too", () => {
    const over = read("---\nconfig:\n  pie:\n    donutHole: 0.95\n---\npie\n  \"a\" : 1\n  \"b\" : 2")
    expect(over.model.ring).toBe(0.9)
    expect(codes(over.problems)).toEqual(["unsupported"])
    const under = read("---\nconfig:\n  pie:\n    donutHole: -0.2\n---\npie\n  \"a\" : 1")
    expect(under.model.ring).toBeUndefined()
    expect(codes(under.problems)).toEqual(["unsupported"])
  })

  it("reports what the model cannot hold, and refuses a negative value", () => {
    const { problems } = read(
      "---\nconfig:\n  pie:\n    highlightSlice: a\n  themeVariables:\n    pie1: '#ff0000'\n---\npie\n  \"a\" : 1"
    )
    expect(problems.map((p) => [p.code, p.severity, p.message])).toEqual([[
      "lossy",
      "info",
      "front matter config is not kept"
    ]])
    expect(Result.isFailure(Mermaid.read([mermaid])("pie\n  \"a\" : -1"))).toBe(true)
  })

  it("writes a ring, the shares' place and the legend's back as config", () => {
    const model: Model = { ring: 0.5, labelAt: 0.6, legend: "bottom", slices: [{ label: "a \"b\"", value: 1 }] }
    const { text } = Mermaid.write(mermaid)(model)
    expect(text).toContain("donutHole: 0.5")
    expect(read(text).model).toEqual(model)
  })

  it("checks a hole past 0.9 and a negative value at their places", () => {
    expect(Diagram.problems(Pie)({ ring: 0.95, slices: [{ label: "a", value: 1 }] }).map((p) => p.at)).toEqual([
      "/ring"
    ])
    const twice = Diagram.problems(Pie)({
      slices: [{ label: "a", value: -1 }, { label: "b", value: 1 }, { label: "b", value: 2 }]
    })
    expect(twice.map((p) => [p.code, p.at])).toEqual([["wrong-value", "/slices/a/value"], [
      "duplicate-id",
      "/slices/2"
    ]])
  })

  it("reads CSV by header", () => {
    const ok = Data.csv(Pie)("label,value\nDogs,386\n\"Cats, indoor\",\"1,085\"\n")
    expect(Result.isSuccess(ok) && ok.success).toEqual({
      slices: [{ label: "Dogs", value: 386 }, { label: "Cats, indoor", value: 1085 }]
    })
  })

  it("draws every input at 390, 768 and 1440 inside the room, with no overlap and nothing outside", () => {
    for (const model of models) {
      for (const width of [390, 768, 1440]) {
        const { problems, scene } = draw(model, width)
        expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
        expect(Scene.lint(scene).filter((p) => p.code !== "small-target")).toEqual([])
        expect(codes(problems)).not.toContain("scrolls")
      }
    }
  })

  it("moves the legend below when it does not fit beside, and says so", () => {
    const model = models[1] as Model
    const narrow = draw(model, 390)
    expect(narrow.scene.fit.form).toBe("below")
    expect(codes(narrow.problems)).toContain("form-changed")
    expect(draw(model, 1440).scene.fit.form).toBe("beside")
  })

  it("puts a share that does not fit its slice in the legend, and says so", () => {
    const { problems, scene } = draw({ slices: [{ label: "big", value: 99 }, { label: "tiny", value: 1 }] })
    expect(codes(problems)).toEqual(["moved-label"])
    expect(scene.marks.some((m) => m.id === "slices/tiny.legend-share")).toBe(true)
    expect(scene.marks.some((m) => m.id === "slices/tiny.share")).toBe(false)
  })

  it("paints each share in the look's colours, never a literal one the paint would take for an author's", () => {
    // Five slices in the palette's first five colours. On blue the look's textOnAccent reads in both schemes; on the
    // other four no text token does, so each share is a swatch of the first that reads in each scheme, named as the
    // paint names its own: the look's text, or black on vermilion, in light, and textOnAccent in dark. They were
    // black in both, a colour the paint took for the author's.
    const slices = ["a", "b", "c", "d", "e"].map((label) => ({ label, value: 20 }))
    const { problems, scene } = draw({ slices })
    const shares = scene.marks.filter((m) => m.id.endsWith(".share"))
    expect([codes(problems), shares.length]).toEqual([[], 5])
    expect(shares.map((m) => [m.paint?.fill, scene.palette[m.paint?.fill ?? ""]])).toEqual([
      ["textOnAccent", { light: "#ffffff", dark: "#03060d" }],
      ["ink-1a202803060d", { light: "#1a2028", dark: "#03060d" }],
      ["ink-1a202803060d", { light: "#1a2028", dark: "#03060d" }],
      ["ink-00000003060d", { light: "#000000", dark: "#03060d" }],
      ["ink-1a202803060d", { light: "#1a2028", dark: "#03060d" }]
    ])
  })

  it("labels a pie past eight slices at its slices, with leaders, and draws no legend", () => {
    const slices = Array.from({ length: 10 }, (_, i) => ({ label: `part ${i}`, value: 10 - i }))
    for (const width of [390, 1440]) {
      const { problems, scene } = draw({ slices }, width)
      expect(problems).toEqual([])
      for (const s of slices) {
        expect(mark(scene, `slices/${s.label}.leader`).role).toBe("decoration")
        expect(mark(scene, `slices/${s.label}.name`)._tag).toBe("Text")
      }
      expect(scene.marks.filter((m) => m.role === "legend")).toEqual([])
    }
  })

  it("sizes the pie and a slice with Size rules, pulls a slice with Nudge, and sets gaps with Gap", () => {
    const slices = [{ label: "a", value: 3 }, { label: "b", value: 2 }]
    const plain = draw({ slices }).scene
    const rules = (...r: NonNullable<NonNullable<Model["layout"]>["rules"]>) => draw({ slices, layout: { rules: r } })
    const sized = rules({ _tag: "Size", targets: ["pie"], width: 160 }).scene
    expect(2 * radius(sized, "slices/a")).toBeCloseTo(160, 6)
    expect(2 * radius(plain, "slices/a")).not.toBeCloseTo(160, 0)
    const grown = rules({ _tag: "Size", targets: ["pie"], width: 160 }, { _tag: "Size", targets: ["b"], width: 200 })
    expect(2 * radius(grown.scene, "slices/b")).toBeCloseTo(200, 6)
    // A pie's wedge starts at its tip: pulled 1 em (14 px) from the centre along its bisector.
    const pulled = rules({ _tag: "Nudge", targets: ["a"], dx: 1 }).scene
    const tip = mark(pulled, "slices/a")
    const c = pulled.points["center"] ?? { x: 0, y: 0 }
    const p = tip._tag === "Path" ? tip.outline.points : []
    expect(Math.hypot((p[0] ?? 0) - c.x, (p[1] ?? 0) - c.y)).toBeCloseTo(14, 6)
    const gapped = rules({ _tag: "Gap", from: "pie", to: "legend", axis: "x", min: 80 }).scene
    expect(Scene.bounds([mark(gapped, "slices/a.swatch")]).x - Scene.bounds([mark(plain, "slices/a.swatch")]).x)
      .toBeCloseTo(80 - 32, 0)
  })

  it("reports a rule it does not honour, and an engine it does not have", () => {
    const { problems } = draw({
      slices: [{ label: "a", value: 1 }],
      layout: { engine: "layered", rules: [{ _tag: "Pin", part: "slices/a", x: 0, y: 0 }] }
    })
    expect(problems.map((p) => [p.code, p.at])).toEqual([
      ["unknown-engine", "/layout/engine"],
      ["unhonored", "/layout/rules/0"]
    ])
  })
  it("says a rule it honours that names no slice nor the pie", () => {
    const model = read("pie\n  \"Dogs\" : 3\n  \"Cats\" : 2").model
    const rules = [
      { _tag: "Nudge", targets: ["Birds"], dx: 1 },
      { _tag: "Size", targets: ["pie"], width: 200 },
      { _tag: "Order", targets: { ids: ["Fish"] } }
    ] as const
    const { problems } = Effect.runSync(
      Diagram.draw(Pie)(model, { width: 768, layout: { rules } }).pipe(Effect.provide(Testing.fixedText()))
    )
    expect(problems.filter((p) => p.at.startsWith("/layout/rules")).map((p) => [p.code, p.at])).toEqual([
      ["unmet", "/layout/rules/0"],
      ["unmet", "/layout/rules/2"]
    ])
  })

  it("never writes a slice that is there as 0%: one decimal under 1%, <0.1% under 0.05%", () => {
    const { scene } = draw({
      slices: [{ label: "a", value: 99_556 }, { label: "b", value: 400 }, { label: "c", value: 40 }, {
        label: "d",
        value: 4
      }, { label: "e", value: 0 }]
    })
    const words = (id: string) => {
      const m = mark(scene, id)
      return m._tag === "Text" ? m.lines.join(" ") : ""
    }
    expect(["b", "c", "d"].map((s) => words(`slices/${s}.legend-share`))).toEqual(["0.4%", "<0.1%", "<0.1%"])
    expect(words("slices/e.legend-share")).toBe("0%")
  })

  it.effect("drags a slice's value: the drag solves it under the pointer, and a drop sets it", () =>
    Effect.scoped(Effect.gen(function*() {
      const settle = (n: number) =>
        Effect.gen(function*() {
          for (let i = 0; i < n; i++) yield* Effect.yieldNow
        })
      const model: Model = { slices: [{ label: "a", value: 30 }, { label: "b", value: 70 }] }
      const { scene } = yield* Diagram.draw(Pie)(model, { width: 768 })
      const part = { collection: "slices", id: "a" }
      const value = Drag.generate(Pie)(model, scene, part).value
      expect(value).toBeDefined()
      expect(Drag.reach(value!).map((c) => [c.gesture, c.patch])).toEqual([
        ["value", [{ op: "replace", path: "/slices/a/value", value: 27 }]],
        ["value", [{ op: "replace", path: "/slices/a/value", value: 33 }]]
      ])
      // Grabbed at the middle of its box and pulled down and left, round the pie: the slice takes more of it.
      const b = Scene.bounds([scene.marks.find((k) => k.id === "slices/a")!])
      const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
      const session = yield* Engine.start(Pie, model, scene, part, at)
      for (let k = 1; k <= 12; k++) {
        yield* session.move({ x: at.x - 6 * k, y: at.y + 8 * k })
        yield* settle(60)
      }
      const dropped = yield* session.drop
      const set = dropped?.patch[0]
      expect([dropped?.gesture, set?.path]).toEqual(["value", "/slices/a/value"])
      expect(set !== undefined && "value" in set && typeof set.value === "number" && set.value > 30).toBe(true)
      // Pulled up and left, far past where the slice ends: it shrinks and stops at a value the Schema takes (0 or
      // more), where the solve would go on below 0; the drop is that value, not nothing.
      const back = yield* Engine.start(Pie, model, scene, part, at)
      for (let k = 1; k <= 30; k++) {
        yield* back.move({ x: at.x - 8 * k, y: at.y - 8 * k })
        yield* settle(60)
      }
      const shrunk = (yield* back.drop)?.patch[0]
      expect(shrunk !== undefined && "value" in shrunk && typeof shrunk.value === "number").toBe(true)
      const v = shrunk !== undefined && "value" in shrunk ? Number(shrunk.value) : NaN
      expect(v >= 0 && v < 30, `${v}`).toBe(true)
      // A value near the top of the doubles keeps its states finite: no hundredths to round to there.
      const huge: Model = { slices: [{ label: "a", value: 1e307 }, { label: "b", value: 1 }] }
      const hugeScene = (yield* Diagram.draw(Pie)(huge, { width: 768 })).scene
      const nudges = Drag.reach(Drag.generate(Pie)(huge, hugeScene, part).value!)
      expect(nudges.flatMap((c) => c.patch.map((o) => ("value" in o ? Number.isFinite(o.value) : false))))
        .toEqual([true, true])
    })).pipe(Effect.provide(Testing.fixedText())))
})
