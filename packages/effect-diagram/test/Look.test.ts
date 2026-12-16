/** Look: the four looks audit clean, derive and tint keep contrast, merge and combine, affects, the styler, the codec. */
import { describe, expect, it } from "@effect/vitest"
import * as Color from "effect-diagram/Color"
import * as Diagram from "effect-diagram/Diagram"
import * as Look from "effect-diagram/Look"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import { GitGraph, type Model_ as GitGraphModel } from "effect-diagram/types/gitgraph"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Palettes from "../../scene/src/internal/look/palettes.ts"
import { example, Toy } from "./toy.ts"

const looks = [Look.standard, Look.print, Look.contrast, Look.mermaid]

const decodeLook = Schema.decodeEffect(Look.Schema)

describe("the four looks", () => {
  it("audit to nothing, and pass the contrast law with every CSS colour name tinted", () => {
    for (const look of looks) {
      expect(Look.audit(look), look.name).toEqual([])
      expect(Testing.contrast(look), look.name).toEqual({ law: "contrast", ok: true })
    }
  })

  it.effect("decode with the codec", () =>
    Effect.gen(function*() {
      for (const look of looks) expect((yield* decodeLook(look)).name).toBe(look.name)
    }))

  it("the contrast law fails a look whose text does not read", () => {
    const grey = Look.merge(Look.standard, { light: { text: "#cccccc" } })
    const result = Testing.contrast(grey)
    expect(result.ok).toBe(false)
    expect(Look.audit(grey)[0]).toMatchObject({ code: "low-contrast", at: "/light/text", expected: 4.5 })
    const fix = Look.audit(grey)[0]?.fix?.[0]
    expect(fix).toMatchObject({ op: "replace", path: "/light/text" })
  })
})

describe("Look.audit", () => {
  it("reports the text floor, unknown shapes and colours, each with what it expected or a fix", () => {
    const look = Look.merge(Look.standard, {
      metrics: { minText: 9 },
      rules: [{ when: { role: "node" }, set: { shape: "blob", fill: "acent" } }]
    })
    const found = Look.audit(look)
    expect(Option.getOrUndefined(Array.findFirst(found, (p) => p.at === "/metrics/minText"))?.fix).toEqual([
      { op: "replace", path: "/metrics/minText", value: 12 }
    ])
    expect(Option.getOrUndefined(Array.findFirst(found, (p) => p.code === "unknown-shape"))).toMatchObject({
      at: "/rules/0/set/shape"
    })
    expect(Option.getOrUndefined(Array.findFirst(found, (p) => p.code === "wrong-value"))).toMatchObject({
      severity: "error",
      fix: [expect.objectContaining({ value: "accent" })]
    })
    const badColor = Look.audit(Look.merge(Look.standard, { light: { text: "not-a-colour" } }))
    expect(badColor[0]).toMatchObject({ code: "wrong-value", severity: "error", at: "/light/text" })
  })

  it("puts a type's own problems and fixes under /types/<type>", () => {
    const look: Look.Look = { ...Look.standard, types: { gantt: { light: { text2: "#dddddd" } } } }
    const found = Look.audit(look)
    expect(found.length).toBeGreaterThan(0)
    for (const p of found) {
      expect(String.startsWith(p.at, "/types/gantt/light/text2")).toBe(true)
      for (const op of p.fix ?? []) expect(op.path).toBe("/types/gantt/light/text2")
    }
  })
})

describe("Look.derive and Look.tint", () => {
  it("derives a look that audits clean from any brand colour, on light and dark", () => {
    for (const accent of ["#e11d48", "#16a34a", "#f59e0b", "#7c3aed", "#0ea5e9", "#777777", "#ffff00"]) {
      const look = Look.derive({ accent })
      expect(Look.audit(look), accent).toEqual([])
      expect(look.name).toBe("derived")
      expect(look.dark).toBeDefined()
    }
    expect(Look.audit(Look.derive({ accent: "#3366ff", background: "#101418", name: "night" }))).toEqual([])
  })

  it("tints an author's colour to a wash per scheme; a colour that does not read gets subtle and an error", () => {
    const purple = Look.tint(Look.standard, "Purple")
    expect(purple.problems).toEqual([])
    expect(purple.swatch.light).toMatch(/^#[0-9a-f]{6}$/)
    expect(purple.swatch.dark).toMatch(/^#[0-9a-f]{6}$/)
    expect(Look.tint(Look.standard, "Purple")).toBe(purple)
    const bad = Look.tint(Look.standard, "not-a-colour")
    expect(bad.swatch.light).toBe(Look.standard.light.subtle)
    expect(bad.problems[0]).toMatchObject({ code: "wrong-value", severity: "error" })
  })
})

describe("merging", () => {
  it("merges overrides left to right, one level deep, rules concatenated", () => {
    const rule: Look.Rule = { when: { role: "edge" }, set: { stroke: "accent" } }
    const look = Look.merge(Look.standard, { light: { accent: "#ff0000" }, rules: [rule] }, { rules: [rule] })
    expect(look.light.accent).toBe("#ff0000")
    expect(look.light.text).toBe(Look.standard.light.text)
    expect(look.rules).toHaveLength(2)
    expect(look.dark?.accent).toBe(Look.standard.dark?.accent)
  })

  it("combines overrides associatively", () => {
    const a: Look.Override = {
      metrics: { stroke: { edge: 2 } },
      rules: [{ when: { role: "node" }, set: { fill: "a" } }]
    }
    const b: Look.Override = { metrics: { stroke: { border: 2 }, minText: 13 }, light: { accent: "#123456" } }
    const c: Look.Override = {
      metrics: { stroke: { edge: 3 } },
      rules: [{ when: { role: "edge" }, set: { fill: "c" } }]
    }
    const { combine } = Look.CombinerOverride
    expect(combine(combine(a, b), c)).toEqual(combine(a, combine(b, c)))
    expect(combine(a, c).metrics?.stroke).toEqual({ edge: 3 })
  })

  it("says which half a change touched", () => {
    const shaped = Look.merge(Look.standard, { shapes: { tri: { path: "M0 0L1 0L0 1Z" } } })
    expect(Look.affects(Look.standard, shaped)).toBe("redraw")
    expect(Look.affects(Look.standard, Look.contrast)).toBe("layout")
    expect(Look.affects(Look.standard, { ...Look.standard })).toBe("none")
    // A type reads the palette as it draws (pie's rims by contrast with the canvas), so new colours redraw.
    expect(Look.affects(Look.standard, Look.merge(Look.standard, { light: { accent: "#000000" } }))).toBe("redraw")
    expect(Look.affects(Look.standard, Look.merge(Look.standard, { dark: { canvas: "#000000" } }))).toBe("redraw")
    const glow = { _tag: "Glow", blur: 2, color: "danger" } as const
    expect(Look.affects(Look.standard, Look.merge(Look.standard, { defs: { effects: { glow } } }))).toBe("paint")
    const reorderedA: Look.Look = { ...Look.standard, types: { a: { name: "x" }, b: { name: "y" } } }
    const reorderedB: Look.Look = { ...Look.standard, types: { b: { name: "y" }, a: { name: "x" } } }
    expect(Look.affects(reorderedA, reorderedB)).toBe("none")
    expect(
      Look.affects(Look.standard, Look.merge(Look.standard, { light: { dash: { reply: "2 2", deadEnd: "4 3" } } }))
    )
      .toBe("redraw")
    expect(
      Look.affects(
        Look.standard,
        Look.merge(Look.standard, { rules: [{ when: { role: "node" }, set: { fill: "red" } }] })
      )
    ).toBe("redraw")
    expect(
      Look.affects(
        Look.standard,
        Look.merge(Look.standard, { metrics: { mono: { src: "data:font/woff2;base64,AA" } } })
      )
    ).toBe("redraw")
    expect(
      Look.affects(
        Look.standard,
        Look.merge(Look.standard, { rules: [{ when: { role: "node" }, set: { shape: "box" } }] })
      )
    ).toBe("layout")
  })

  it("handles light-on-light derive, invalid inputs, audit details, merge monoid-action, and color edge cases", () => {
    expect(Look.audit(Look.derive({ accent: "#ffffff", background: "#e0e0e0" }))).toEqual([])
    expect(Look.audit(Look.derive({ accent: "not-a-color", background: "nope" }))).toEqual([])
    // Invalid background blamed once on canvas, not on every foreground token.
    const badBg = Look.audit(Look.merge(Look.standard, { light: { canvas: "bad" } }))
    expect(Array.map(Array.filter(badBg, (p) => p.code === "wrong-value"), (p) => p.at)).toEqual(["/light/canvas"])
    // Shapes are not valid line markers, font/mono sizes honor floor, far/non-color guesses omitted.
    const badLook = Look.merge(Look.standard, {
      metrics: { font: { size: 9 }, mono: { size: 10 } },
      rules: [
        { when: { role: "edge" }, set: { head: "stadium" } },
        { when: { role: "node" }, set: { fill: "dosh" } },
        { when: { role: "node" }, set: { fill: "zzzzzzzzzz" } }
      ],
      types: {
        a: { rules: [{ when: { role: "node" }, set: { fill: "categorical." } }] },
        b: { rules: [{ when: { role: "node" }, set: { fill: "categorical.0.extra" } }] }
      }
    })
    const probs = Look.audit(badLook)
    expect(Array.some(probs, (p) => p.code === "unknown-marker" && p.at === "/rules/0/set/head")).toBe(true)
    expect(Option.getOrUndefined(Array.findFirst(probs, (p) => p.at === "/rules/1/set/fill"))?.fix).toBeUndefined()
    expect(Option.getOrUndefined(Array.findFirst(probs, (p) => p.at === "/rules/2/set/fill"))?.fix).toBeUndefined()
    expect(Array.some(probs, (p) => p.code === "small-text" && p.at === "/metrics/font/size")).toBe(true)
    expect(Array.some(probs, (p) => p.code === "small-text" && p.at === "/metrics/mono/size")).toBe(true)
    expect(Array.some(probs, (p) => p.code === "wrong-value" && p.at === "/types/a/rules/0/set/fill")).toBe(true)
    expect(Array.some(probs, (p) => p.code === "wrong-value" && p.at === "/types/b/rules/0/set/fill")).toBe(true)
    expect(Palettes.colorOf(Look.standard.light, "categorical.")).toBeUndefined()
    expect(Palettes.colorOf(Look.standard.light, "categorical.0.extra")).toBeUndefined()
    // Monoid-action law on light-only look + explicit undefined does not clobber.
    const o1: Look.Override = { light: { accent: "#112233" }, motion: { duration: 100 } }
    const o2 = { dark: { text: "#eeeeee" }, light: { accent: undefined } } as unknown as Look.Override
    expect(Look.merge(Look.merge(Look.print, o1), o2)).toEqual(
      Look.merge(Look.print, Look.ReducerOverride.combine(o1, o2))
    )
    expect(Look.merge(Look.print, o1, o2).light.accent).toBe("#112233")
    // S7: non-finite OKLCH terminates cleanly; strict CSS parsing & NaN/clamp guards.
    expect(Color.fromOklch(0.5, NaN, 0)).toBe("#000000")
    expect(Color.fromOklch(0.5, Infinity, 0)).toBe("#000000")
    expect(Color.rgba("rgb(255foo, 0, 0)")).toEqual(Option.none())
    expect(Color.rgba("hsl(0.5turn 100 50)")).toEqual(Option.some([0, 255, 255, 1]))
    expect(Color.rgba("hsl(200grad, 100%, 50%)")).toEqual(Option.some([0, 255, 255, 1]))
    expect(Color.hex(NaN, 300, -5)).toBe("#00ff00")
    expect(Color.wash([255, 0, 0, 1], "#ffffff", ["not-a-color"], ["#000000"], 0.5)).toBe("#ffffff")
  })
})

describe("Look.styler", () => {
  it("applies every rule that picks a part, least specific first", () => {
    const look = Look.merge(Look.standard, {
      rules: [
        { when: { ids: ["a"] }, set: { fill: "danger" } },
        { when: { role: "node" }, set: { fill: "accent", stroke: "edge" } }
      ]
    })
    const style = Look.styler(look, "flowchart")
    expect(style("nodes", "a", {}, "node")).toEqual({ fill: "danger", stroke: "edge" })
    expect(style("nodes", "b", {}, "node")).toEqual({ fill: "accent", stroke: "edge" })
    expect(style("nodes", "b", {}, "edge")).toEqual({})
  })
})

describe("Look.Current", () => {
  const draw = (options?: Diagram.DrawOptions) => Effect.map(Diagram.draw(Toy, example, options), (d) => d.scene.look)
  const current = Effect.service(Look.Current)

  it.effect("a draw given no look takes the look around it, standard unless provided; an explicit look wins", () =>
    Effect.gen(function*() {
      expect(yield* draw()).toBe(Look.standard.name)
      expect(yield* draw().pipe(Effect.provide(Look.layer(Look.print)))).toBe(Look.print.name)
      expect(yield* draw({ look: Look.contrast }).pipe(Effect.provide(Look.layer(Look.print)))).toBe(Look.contrast.name)
      expect(yield* draw().pipe(Look.withOverride({ name: "mine" }))).toBe("mine")
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("withOverride merges over the look around it, the inner over the outer, and drops none", () =>
    Effect.gen(function*() {
      const rule = (fill: string): Look.Rule => ({ when: { role: "node" }, set: { fill } })
      const inner = { name: "inner", rules: [rule("b")] }
      const outer = {
        name: "outer",
        light: { accent: "#ff0000" },
        rules: [rule("a")]
      }
      const seen = yield* current.pipe(
        Look.withOverride(inner),
        Look.withOverride(outer),
        Effect.provide(Look.layer(Look.print))
      )
      expect(seen).toStrictEqual(Look.merge(Look.print, outer, inner))
      expect(seen.name).toBe("inner")
      expect(seen.rules.slice(-2)).toStrictEqual([rule("a"), rule("b")])
      expect(Look.isLook(seen)).toBe(true)
    }))
})

describe("categorical colours", () => {
  const short = Look.merge(Look.standard, { light: { categorical: ["#cc0000", "#0000cc"] } })

  it("cycle, so a look with fewer than eight names each a draw paints", () => {
    expect(Look.colorOf(short.light, "categorical.3")).toEqual(Option.some("#0000cc"))
    expect(Look.colorOf(short.light, "categorical.4")).toEqual(Option.some("#cc0000"))
    expect(Look.colorOf(Look.standard.light, "categorical.9")).toEqual(
      Look.colorOf(Look.standard.light, "categorical.1")
    )
    expect(Look.colorOf({ ...Look.standard.light, categorical: [] }, "categorical.0")).toEqual(Option.none())
    expect(Look.colorOf(Look.standard.light, "sequential.99")).toEqual(Option.none())
  })

  // A GitGraph lane past the look's last colour painted a token its scene's palette lacked, drawn as nothing, so a drag
  // over it snapped its ring away at rest (the `still` law on GitGraph).
  it.effect("paint a GitGraph's every lane from a short override's colours", () =>
    Effect.gen(function*() {
      const model: GitGraphModel = {
        look: { light: { categorical: ["red"] } },
        branches: [{ id: "a" }, { id: "b", from: "a" }, { id: "c", from: "a" }, { id: "d", from: "a" }],
        commits: [{ branch: "a" }, { branch: "b" }, { branch: "c" }, { branch: "d", merge: "a" }]
      }
      const { scene } = yield* Diagram.drawTotal(GitGraph, model)
      const tokens = Array.flatMap(scene.marks, (m) => [m.paint?.fill, m.paint?.stroke])
      const categorical = Array.filter(tokens, (t): t is string =>
        t !== undefined && String.startsWith("categorical.")(t))
      expect(new Set(categorical).size).toBeGreaterThan(1)
      for (const t of categorical) {
        expect(scene.palette[t]?.light, t).toBe("red")
      }
    }).pipe(Effect.provide(Testing.TestTextMetrics.layer())))
})
