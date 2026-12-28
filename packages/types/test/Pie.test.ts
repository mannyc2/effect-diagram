import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Data from "@effect-diagram/doc/Data"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Testing from "@effect-diagram/testing/testing/text"
import { Pie } from "@effect-diagram/types/types/pie"
import { mermaid } from "@effect-diagram/types/types/pie/mermaid"
import { expect, layer } from "@effect/vitest"
import { assertDefined } from "@effect/vitest/utils"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as String from "effect/String"
import docs from "../../effect-diagram/test/corpus/pie-docs.json" with { type: "json" }
import real from "../../effect-diagram/test/corpus/pie-real.json" with { type: "json" }
import { isPath, isText } from "./tags.ts"
import * as TestDiagram from "./TestDiagram.ts"

const td = new TestDiagram.Asserts(Pie, mermaid)
const reading = td.reading()
const read = reading.succeed
const write = td.writing().succeed
const draw = (model: Pie, width = 768) => td.drawing().succeedEffect(model, { width })
const laws = td.laws()
const { box, codes, mark } = TestDiagram.Asserts
const corpus = [...docs, ...real]
const models = Array.map(corpus, (text) => read(text).model)
/** A slice's radius: the farthest point of its outline (control points aside) from the pie's centre. */
const radius = (scene: Scene.Scene, id: string) => {
  const m = mark(scene, id)
  const c = scene.points["center"] ?? { x: 0, y: 0 }
  const p = isPath(m) ? m.outline.contours[0]?.points ?? [] : []
  let r = 0
  for (let i = 0; i + 1 < p.length; i += 6) r = Math.max(r, Math.hypot((p[i] ?? 0) - c.x, (p[i + 1] ?? 0) - c.y))
  return r
}

layer(Testing.TestTextMetrics.layer())("Pie", (it) => {
  it.effect("passes every law, on its own models and the corpus's", () =>
    Effect.gen(function*() {
      for (const options of [{}, { models }]) yield* laws.verifyEffect(options)
    }))

  it.effect(
    "the corpus law holds on Mermaid's two examples and the two real pies",
    () => laws.verifyCorpusEffect(corpus, "pie", 4)
  )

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

  it.effect("a slice under 0, drawn as none, takes nothing from the whole", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ slices: [{ label: "a", value: -1 }, { label: "b", value: 5 }] })
      const shares = Array.filter(scene.marks, (m) => isText(m) && String.endsWith(m.id, "#legend-share"))
      expect(Array.map(shares, (m) => (isText(m) ? m.lines : []))).toEqual([["0%"], ["100%"]])
    }))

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
    expect(Array.map(problems, (p) => [p.code, p.severity, p.message])).toEqual([[
      "lossy",
      "info",
      "front matter config is not kept"
    ]])
    reading.fail("pie\n  \"a\" : -1")
  })

  it("writes a ring, the shares' place and the legend's back as config", () => {
    const model: Pie = { ring: 0.5, labelAt: 0.6, legend: "bottom", slices: [{ label: "a \"b\"", value: 1 }] }
    const { text } = write(model)
    expect(text).toContain("donutHole: 0.5")
    expect(read(text).model).toEqual(model)
  })

  it("checks a hole past 0.9 and a negative value at their places", () => {
    expect(Array.map(Diagram.problems(Pie, { ring: 0.95, slices: [{ label: "a", value: 1 }] }), (p) => p.at)).toEqual([
      "/ring"
    ])
    const twice = Diagram.problems(Pie, {
      slices: [{ label: "a", value: -1 }, { label: "b", value: 1 }, { label: "b", value: 2 }]
    })
    expect(Array.map(twice, (p) => [p.code, p.at])).toEqual([["wrong-value", "/slices/a/value"], [
      "duplicate-id",
      "/slices/2"
    ]])
  })

  it.effect("reads CSV by header", () =>
    Effect.gen(function*() {
      const read = yield* Data.csv(Pie)("label,value\nDogs,386\n\"Cats, indoor\",\"1,085\"\n")
      expect(read).toEqual({
        slices: [{ label: "Dogs", value: 386 }, { label: "Cats, indoor", value: 1085 }]
      })
    }))

  it.effect("draws every input at 390, 768 and 1440 inside the room, with no overlap and nothing outside", () =>
    Effect.gen(function*() {
      for (const model of models) {
        for (const width of [390, 768, 1440]) {
          const { problems, scene } = yield* draw(model, width)
          expect(scene.width * scene.fit.scale).toBeLessThanOrEqual(width)
          expect(Array.filter(Scene.lint(scene), (p) => p.code !== "small-target")).toEqual([])
          expect(codes(problems)).not.toContain("scrolls")
        }
      }
    }))

  it.effect("moves the legend below when it does not fit beside, and says so", () =>
    Effect.gen(function*() {
      const model = models[1]
      assertDefined(model)
      const narrow = yield* draw(model, 390)
      expect(narrow.scene.fit.form).toBe("below")
      expect(codes(narrow.problems)).toContain("form-changed")
      expect((yield* draw(model, 1440)).scene.fit.form).toBe("beside")
    }))

  it.effect("puts a share that does not fit its slice in the legend, and says so", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({ slices: [{ label: "big", value: 99 }, { label: "tiny", value: 1 }] })
      expect(codes(problems)).toEqual(["moved-label"])
      expect(Array.some(scene.marks, (m) => m.id === "slices/tiny#legend-share")).toBe(true)
      expect(Array.some(scene.marks, (m) => m.id === "slices/tiny#share")).toBe(false)
    }))

  it.effect("paints each share in the look's colours, never a literal one the paint would take for an author's", () =>
    Effect.gen(function*() {
      // Five slices in the palette's first five colours. On blue the look's textOnAccent reads in both schemes; on the
      // other four no text token does, so each share is a swatch of the first that reads in each scheme, named as the
      // paint names its own: the look's text, or black on vermilion, in light, and textOnAccent in dark. They were
      // black in both, a colour the paint took for the author's.
      const slices = Array.map(["a", "b", "c", "d", "e"], (label) => ({ label, value: 20 }))
      const { problems, scene } = yield* draw({ slices })
      const shares = Array.filter(scene.marks, (m) => String.endsWith(m.id, "#share"))
      expect([codes(problems), shares.length]).toEqual([[], 5])
      expect(Array.map(shares, (m) => [m.paint?.fill, scene.palette[m.paint?.fill ?? ""]])).toEqual([
        ["textOnAccent", { light: "#ffffff", dark: "#03060d" }],
        ["ink-1a202803060d", { light: "#1a2028", dark: "#03060d" }],
        ["ink-1a202803060d", { light: "#1a2028", dark: "#03060d" }],
        ["ink-00000003060d", { light: "#000000", dark: "#03060d" }],
        ["ink-1a202803060d", { light: "#1a2028", dark: "#03060d" }]
      ])
    }))

  it.effect("labels a pie past eight slices at its slices, with leaders, and draws no legend", () =>
    Effect.gen(function*() {
      const slices = globalThis.Array.from({ length: 10 }, (_, i) => ({ label: `part ${i}`, value: 10 - i }))
      for (const width of [390, 1440]) {
        const { problems, scene } = yield* draw({ slices }, width)
        expect(problems).toEqual([])
        for (const s of slices) {
          expect(mark(scene, `slices/${s.label}#leader`).role).toBe("decoration")
          expect(mark(scene, `slices/${s.label}#name`)._tag).toBe("Text")
        }
        expect(Array.filter(scene.marks, (m) => m.role === "legend")).toEqual([])
      }
    }))

  it.effect("sizes the pie and a slice with Size rules, pulls a slice with Nudge, and sets gaps with Gap", () =>
    Effect.gen(function*() {
      const slices = [{ label: "a", value: 3 }, { label: "b", value: 2 }]
      const plain = (yield* draw({ slices })).scene
      const rules = (...r: NonNullable<NonNullable<Pie["layout"]>["rules"]>) => draw({ slices, layout: { rules: r } })
      const sized = (yield* rules({ _tag: "Size", targets: ["pie"], width: 160 })).scene
      expect(2 * radius(sized, "slices/a")).toBeCloseTo(160, 6)
      expect(2 * radius(plain, "slices/a")).not.toBeCloseTo(160, 0)
      const grown = yield* rules(
        { _tag: "Size", targets: ["pie"], width: 160 },
        { _tag: "Size", targets: ["b"], width: 200 }
      )
      expect(2 * radius(grown.scene, "slices/b")).toBeCloseTo(200, 6)
      // A pie's wedge starts at its tip: pulled 1 em (14 px) from the centre along its bisector.
      const pulled = (yield* rules({ _tag: "Nudge", targets: ["a"], dx: 1 })).scene
      const tip = mark(pulled, "slices/a")
      const c = pulled.points["center"] ?? { x: 0, y: 0 }
      const p = isPath(tip) ? tip.outline.contours[0]?.points ?? [] : []
      expect(Math.hypot((p[0] ?? 0) - c.x, (p[1] ?? 0) - c.y)).toBeCloseTo(14, 6)
      const gapped = (yield* rules({ _tag: "Gap", from: "pie", to: "legend", axis: "x", min: 80 })).scene
      expect(box(gapped, "slices/a#swatch").x - box(plain, "slices/a#swatch").x).toBeCloseTo(80 - 32, 0)
      // Two gaps between the same two are both kept: the larger holds, whichever is written first.
      const both = (yield* rules(
        { _tag: "Gap", from: "pie", to: "legend", axis: "x", min: 40 },
        { _tag: "Gap", from: "pie", to: "legend", axis: "x", min: 80 }
      )).scene
      expect(box(both, "slices/a#swatch").x).toBeCloseTo(box(gapped, "slices/a#swatch").x, 6)
    }))
})

layer(Testing.TestTextMetrics.layer())("Pie", (it) => {
  it.effect("reports a rule it does not honour, and an engine it does not have", () =>
    Effect.gen(function*() {
      const { problems } = yield* draw({
        slices: [{ label: "a", value: 1 }],
        layout: { engine: "layered", rules: [{ _tag: "Pin", part: "slices/a", x: 0, y: 0 }] }
      })
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([
        ["unknown-engine", "/layout/engine"],
        ["unhonored", "/layout/rules/0"]
      ])
    }))

  it.effect("says a rule it honours that names no slice nor the pie", () =>
    Effect.gen(function*() {
      const model = read("pie\n  \"Dogs\" : 3\n  \"Cats\" : 2").model
      const rules = [
        { _tag: "Nudge", targets: ["Birds"], dx: 1 },
        { _tag: "Size", targets: ["pie"], width: 200 },
        { _tag: "Order", targets: { ids: ["Fish"] } }
      ] as const
      const { problems } = yield* td.drawing().succeedEffect(model, { width: 768, layout: { rules } })
      expect(Array.map(Array.filter(problems, (p) => String.startsWith(p.at, "/layout/rules")), (p) => [p.code, p.at]))
        .toEqual([
          ["unmet", "/layout/rules/0"],
          ["unmet", "/layout/rules/2"]
        ])
    }))

  it.effect("says which of a rule's names is no slice, with the nearest there is", () =>
    Effect.gen(function*() {
      const model = read("pie\n  \"Dogs\" : 3\n  \"Cats\" : 2").model
      const rules = [{ _tag: "Nudge", targets: ["Dogs", "Cat"], dx: 1 }, {
        _tag: "Nudge",
        targets: ["pie", "slices/Cats"],
        dx: 1
      }] as const
      const { problems } = yield* td.drawing().succeedEffect(model, { width: 768, layout: { rules } })
      expect(Array.map(problems, (p) => [p.at, p.message])).toEqual([
        ["/layout/rules/0", "the Nudge rule names Cat (did you mean Cats?): no part here"]
      ])
    }))

  it.effect("says a rule held short for the slices it names beside the name that is no slice", () =>
    Effect.gen(function*() {
      const model = read("pie\n  \"Dogs\" : 3\n  \"Cats\" : 2").model
      const rules = [{ _tag: "Nudge", targets: ["Dogs", "Cat"], dx: 80 }] as const
      const { problems } = yield* td.drawing().succeedEffect(model, { width: 768, layout: { rules } })
      const at = "/layout/rules/0"
      // A nudge goes up to 50 either way. The fix takes away the rule that is not kept, and stays with that problem.
      expect(Array.filter(problems, (p) => p.at === at)).toEqual([
        {
          code: "dangling-ref",
          severity: "warning",
          at,
          message: "the Nudge rule names Cat (did you mean Cats?): no part here"
        },
        {
          code: "unmet",
          severity: "warning",
          at,
          message: "the Nudge rule is not met: 80 is held to 50",
          fix: [{ op: "remove", path: at }]
        }
      ])
    }))

  it.effect("never writes a slice that is there as 0%: one decimal under 1%, <0.1% under 0.05%", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({
        slices: [{ label: "a", value: 99_556 }, { label: "b", value: 400 }, { label: "c", value: 40 }, {
          label: "d",
          value: 4
        }, { label: "e", value: 0 }]
      })
      const words = (id: string) => {
        const m = mark(scene, id)
        return isText(m) ? Array.join(m.lines, " ") : ""
      }
      expect(Array.map(["b", "c", "d"], (s) => words(`slices/${s}#legend-share`))).toEqual(["0.4%", "<0.1%", "<0.1%"])
      expect(words("slices/e#legend-share")).toBe("0%")
    }))

  it.effect("drags a slice's value: the drag solves it under the pointer, and a drop sets it", () =>
    Effect.gen(function*() {
      const model: Pie = { slices: [{ label: "a", value: 30 }, { label: "b", value: 70 }] }
      const { scene } = yield* draw(model, 768)
      const part = { collection: "slices", id: "a" }
      const value = DragTarget.generate(Pie, model, scene, part).value
      assertDefined(value)
      expect(Array.map(Drag.reach(value), (c) => [c.gesture, c.patch])).toEqual([
        ["value", [{ op: "replace", path: "/slices/a/value", value: 27 }]],
        ["value", [{ op: "replace", path: "/slices/a/value", value: 33 }]]
      ])
      // Grabbed at the middle of its box and pulled down and left, round the pie: the slice takes more of it.
      const b = box(scene, "slices/a")
      const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
      /** The value a drop sets, the slice pressed at `at` and moved by `step` `n` times, every render landed. */
      const dropped = (step: Scene.Point, n: number) =>
        Effect.scoped(Effect.gen(function*() {
          const session = yield* Drag.start(DragTarget.make(Pie), {
            state: model,
            scene,
            part: "slices/a",
            pointer: Drag.sample(at, 0, 0)
          })
          for (let k = 1; k <= n; k++) {
            yield* session.move(Drag.sample({ x: at.x + step.x * k, y: at.y + step.y * k }, k, 16 * k))
            yield* session.awaitSettled
          }
          return Option.map(yield* session.drop, (choice) => {
            const set = choice.patch[0]
            return {
              gesture: choice.gesture,
              path: set?.path,
              value: set !== undefined && "value" in set && typeof set.value === "number" ? set.value : NaN
            }
          })
        }))
      const more = Option.getOrThrow(yield* dropped({ x: -6, y: 8 }, 12))
      expect([more.gesture, more.path]).toEqual(["value", "/slices/a/value"])
      expect(more.value > 30, `${more.value}`).toBe(true)
      // Pulled up and left, far past where the slice ends: it shrinks and stops at a value the Schema takes (0 or
      // more), where the solve would go on below 0; the drop is that value, not nothing.
      const less = Option.getOrThrow(yield* dropped({ x: -8, y: -8 }, 30))
      expect(less.value >= 0 && less.value < 30, `${less.value}`).toBe(true)
      // A value near the top of the doubles keeps its states finite: no hundredths to round to there.
      const huge: Pie = { slices: [{ label: "a", value: 1e307 }, { label: "b", value: 1 }] }
      const hugeScene = (yield* draw(huge, 768)).scene
      const hugeValue = DragTarget.generate(Pie, huge, hugeScene, part).value
      assertDefined(hugeValue)
      const nudges = Drag.reach(hugeValue)
      expect(Array.flatMap(nudges, (c) => Array.map(c.patch, (o) => ("value" in o ? Number.isFinite(o.value) : false))))
        .toEqual([true, true])
    }))

  it.effect("a slice pulled far past the pie stops under 100 times what the slices come to", () =>
    Effect.gen(function*() {
      // The slices come to 30 + 70 = 100, so a drag sets one to 100 × 100 = 10,000 at most: 10,000 of 10,070 is 99.3%
      // of the pie. The Schema takes any value from 0 up, so it is the drag's target that refuses one past that.
      const model: Pie = { slices: [{ label: "a", value: 30 }, { label: "b", value: 70 }] }
      const { scene } = yield* draw(model, 768)
      const target = DragTarget.make(Pie)
      const set = (value: number): Diagram.Choice => ({
        key: `value:${value}`,
        gesture: "value",
        label: `Set a to ${value}`,
        patch: [{ op: "replace", path: "/slices/a/value", value }],
        layout: []
      })
      expect(Option.map(target.apply(model, set(10_000)), (m) => m.slices[0]?.value)).toEqual(Option.some(10_000))
      expect(target.apply(model, set(10_000.01))).toEqual(Option.none())
      expect(Diagram.problems(Pie, { slices: [{ label: "a", value: 10_000.01 }, { label: "b", value: 70 }] })).toEqual(
        []
      )
      // Pulled down and left as the test above pulls it, five times as far: 600 px, where the pie is 2 × 120 px across.
      // The pointer is past where any value puts the slice. The solve went on after it, to 18,973,338,761.78; now
      // the step that passes 10,000 is refused, and the slice keeps the value it had (295.8).
      const b = box(scene, "slices/a")
      const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
      const session = yield* Drag.start(target, {
        state: model,
        scene,
        part: "slices/a",
        pointer: Drag.sample(at, 0, 0)
      })
      for (let k = 1; k <= 60; k++) {
        yield* session.move(Drag.sample({ x: at.x - 6 * k, y: at.y + 8 * k }, k, 16 * k))
        yield* session.awaitSettled
      }
      const landed = Option.flatMap(yield* session.drop, (choice) => target.apply(model, choice))
      const value = Option.getOrThrow(landed).slices[0]?.value ?? NaN
      expect(value > 30 && value <= 10_000, `${value}`).toBe(true)
    }).pipe(Effect.scoped))
})
