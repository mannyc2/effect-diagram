/**
 * Colours, looks and scenes made consistent: one gamut map for every colour made in OKLCH, a look piped into a merge,
 * an unreadable ground that fails legibility, tints and chart ratios kept
 * per look without gathering authors' colours, the fixed-arity duals and shared keys of scenes, cameras and
 * viewports, and an override's per-type refinements kept through its Schema.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Camera from "effect-diagram/Camera"
import * as Color from "effect-diagram/Color"
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Viewport from "effect-diagram/Viewport"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { paints } from "../../core/src/internal/kits/chartPaints.ts"
import * as Palettes from "../../scene/src/internal/look/palettes.ts"
import * as Presets from "../../scene/src/internal/look/presets.ts"
import * as Lints from "../../scene/src/internal/scene/legible.ts"
import * as Manifests from "../../scene/src/internal/scene/manifest.ts"
import * as Scenes from "../../scene/src/internal/scene/scene.ts"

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
      ...Scenes.empty(120, 100),
      palette: { border: Palettes.swatchOf(Presets.standard, "border")! },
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
    const [, problems] = Lints.legible(scene, Presets.standard)
    const low = Array.filter(problems, (p) => p.code === "low-contrast")
    expect(low.length).toBe(1)
    expect(low[0]?.message).toContain("no known contrast")
  })
})

describe("caches kept per look (L3, L4)", () => {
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

  it("works a chart's ratios and label inks out alike for tokens, kept, and authors' colours, each time", () => {
    const p = paints(Look.standard)
    const low = (a: string, b: string) =>
      Array.reduce(Palettes.schemesOf(Look.standard), Infinity, (least, [, pal]) => {
        const css = (c: string) => Palettes.colorOf(pal, c) ?? c
        return Number.min(least, Option.getOrElse(Color.ratio(css(a), css(b)), () => Infinity))
      })
    for (const [a, b] of [["accent", "canvas"], ["#123456", "canvas"], ["#123456", "#fedcba"]] as const) {
      expect(p.ratio(a, b)).toBe(low(a, b))
      expect(p.ratio(a, b)).toBe(paints(Look.standard).ratio(a, b))
    }
    expect(p.worst("accent", "canvas")).toBe(p.worst("accent", "canvas"))
    expect(p.onFill("#123456")).toStrictEqual(p.onFill("#123456"))
    expect(p.onFill("accent")).toBe(p.onFill("accent"))
  })

  it("folds cyclic categorical.<N> tokens modulo scheme length so RATIOS and INKS stay bounded", () => {
    const p = paints(Look.standard)
    const len = Look.standard.light.categorical.length
    const baseWorst = Array.makeBy(len, (i) => p.worst(`categorical.${i}`, "canvas"))
    const baseInk = Array.makeBy(len, (i) => p.onFill(`categorical.${i}`))
    for (let i = 0; i <= 5000; i++) {
      expect(p.worst(`categorical.${i}`, "canvas")).toBe(baseWorst[i % len])
      expect(p.onFill(`categorical.${i}`)).toBe(baseInk[i % len])
    }
    // Asymmetric light/dark categorical lengths fold modulo LCM (4 and 3 -> 12).
    const asym = Look.merge(Look.standard, {
      light: { categorical: ["#000000", "#ffffff", "#0040c1", "#b00020"] },
      dark: { categorical: ["#ffffff", "#000000", "#8ab4ff"] }
    })
    const ap = paints(asym)
    expect(ap.worst("categorical.4", "canvas")).not.toBe(ap.worst("categorical.0", "canvas"))
    expect(ap.worst("categorical.12", "canvas")).toBe(ap.worst("categorical.0", "canvas"))
    expect(ap.onFill("categorical.12")).toBe(ap.onFill("categorical.0"))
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
    const scene = Scenes.empty(10, 10)
    expect(pipe(scene, Scene.translate({ x: 1, y: 1 }))).toStrictEqual(Scene.translate(scene, { x: 1, y: 1 }))
  })

  it("name a scene's effects, faces and grain tiles as its manifest does", () => {
    const grain = { _tag: "Grain", amount: 0.2, size: 2, seed: 3 } as const
    expect("effectsOf" in Scene).toBe(false)
    expect("fontKey" in Scene).toBe(false)
    expect("grainKey" in Scene).toBe(false)
    expect(Manifests.effectsOf({ effects: { grain } }, ["grain", "missing"])).toEqual([grain])
    expect(Manifests.effectsOf(undefined, "grain")).toEqual([])
    expect(Manifests.grainKey(2, 3)).toBe("2 3")
    const manifest = Scene.manifestOf([{
      ...Scenes.empty(10, 10),
      defs: { effects: { grain } },
      marks: [{ _tag: "Rect", id: "r", role: "node", x: 0, y: 0, width: 1, height: 1, paint: { effect: "grain" } }]
    }])
    expect(manifest.grains).toEqual([[2, 3]])
    expect(Manifests.fontKey({ family: "Inter", size: 12 })).toBe("Inter\n400\nnormal")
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
