/**
 * Colours, looks and scenes made consistent: one gamut map for every colour made in OKLCH, a look piped into a merge,
 * an unreadable ground that fails legibility, tints kept per look without gathering authors' colours, the fixed-arity
 * duals of scenes, cameras and viewports, what a scene's manifest names once, and an override's per-type refinements
 * kept through its Schema.
 */
import * as Camera from "@effect-diagram/scene/Camera"
import * as Color from "@effect-diagram/scene/Color"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Viewport from "@effect-diagram/scene/Viewport"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { font } from "./fixtures.ts"
import { box, sceneOf, words } from "./paintedMarks.ts"

describe("Color in OKLCH (B6)", () => {
  it("maps a colour made in OKLCH into sRGB as toGamut and mix map theirs", () => {
    for (const [L, C, H] of [[0.7, 0.4, 145], [0.5, 0.3, 30], [0.9, 0.2, 260], [0.6, 0.05, 90]] as const) {
      expect(Color.fromOklch(L, C, H)).toBe(Option.getOrThrow(Color.toGamut(`oklch(${L} ${C} ${H})`)))
    }
    expect(Color.fromOklch(1.2, 0.1, 0)).toBe("#ffffff")
    expect(Color.fromOklch(-1, 0.1, 0)).toBe("#000000")
    expect(Color.fromOklch(0.5, NaN, 0)).toBe("#000000")
  })

  it("reads OKLCH and OKLab distance on the module's one conversion", () => {
    expect(Color.oklch([255, 0, 0, 1])[0]).toBe(Color.oklab([255, 0, 0, 1])[0])
    expect(Color.distance("red", "#ff0000")).toEqual(Option.some(0))
    expect(Option.getOrThrow(Color.distance("black", "white"))).toBeCloseTo(1, 4)
    expect(Color.names()).toBe(Color.names())
    expect(Color.names().length).toBe(148)
  })
})

describe("Look.merge (B4)", () => {
  it("pipes a whole look as an override, as it merges one subject first", () => {
    const piped = pipe(Look.standard, Look.merge(Look.print))
    expect(Look.isLook(piped)).toBe(true)
    expect(piped).toStrictEqual(Look.merge(Look.standard, Look.print))
    expect(piped.name).toBe("print")
    const mine = { name: "mine" }
    expect(pipe(Look.standard, Look.merge(mine))).toStrictEqual(Look.merge(Look.standard, mine))
    expect(pipe(Look.standard, Look.merge(mine, Look.print))).toStrictEqual(Look.merge(Look.standard, mine, Look.print))
  })
})

describe("legible (B7)", () => {
  it("fails a line on a ground that is no colour, which it used to pass", () => {
    const scene: Scene.Scene = {
      ...Scene.empty(120, 100),
      palette: { border: { light: Look.standard.light.border, dark: Look.standard.dark?.border } },
      marks: [
        { _tag: "Rect", id: "box", role: "node", x: 0, y: 0, width: 120, height: 100, paint: { fill: "not-a-colour" } },
        {
          _tag: "Path",
          id: "line",
          role: "edge",
          paint: { stroke: "border", fill: "none" },
          outline: Scene.cubicOutline([{ points: [10, 50, 40, 50, 70, 50, 100, 50], closed: false }])
        }
      ]
    }
    const [, problems] = Scene.legible(scene, Look.standard)
    const low = Array.filter(problems, (p) => p.code === "low-contrast")
    expect(low.length).toBe(1)
    expect(low[0]?.message).toContain("no known contrast")
  })
})

describe("tints kept per look (L3)", () => {
  it("tints spellings of one colour alike, and keeps a bounded number of an author's colours", () => {
    const first = Look.tint(Look.standard, "red")
    expect(Look.tint(Look.standard, "#ff0000").swatch).toBe(first.swatch)
    expect(Look.tint(Look.standard, "rgb(255 0 0)").swatch).toBe(first.swatch)
    for (let i = 0; i < 300; i++) Look.tint(Look.standard, `rgb(${i % 256} ${Math.floor(i / 256)} 7)`)
    const again = Look.tint(Look.standard, "red")
    expect(again.swatch).not.toBe(first.swatch)
    expect(again).toStrictEqual(first)
    expect(Look.tint(Look.standard, "nope").problems.length).toBe(1)
  })
})

describe("scene, camera and viewport helpers", () => {
  it("dispatch fixed-arity duals by their arity", () => {
    const camera = Camera.make({ x: 1, y: 2 })
    expect(pipe(camera, Camera.panBy({ x: 3, y: 4 }))).toStrictEqual(Camera.panBy(camera, { x: 3, y: 4 }))
    const size = { width: 100, height: 100 }
    expect(pipe(camera, Camera.zoomAt(2, { x: 10, y: 10 }, size))).toStrictEqual(
      Camera.zoomAt(camera, 2, { x: 10, y: 10 }, size)
    )
    const view = Viewport.make({ width: 800, height: 600 })
    expect(pipe(view, Viewport.withBackdrop("#000"))).toStrictEqual(Viewport.withBackdrop(view, "#000"))
    const scene = Scene.empty(10, 10)
    expect(pipe(scene, Scene.translate({ x: 1, y: 1 }))).toStrictEqual(Scene.translate(scene, { x: 1, y: 1 }))
  })

  it("name each grain tile and each face once in a manifest, and no effect the scene does not define", () => {
    expect("effectsOf" in Scene).toBe(false)
    expect("fontKey" in Scene).toBe(false)
    expect("grainKey" in Scene).toBe(false)
    const grain = { _tag: "Grain", amount: 0.2, size: 2, seed: 3 } as const
    const grained = sceneOf([
      box("a", [0, 0, 1, 1], { paint: { effect: ["grain", "missing"] } }),
      box("b", [0, 0, 1, 1], { paint: { effect: "grain" } })
    ])
    expect(Scene.manifestOf([{ ...grained, defs: { effects: { grain } } }]).grains).toEqual([[2, 3]])
    expect(Scene.manifestOf([grained]).grains).toEqual([])
    // A face is its family, weight (400 unless given) and style (normal unless given), at any size.
    const same = [words("a", [0, 0], "a"), words("b", [0, 0], "b", { font: { ...font, size: 9, weight: 400 } })]
    const bold = words("c", [0, 0], "c", { font: { ...font, weight: 700 } })
    expect(Scene.manifestOf([sceneOf(same)]).fonts.length).toBe(1)
    expect(Scene.manifestOf([sceneOf([...same, bold])]).fonts.length).toBe(2)
  })
})

/** An override decoded as `--look` decodes one: a field it does not know refused. */
const strict = /*#__PURE__*/ Schema.decodeUnknownEffect(Look.OverrideSchema, { onExcessProperty: "error" })
const encodeOverride = /*#__PURE__*/ Schema.encodeEffect(Look.OverrideSchema)

describe("Look.OverrideSchema keeps types (B5)", () => {
  /** A refinement for flowcharts alone: a red accent and airy spacing. */
  const perType: Look.Override = {
    name: "mine",
    types: { flowchart: { light: { accent: "#b4232c" }, metrics: { density: "airy" } } }
  }

  it.effect("decodes and encodes an override's per-type refinements, as `--look` and agents read them", () =>
    Effect.gen(function*() {
      const decoded = yield* strict(perType)
      expect(decoded).toStrictEqual(perType)
      expect(yield* encodeOverride(decoded)).toStrictEqual(perType)
      // One level deep, as a look's own `types` are: a refinement holds no refinements of its own.
      const nested = yield* Effect.exit(strict({ types: { flowchart: { types: { sequence: {} } } } }))
      expect(Exit.isFailure(nested)).toBe(true)
    }))

  it.effect("merges a decoded override's refinements into the look its type alone draws in", () =>
    Effect.gen(function*() {
      const look = Look.merge(Look.standard, yield* strict(perType))
      const flowchart = Look.forType(look, "flowchart")
      expect([flowchart.light.accent, flowchart.metrics.density]).toEqual(["#b4232c", "airy"])
      const sequence = Look.forType(look, "sequence")
      expect([sequence.light.accent, sequence.metrics.density]).toEqual([Look.standard.light.accent, "regular"])
    }))

  it("names its refinements' Schema and the parts both share in its JSON Schema, one level deep", () => {
    const defs = Schema.toJsonSchemaDocument(Look.OverrideSchema).definitions
    expect(defs).toMatchObject({
      LookOverride: {
        properties: {
          types: { type: "object", additionalProperties: { $ref: "#/$defs/LookTypeOverride" } },
          light: { $ref: "#/$defs/LookPaletteOverride" },
          metrics: { $ref: "#/$defs/LookMetricsOverride" },
          defs: { $ref: "#/$defs/LookDefs" }
        }
      },
      LookTypeOverride: { properties: { light: { $ref: "#/$defs/LookPaletteOverride" } } }
    })
    expect(defs["LookTypeOverride"]).not.toHaveProperty("properties.types")
  })
})
