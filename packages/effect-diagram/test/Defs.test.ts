/**
 * Gradients, patterns, effects, clips and blends (plan phase 4c): the codec, a look's defs, repaint, lint, audit and
 * motion; `Svg.write` (each def written once and named by a prefixed id, a scene with none written as before);
 * hit-testing and bounds through clips; and every effect drawn by resvg, its pixels read back in light and dark.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Look from "effect-diagram/Look"
import * as Png from "effect-diagram/Png"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Text from "effect-diagram/Text"
import * as Transition from "effect-diagram/Transition"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { rasterizer } from "./host.ts"
import { drawn, pixels } from "./pixels.ts"

const rect = (id: string, paint: Scene.Paint, over: Partial<Omit<Scene.Rect, "_tag">> = {}): Scene.Rect => ({
  _tag: "Rect",
  id,
  part: id,
  role: "node",
  x: 20,
  y: 20,
  width: 40,
  height: 40,
  paint,
  ...over
})
const sceneOf = (marks: ReadonlyArray<Scene.Mark>, over: Partial<Scene.Scene> = {}): Scene.Scene =>
  Scene.repaint({ ...Scene.empty(100, 100), type: "test", title: "t", marks, ...over }, Look.standard)
const sky: Scene.FillDef = {
  _tag: "LinearGradient",
  angle: 0,
  stops: [{ offset: 0, color: "#ff0000" }, { offset: 1, color: "#0000ff" }]
}

const encodeSceneJson = Schema.encodeEffect(Schema.fromJsonString(Scene.Schema))
const decodeSceneJson = Schema.decodeEffect(Schema.fromJsonString(Scene.Schema))
const decodeJsonRecord = Schema.decodeEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)))
const decodeSceneExit = Schema.decodeExit(Scene.Schema)

describe("defs in a scene and a look", () => {
  it.effect("reads and writes defs, clips, effects and blends, and refuses what a look would not keep", () =>
    Effect.gen(function*() {
      const scene: Scene.Scene = {
        ...Scene.empty(100, 100),
        type: "test",
        defs: {
          fills: {
            sky,
            sun: { _tag: "RadialGradient", cx: 0.3, stops: [{ offset: 0, color: "accent", opacity: 0.5 }] },
            dots: { _tag: "Pattern", kind: "custom", size: 8, color: "text", path: "M0 0h4v4z" }
          },
          effects: {
            lift: { _tag: "Shadow", dx: 0, dy: 4, blur: 8, spread: 1, color: "#000", opacity: 0.2 },
            cut: { _tag: "Sticker", width: 4, color: "#fff", shadow: { dx: 0, dy: 2, blur: 3, color: "#000" } },
            rim: { _tag: "Glow", blur: 4, color: "accent", inner: true },
            soft: { _tag: "Blur", radius: 2 },
            paper: { _tag: "Grain", amount: 0.2, color: "text", seed: 3 }
          }
        },
        marks: [
          rect("a", { fill: "sky", effect: ["lift", "paper"], blend: "multiply" }, {
            clip: { _tag: "Ellipse", cx: 40, cy: 40, rx: 20, ry: 10 }
          })
        ],
        groups: [{ id: "g", clip: { _tag: "Rect", x: 0, y: 0, width: 50, height: 50, radius: 4 }, effect: "cut" }]
      }
      // The scene as JSON text, read back; and that JSON as an object, to take each patch the codec must refuse.
      const json = yield* encodeSceneJson(scene)
      expect(yield* decodeSceneJson(json)).toEqual(scene)
      const encoded = yield* decodeJsonRecord(
        json
      )
      const refused = (patch: object) => decodeSceneExit({ ...encoded, ...patch })._tag
      expect(refused({ defs: { effects: { x: { _tag: "Shadow", dx: 0, dy: 0, blur: 200, color: "#000" } } } }))
        .toBe("Failure")
      expect(refused({ defs: { fills: { x: { _tag: "LinearGradient", angle: 0, stops: [] } } } })).toBe("Failure")
      const path = "M0 0<a"
      expect(refused({ defs: { fills: { x: { _tag: "Pattern", kind: "custom", size: 8, color: "#000", path } } } }))
        .toBe("Failure")
      expect(refused({ marks: [{ ...rect("b", {}), paint: { blend: "difference" } }] })).toBe("Failure")
    }))

  it("merges a look's defs by name, as paint, and repaints a scene with the ones it names, the look's first", () => {
    const own: Scene.EffectDef = { _tag: "Glow", blur: 2, color: "danger" }
    const look = Look.merge(Look.standard, {
      defs: { fills: { sky }, effects: { "shadow-md": { _tag: "Blur", radius: 1 }, own } }
    })
    expect(Record.keys(look.defs?.effects ?? {})).toEqual([
      "shadow-sm",
      "shadow-md",
      "shadow-hard",
      "sticker",
      "glow-accent",
      "grain-paper",
      "own"
    ])
    expect(look.defs?.effects?.["shadow-md"]).toEqual({ _tag: "Blur", radius: 1 })
    expect(Look.affects(Look.standard, look)).toBe("paint")
    const combined = Look.ReducerOverride.combine({ defs: { effects: { a: own } } }, { defs: { fills: { sky } } })
    expect(combined.defs).toEqual({ effects: { a: own }, fills: { sky } })

    const scene = Scene.repaint({
      ...Scene.empty(100, 100),
      type: "test",
      defs: { effects: { mine: { _tag: "Blur", radius: 3 }, "shadow-hard": { _tag: "Blur", radius: 9 } } },
      marks: [rect("a", { fill: "sky", effect: ["shadow-hard", "mine", "own", "nowhere"] })]
    }, look)
    expect(scene.defs?.fills).toEqual({ sky })
    expect(Record.keys(scene.defs?.effects ?? {})).toEqual(["shadow-hard", "mine", "own"])
    expect(scene.defs?.effects?.["shadow-hard"]).toEqual(Look.standard.defs?.effects?.["shadow-hard"])
    // Each colour the defs paint with is a swatch: the hard shadow's ink, the glow's danger.
    expect(Record.keys(scene.palette)).toEqual(expect.arrayContaining(["text", "danger"]))
    expect("defs" in sceneOf([rect("a", { fill: "surface" })])).toBe(false)
  })

  it("lints an effect the scene does not define, and audits a look's names and colours", () => {
    const scene = sceneOf([rect("a", { fill: "surface", effect: ["shadow-md", "shadow-xl"] })])
    expect(Array.map(Array.filter(Scene.lint(scene), (p) => p.code === "unknown-effect"), (p) => p.message)).toEqual([
      "a names the effect shadow-xl, which the scene does not define"
    ])
    expect(Look.audit(Look.standard)).toEqual([])
    const look = Look.merge(Look.standard, {
      rules: [{ when: { role: "node" }, set: { effect: "lift", fill: "sky" } }],
      defs: { fills: { sky }, effects: { bad: { _tag: "Glow", blur: 2, color: "not-a-colour" } } }
    })
    const found = Look.audit(look)
    expect(Array.map(found, (p) => [p.code, p.at])).toEqual([
      ["unknown-effect", "/rules/0/set/effect"],
      ["wrong-value", "/defs/effects/bad/color"]
    ])
  })

  it("moves between defs that clash by keeping the earlier's as name~from", () => {
    const at = (radius: number, x: number) =>
      sceneOf([rect("a", { fill: "surface", effect: "soft" }, { x })], {
        defs: { effects: { soft: { _tag: "Blur", radius } } }
      })
    const half = Transition.between(at(1, 20), at(4, 40), { duration: 100 }).at(50)
    expect(half.defs?.effects).toEqual({ soft: { _tag: "Blur", radius: 4 }, "soft~from": { _tag: "Blur", radius: 1 } })
    const same = Transition.between(at(2, 20), at(2, 40), { duration: 100 }).at(50)
    expect(same.defs?.effects).toEqual({ soft: { _tag: "Blur", radius: 2 } })
    // The mark names the earlier's effect as it fades out, the later's as it fades in.
    expect(Array.map(half.marks, (m) => [m.id, m.paint?.effect])).toEqual([["a~from", "soft~from"], ["a", "soft"]])
  })

  it("cross-fades a mark cut to another shape, each copy cut to its own", () => {
    const cut = (rx: number): Scene.ClipShape => ({ _tag: "Ellipse", cx: 40, cy: 40, rx, ry: 10 })
    const [from, to] = Array.map([10, 20], (rx) => sceneOf([rect("a", { fill: "surface" }, { clip: cut(rx) })]))
    const half = Transition.between(from!, to!, { duration: 100 }).at(50)
    expect(Array.map(half.marks, (m) => [m.id, m.clip])).toEqual([["a~from", cut(10)], ["a", cut(20)]])
    // A clip that does not change keeps one mark, moving.
    const still = Transition.between(from!, sceneOf([rect("a", { fill: "surface" }, { x: 30, clip: cut(10) })]), {
      duration: 100
    }).at(50)
    expect(Array.map(still.marks, (m) => [m.id, m.clip])).toEqual([["a", cut(10)]])
  })
})

describe("Svg.write with defs", () => {
  const styled = sceneOf([
    rect("a", { fill: "sky", effect: "shadow-md" }),
    rect("b", { fill: "sky", effect: "shadow-md" }, { x: 70 }),
    rect("c", { fill: "#00ff00", blend: "multiply" }, {
      transform: [1, 0, 0, 1, 5, 5],
      clip: { _tag: "Ellipse", cx: 40, cy: 40, rx: 10, ry: 10 }
    }),
    {
      _tag: "Path",
      id: "line",
      part: "line",
      role: "edge",
      outline: Scene.polyline([{ x: 10, y: 90 }, { x: 90, y: 90 }]),
      paint: { stroke: "edge", effect: "shadow-hard" }
    }
  ], { defs: { fills: { sky } } })

  it("writes each def once after the style, names it by a prefixed id, from its fill, filter or clip", () => {
    const svg = Svg.write(styled, { idPrefix: "p-" })
    expect(Option.getOrNull(String.match(svg, /<linearGradient /g))).toHaveLength(1)
    // The two cards are one size: they share a filter, its region in shares of the box.
    expect(Option.getOrNull(String.match(svg, /<filter /g))).toHaveLength(2)
    expect(svg).toMatch(/<\/style><defs><(?:filter|linearGradient) /)
    const [, hash] = /<linearGradient id="p-:fx-([0-9a-z]+)"/.exec(svg) ?? []
    expect(svg).toMatch(new RegExp(`<g filter="url\\(#p-:fx-[0-9a-z]+\\)"><rect [^>]*fill="url\\(#p-:fx-${hash}\\)"`))
    // A cut mark: the clip inside its map, which moves to the clip's group; the blend outside it.
    expect(svg).toMatch(
      /<g style="mix-blend-mode:multiply"><g transform="matrix\(1 0 0 1 5 5\)" clip-path="url\(#p-:fx-[0-9a-z]+\)"><rect [^>]*data-mark="c"/
    )
    // A straight line has no height: its filter's region is in px.
    expect(svg).toMatch(/<filter id="p-:fx-[0-9a-z]+" filterUnits="userSpaceOnUse" x="/)
    expect(Svg.write(styled, { idPrefix: "fig.1-" })).toContain(`fill="url(#fig.1-:fx-${hash})"`)
  })

  it("writes a group's clip on its run and its effects around it", () => {
    const scene = sceneOf([rect("a", { fill: "surface" }, { group: "g" })], {
      groups: [{
        id: "g",
        transform: [1, 0, 0, 1, 10, 0],
        clip: { _tag: "Rect", x: 0, y: 0, width: 30, height: 30 },
        effect: "sticker"
      }]
    })
    expect(Svg.write(scene, { idPrefix: "p-" })).toMatch(
      /<g filter="url\(#p-:fx-[0-9a-z]{7}\)"><g data-group="g" transform="matrix\(1 0 0 1 10 0\)" clip-path="url\(#p-:fx-[0-9a-z]{7}\)">/
    )
  })

  it("writes a scene with no defs, clip, effect or blend as before: no defs, no wrapper", () => {
    const svg = Svg.write(sceneOf([rect("a", { fill: "surface", stroke: "border" })]))
    expect(svg).not.toContain("<defs>")
    expect(svg).not.toContain("fx-")
  })
})

describe("clips in hit-testing and bounds", () => {
  it("cuts a mark's box and what it takes to its clip, and a group's", () => {
    const cut = rect("a", { fill: "surface" }, {
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      clip: { _tag: "Ellipse", cx: 50, cy: 50, rx: 20, ry: 20 }
    })
    expect(Scene.bounds([cut])).toEqual({ x: 30, y: 30, width: 40, height: 40 })
    const scene = sceneOf([cut])
    expect(Option.getOrUndefined(Scene.hit(scene, { x: 50, y: 50 }))?.id).toBe("a")
    expect(Option.getOrUndefined(Scene.hit(scene, { x: 50, y: 28 }))?.id).toBe("a")
    expect(Option.getOrUndefined(Scene.hit(scene, { x: 10, y: 10 }))).toBeUndefined()
    expect(Scene.distance(cut, { x: 50, y: 10 })).toBeCloseTo(20, 0)

    const grouped = sceneOf([rect("b", { fill: "surface" }, { x: 0, y: 0, width: 100, height: 100, group: "g" })], {
      width: 300,
      groups: [{ id: "g", transform: [1, 0, 0, 1, 100, 0], clip: { _tag: "Rect", x: 0, y: 0, width: 50, height: 50 } }]
    })
    expect(Option.getOrUndefined(Scene.hit(grouped, { x: 125, y: 25 }))?.id).toBe("b")
    expect(Option.getOrUndefined(Scene.hit(grouped, { x: 175, y: 25 }))).toBeUndefined()
    expect(Array.map(Scene.near(grouped, { x: 175, y: 25 }, 30), (n) => [n.mark.id, Math.round(n.distance)])).toEqual([[
      "b",
      25
    ]])
  })
})

describe("effects drawn by resvg", () => {
  const draw = (
    marks: ReadonlyArray<Scene.Mark>,
    scheme: "light" | "dark" = "light",
    over: Partial<Scene.Scene> = {}
  ) =>
    Effect.flatMap(Png.write(sceneOf(marks, over), { scale: 1, scheme }), pixels).pipe(
      Effect.map((at) => (x: number, y: number) => Array.map(String.split(at(x, y), ","), globalThis.Number))
    )
  const layers = Layer.merge(rasterizer, Text.layerFontsBuiltin)

  it.effect("casts a hard shadow in the ink of the scheme, a soft one fainter, and glows in the accent", () =>
    Effect.gen(function*() {
      const marks = [
        rect("hard", { fill: "surface", effect: "shadow-hard" }, { x: 10, y: 10, width: 30, height: 30 }),
        rect("soft", { fill: "surface", effect: "shadow-md" }, { x: 60, y: 10, width: 30, height: 30 }),
        rect("glow", { fill: "surface", effect: "glow-accent" }, { x: 10, y: 60, width: 30, height: 30 })
      ]
      const light = yield* draw(marks)
      expect(light(42, 42)).toEqual([26, 32, 40, 255])
      expect(light(25, 25)).toEqual([255, 255, 255, 255])
      const [soft] = light(75, 43)
      expect(soft).toBeGreaterThan(150)
      expect(soft).toBeLessThan(250)
      const [r, , b] = light(25, 57)
      expect(b).toBeGreaterThan(r ?? 255)
      const dark = yield* draw(marks, "dark")
      expect(dark(42, 42)).toEqual([236, 239, 242, 255])
      expect(dark(25, 25)).toEqual([25, 29, 35, 255])
    }).pipe(Effect.provide(layers)))

  it.effect("paints a stroke with the gradient it names, as a fill", () =>
    Effect.gen(function*() {
      const at = yield* draw([rect("a", { stroke: "sky", strokeWidth: 8 })], "light", { defs: { fills: { sky } } })
      const left = at(20, 40)
      const right = at(60, 40)
      expect(left[0]).toBeGreaterThan(200)
      expect(left[2]).toBeLessThan(60)
      expect(right[0]).toBeLessThan(60)
      expect(right[2]).toBeGreaterThan(200)
      expect(at(40, 40)).toEqual(at(90, 90))
    }).pipe(Effect.provide(layers)))

  it.effect("paints a level and an upright line with the gradient their stroke names", () =>
    Effect.gen(function*() {
      const fills = { sky, down: { ...sky, angle: 90 }, sun: { _tag: "RadialGradient", stops: sky.stops } } as const
      const line = (id: string, stroke: string, a: Scene.Point, b: Scene.Point): Scene.Path => ({
        _tag: "Path",
        id,
        role: "edge",
        outline: Scene.polyline([a, b]),
        paint: { stroke, strokeWidth: 8 }
      })
      const lines = [
        line("level", "sky", { x: 10, y: 10 }, { x: 90, y: 10 }),
        line("upright", "down", { x: 10, y: 20 }, { x: 10, y: 90 }),
        line("round", "sun", { x: 20, y: 50 }, { x: 90, y: 50 })
      ]
      const at = yield* draw(lines, "light", { defs: { fills } })
      const red = (x: number, y: number) => {
        const [r, , b = 0] = at(x, y)
        return r - b
      }
      // Each runs red to blue: along the line, and for the round one from its middle out.
      expect(Math.min(red(12, 10), red(10, 22), red(55, 50))).toBeGreaterThan(180)
      expect(Math.max(red(88, 10), red(10, 88), red(88, 50))).toBeLessThan(-180)
    }).pipe(Effect.provide(layers)))

  it.effect("outlines a sticker around what a picture draws, its own shape, not its box", () =>
    Effect.gen(function*() {
      const dot = yield* drawn(
        `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="10" fill="#f00"/></svg>`
      )
      const picture: Scene.Image = {
        _tag: "Image",
        id: "dot",
        role: "node",
        x: 30,
        y: 30,
        width: 40,
        height: 40,
        href: `data:image/png;base64,${Base64.encode(dot)}`,
        paint: { effect: "sticker" }
      }
      const at = yield* draw([picture], "dark")
      expect(at(50, 50)).toEqual([255, 0, 0, 255])
      expect(at(50, 37)).toEqual([255, 255, 255, 255])
      // The picture's corner is clear: the outline follows the circle, so the canvas shows there.
      expect(at(32, 32)).toEqual([17, 20, 24, 255])
    }).pipe(Effect.provide(layers)))

  it.effect("outlines all of a picture that is much flatter than its frame", () =>
    Effect.gen(function*() {
      const strip = yield* drawn(
        `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="10"><rect width="60" height="10" fill="#f00"/></svg>`
      )
      // Contained in its frame, the strip lies across the middle: y 45 to 55.
      const picture: Scene.Image = {
        _tag: "Image",
        id: "strip",
        role: "node",
        x: 20,
        y: 20,
        width: 60,
        height: 60,
        natural: { width: 60, height: 10 },
        fit: "contain",
        href: `data:image/png;base64,${Base64.encode(strip)}`,
        paint: { effect: "line" }
      }
      const scene = sceneOf([picture], { defs: { effects: { line: { _tag: "Sticker", width: 6, color: "#0000ff" } } } })
      // As a rasterizer is handed it, and as a browser is.
      const pngs = [
        yield* Png.write(scene, { scale: 1 }),
        yield* drawn(Svg.write(scene, { colorMode: "literal", font: "none" }))
      ]
      for (const png of pngs) {
        const at = yield* pixels(png)
        expect(Array.map([41, 50, 59], (y) => at(50, y))).toEqual(["0,0,255,255", "255,0,0,255", "0,0,255,255"])
      }
    }).pipe(Effect.provide(layers)))

  it.effect("fills with a gradient and a pattern, cuts to a clip, blurs, and lays paper grain", () =>
    Effect.gen(function*() {
      const stripes: Scene.FillDef = { _tag: "Pattern", kind: "stripes", size: 10, color: "#ff0000", angle: 0 }
      const at = yield* draw(
        [
          rect("sky", { fill: "sky" }, { x: 0, y: 0, width: 50, height: 20 }),
          rect("stripes", { fill: "stripes" }, { x: 50, y: 0, width: 50, height: 20 }),
          rect("cut", { fill: "#00ff00" }, {
            x: 0,
            y: 30,
            width: 40,
            height: 40,
            clip: { _tag: "Ellipse", cx: 20, cy: 50, rx: 20, ry: 20 }
          }),
          rect("soft", { fill: "#0000ff", effect: "blurry" }, { x: 60, y: 40, width: 20, height: 20 }),
          rect("paper", { fill: "surface", effect: "grain-paper" }, { x: 0, y: 75, width: 100, height: 25 })
        ],
        "light",
        { defs: { fills: { sky, stripes }, effects: { blurry: { _tag: "Blur", radius: 3 } } } }
      )
      const [r0, , b0] = at(2, 10)
      const [r1, , b1] = at(47, 10)
      expect((r0 ?? 0) > (b0 ?? 0) && (b1 ?? 0) > (r1 ?? 0)).toBe(true)
      expect([at(55, 2), at(55, 7)]).toEqual([[255, 0, 0, 255], [255, 255, 255, 255]])
      expect([at(20, 50), at(1, 31)]).toEqual([[0, 255, 0, 255], [255, 255, 255, 255]])
      // A blur spreads blue past the box (less red there) and the white canvas into it (some red).
      const [inside] = at(61, 50)
      const [outside] = at(58, 50)
      expect(inside).toBeGreaterThan(0)
      expect(outside).toBeLessThan(255)
      const row = globalThis.Array.from({ length: 90 }, (_, x) => at(x + 5, 87)[0] ?? 0)
      expect(new Set(row).size).toBeGreaterThan(3)
      expect(Number.ReducerMin.combineAll(row)).toBeLessThan(255)
    }).pipe(Effect.provide(layers)))
})
