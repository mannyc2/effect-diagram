/**
 * What `Png.write` hands a rasterizer that draws in layers and keeps of each only what lies near its canvas: what fades,
 * is cut or is filtered is left out where none of it shows, and cut to what may show where it reaches far. Read from the
 * SVG's text, with a rasterizer of the test's own; the whole library's `Near` test compares the pixels.
 */
import * as Png from "@effect-diagram/render/Png"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type { Node } from "./svgText.ts"
import { drawn, every, holding, named, read, rect, sceneOf } from "./svgText.ts"

/** What the rasterizer is handed for a scene, 200 × 120 px drawn at one device pixel each. */
const near = (marks: ReadonlyArray<Scene.Mark>, over: Partial<Scene.Scene> = {}) =>
  Effect.gen(function*() {
    const seen: Array<string> = []
    const rasterizer = Png.Rasterizer.of({
      rasterize: (svg) => Effect.sync(() => (seen.push(svg), new Uint8Array()))
    })
    yield* Png.write(sceneOf(marks, over), { scale: 1 }).pipe(
      Effect.provideService(Png.Rasterizer, rasterizer),
      Effect.provide(Text.layerFontsBuiltin)
    )
    return read(seen[0] ?? "")
  })

/** The marks a drawing holds, by id. */
const marksIn = (root: Node) => Array.flatMap(every(root), (n) => Array.fromNullishOr(n.attributes["data-mark"]))

/** The box a filter draws in, as px. */
const regionOf = (filter: Node | undefined) => {
  const { filterUnits, height, width, x, y } = filter?.attributes ?? {}
  expect(filterUnits).toBe("userSpaceOnUse")
  return { x: Number(x), y: Number(y), right: Number(x) + Number(width), bottom: Number(y) + Number(height) }
}

const faded = { opacity: 0.5 }

describe("a faded mark", () => {
  const places: ReadonlyArray<readonly [string, Partial<Omit<Scene.Rect, "_tag">>, boolean]> = [
    ["on the canvas", {}, true],
    ["over its left edge", { x: -55 }, true],
    ["over its bottom edge", { y: 115 }, true],
    ["left of it", { x: -80 }, false],
    ["right of it", { x: 220 }, false],
    ["above it", { y: -60 }, false],
    ["below it", { y: 140 }, false],
    ["moved onto it by its own map", { x: 500, transform: [1, 0, 0, 1, -450, 0] }, true],
    ["moved off it by its own map", { transform: [1, 0, 0, 1, 0, 450] }, false]
  ]
  for (const [where, over, is] of places) {
    it.effect(`is ${is ? "written" : "left out"} ${where}`, () =>
      Effect.gen(function*() {
        const root = yield* near([rect({ ...over, paint: { ...faded } }), rect({ id: "plain" })])
        expect(marksIn(root)).toEqual(is ? ["box", "plain"] : ["plain"])
      }))
  }

  it.effect("is turned past a corner of the canvas, the box around it over the edge: left out", () =>
    Effect.gen(function*() {
      // A strip along x + y = -40, turned 45° about its middle: the box around it holds the corner (0, 0).
      const strip = rect({ x: -120, y: -25, width: 200, height: 10, pose: { rotate: -45 }, paint: { ...faded } })
      expect(marksIn(yield* near([strip]))).toEqual([])
      expect(marksIn(yield* near([{ ...strip, x: -80, y: 15 }]))).toEqual(["box"])
    }))
})

describe("a plain mark", () => {
  it.effect("is written wherever it is: it is drawn in no layer of its own", () =>
    Effect.gen(function*() {
      expect(marksIn(yield* near([rect({ x: 5000 })]))).toEqual(["box"])
      expect(marksIn(yield* near([rect({ x: 5000, group: "g" })], { groups: [{ id: "g" }] }))).toEqual(["box"])
    }))
})

describe("a faded mark that reaches far", () => {
  it.effect("is cut to about the canvas where it ends past two of it, its fade on what holds it", () =>
    Effect.gen(function*() {
      const root = yield* near([rect({ x: -1000, y: -900, width: 3000, height: 2000, paint: { ...faded } })])
      const own = drawn(root, "box")
      const cut = holding(root, own)
      expect([own.attributes["opacity"], cut.attributes["opacity"]]).toEqual([undefined, "0.5"])
      const { bottom, right, x, y } = regionOf(named(root, cut, "filter"))
      // All of the canvas, and no farther past it than a tenth.
      expect([x <= 0, y <= 0, right >= 200, bottom >= 120]).toEqual([true, true, true, true])
      expect([x >= -20, y >= -12, right <= 220, bottom <= 132]).toEqual([true, true, true, true])
      // As far past it on one side as on the other: about the canvas's middle.
      expect([(x + right) / 2, (y + bottom) / 2]).toEqual([expect.closeTo(100, 1), expect.closeTo(60, 1)])
    }))

  it.effect("is written whole where it ends within two of it", () =>
    Effect.gen(function*() {
      const ends = (right: number, bottom: number) =>
        Effect.map(
          near([rect({ x: 10, y: 10, width: right - 10, height: bottom - 10, paint: { ...faded } })]),
          (root) => drawn(root, "box").attributes["opacity"]
        )
      expect(yield* ends(390, 230)).toBe("0.5")
      expect(yield* ends(410, 230)).toBeUndefined()
      expect(yield* ends(390, 250)).toBeUndefined()
    }))

  it.effect("is cut where it ends past one of it, in a layer within another", () =>
    Effect.gen(function*() {
      const groups = [{ id: "g", opacity: 0.8 }]
      const inGroup = (width: number) =>
        Effect.map(near([rect({ width, group: "g", paint: { ...faded } })], { groups }), (root) =>
          drawn(root, "box").attributes["opacity"])
      expect(yield* inGroup(150)).toBe("0.5")
      expect(yield* inGroup(250)).toBeUndefined()
    }))
})

describe("a mark that shows less than its box, or more", () => {
  const words = (x: number): Scene.Text => ({
    _tag: "Text",
    id: "words",
    role: "label",
    x,
    y: 60,
    lines: ["far"],
    widths: [30],
    font: { family: "Inter", size: 20 },
    anchor: "start",
    paint: { ...faded }
  })

  it.effect("is written for words whose letters may lean onto the canvas, by half their size", () =>
    Effect.gen(function*() {
      expect(marksIn(yield* near([words(208)]))).toEqual(["words"])
      expect(marksIn(yield* near([words(220)]))).toEqual([])
    }))

  it.effect("is left out for a picture whose box is off the canvas, though what is cropped of it is not", () =>
    Effect.gen(function*() {
      // 400 × 100 covers a box 60 × 40 at 160 × 40: 50 px past it on each side, so it starts at 170.
      const picture = (x: number): Scene.Image => ({
        _tag: "Image",
        id: "photo",
        role: "node",
        x,
        y: 20,
        width: 60,
        height: 40,
        href: "data:image/png;base64,iVBORw0KGgo=",
        natural: { width: 400, height: 100 }
      })
      expect(marksIn(yield* near([picture(220)]))).toEqual([])
      expect(marksIn(yield* near([picture(190)]))).toEqual(["photo"])
    }))
})

describe("a plain mark that ends past the canvas, in a group", () => {
  const wide = rect({ id: "wide", width: 250, group: "g" })
  const other = (over: Partial<Omit<Scene.Rect, "_tag">>) => rect({ id: "other", group: "g", ...over })
  const line = (size: number): Scene.Text => ({
    _tag: "Text",
    id: "line",
    role: "label",
    group: "g",
    x: 5,
    y: 90,
    lines: ["A"],
    widths: [size / 2],
    font: { family: "Inter", size },
    anchor: "start"
  })
  const soft = { effects: { soft: { _tag: "Blur", radius: 3 } } } as const
  const clip: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 90, height: 70 }
  const cases: ReadonlyArray<readonly [string, Omit<Scene.Group, "id">, ReadonlyArray<Scene.Mark>, boolean]> = [
    ["that is no layer", {}, [wide], false],
    ["that fades: one layer", { opacity: 0.5 }, [wide], false],
    ["that fades beside a plain one", { opacity: 0.5 }, [wide, other({})], false],
    ["that fades and is filtered: two layers", { opacity: 0.5, effect: "soft" }, [wide], true],
    ["that is cut and blended: two layers", { clip, blend: "screen" }, [wide], true],
    ["that fades beside one that fades too", { opacity: 0.5 }, [wide, other({ paint: { ...faded } })], true],
    ["that fades beside one that is cut", { opacity: 0.5 }, [wide, other({ clip })], true],
    ["that fades beside one that is filtered", { opacity: 0.5 }, [wide, other({ paint: { effect: "soft" } })], true],
    ["that fades, around one that fades too", { opacity: 0.5 }, [wide, other({ group: "in" })], true],
    // A line 75 px high is over half the canvas's height, one 37.5 px high is not.
    ["that fades beside words of 60 px", { opacity: 0.5 }, [wide, line(60)], true],
    ["that fades beside words of 30 px", { opacity: 0.5 }, [wide, line(30)], false]
  ]
  for (const [where, group, marks, cut] of cases) {
    it.effect(`is ${cut ? "cut" : "written as it is"} in one ${where}`, () =>
      Effect.gen(function*() {
        const root = yield* near(marks, {
          groups: [{ id: "g", ...group }, { id: "in", parent: "g", opacity: 0.5 }],
          defs: soft
        })
        const around = holding(root, drawn(root, "wide")).attributes
        expect([around["data-group"], around["filter"] === undefined]).toEqual(cut ? [undefined, false] : ["g", true])
      }))
  }
})

describe("a group drawn as one layer", () => {
  const groups: ReadonlyArray<Scene.Group> = [{ id: "g", opacity: 0.5 }]

  it.effect("holds those of its marks that show", () =>
    Effect.gen(function*() {
      const marks = [rect({ group: "g" }), rect({ id: "far", x: 900, group: "g" })]
      expect(marksIn(yield* near(marks, { groups }))).toEqual(["box"])
    }))

  it.effect("is not written where none do", () =>
    Effect.gen(function*() {
      const root = yield* near([rect({ x: 900, group: "g" })], { groups })
      expect(Array.filter(every(root), (n) => n.attributes["data-group"] !== undefined)).toEqual([])
    }))

  it.effect("holds what shows through the camera and its own map", () =>
    Effect.gen(function*() {
      // Ten times as large, the canvas shows 100–120 across and 50–62 down.
      const camera: Scene.Matrix = [10, 0, 0, 10, -1000, -500]
      const small = { width: 4, height: 2, group: "g" }
      const marks = [
        rect({ id: "seen", x: 110, y: 55, ...small }),
        rect({ id: "left", x: 90, y: 55, ...small }),
        rect({ id: "low", x: 110, y: 70, ...small })
      ]
      expect(marksIn(yield* near(marks, { groups, camera }))).toEqual(["seen"])
      // The group moved 20 px right: what was left of what shows is in it, and what was in it is past it.
      const moved: ReadonlyArray<Scene.Group> = [{ id: "g", opacity: 0.5, transform: [1, 0, 0, 1, 20, 0] }]
      expect(marksIn(yield* near(marks, { groups: moved, camera }))).toEqual(["left"])
    }))

  it.effect("keeps a mark off the canvas that its effects may bring onto it, and no farther one", () =>
    Effect.gen(function*() {
      // A blur of 10 px reads 30 px past what it draws.
      const defs = { effects: { soft: { _tag: "Blur", radius: 10 } } } as const
      const marks = [rect({ id: "beside", x: 220, group: "g" }), rect({ id: "far", x: 330, group: "g" })]
      expect(marksIn(yield* near(marks, { groups: [{ id: "g", effect: "soft" }], defs }))).toEqual(["beside"])
      // One of 40 px reads 120 px past it: as far as to 310, 110 px off the canvas.
      const wide = { effects: { soft: { _tag: "Blur", radius: 40 } } } as const
      const farther = [rect({ id: "beside", x: 310, group: "g" }), rect({ id: "far", x: 480, group: "g" })]
      expect(marksIn(yield* near(farther, { groups: [{ id: "g", effect: "soft" }], defs: wide }))).toEqual(["beside"])
    }))
})

describe("a mark's effects", () => {
  const defs = { effects: { soft: { _tag: "Blur", radius: 3 } } } as const

  it.effect("draw in a region told in px, their reach around the mark", () =>
    Effect.gen(function*() {
      // Three sigmas and a px: 10 px around (11, 23)–(71, 63).
      const root = yield* near([rect({ paint: { effect: "soft" } })], { defs })
      expect(regionOf(named(root, holding(root, drawn(root, "box")), "filter"))).toEqual({
        x: 1,
        y: 13,
        right: 81,
        bottom: 73
      })
    }))

  it.effect("draw in no more of it than may show", () =>
    Effect.gen(function*() {
      const root = yield* near([rect({ width: 5000, paint: { effect: "soft" } })], { defs })
      const { right, x } = regionOf(named(root, holding(root, drawn(root, "box")), "filter"))
      expect([x, right >= 200, right <= 300]).toEqual([1, true, true])
    }))
})
