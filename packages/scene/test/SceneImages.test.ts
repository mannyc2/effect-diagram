/**
 * Pictures and what else a frame needs before it is drawn: which addresses an image may load, where its picture sits in
 * its box by CSS's `object-fit` and `object-position`, and the faces, pictures and grain some scenes ask for. The
 * picture is 200 by 100 in a box of 100, so that what is halved, cut or left over shows.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { box, sceneOf, words } from "./paintedMarks.ts"

const image = (more?: Partial<Scene.Image>): Scene.Image => ({
  _tag: "Image",
  id: "photo",
  role: "node",
  href: "cat.png",
  x: 10,
  y: 20,
  width: 100,
  height: 100,
  ...more
})
const frame = { x: 10, y: 20, width: 100, height: 100 }
const wide = { width: 200, height: 100 }
const high = { width: 100, height: 200 }

describe("an address an image may load", () => {
  const data = "iVBORw0KGgo="
  const taken: ReadonlyArray<readonly [what: string, hrefs: ReadonlyArray<string>]> = [
    ["from the web", ["https://example.com/a.png", "http://example.com", "HTTPS://EXAMPLE.COM/A.PNG"]],
    ["by a path of its own", ["a.png", "./a.png", "../b/a.png", "/a.png", "a.png?v=1#top", "b/c:d.png", "é.png"]],
    ["by an asset's id", ["asset:cat", "asset:a/b", "ASSET:cat"]],
    ["as the picture's own bytes", [
      ...Array.map(["png", "jpeg", "webp", "gif", "avif"], (kind) => `data:image/${kind};base64,${data}`),
      "data:image/png;base64,AAAA",
      "data:image/png;base64,AA+/AA=="
    ]]
  ]
  for (const [what, hrefs] of taken) {
    it(`names a picture ${what}`, () => {
      for (const href of hrefs) expect(Scene.safeImageHref(href)).toEqual(Option.some(href))
    })
  }

  const refused: ReadonlyArray<readonly [what: string, hrefs: ReadonlyArray<string>]> = [
    ["nothing", [""]],
    ["a part of the page", ["#", "#cat"]],
    ["a host without its scheme", ["//example.com/a.png"]],
    ["the web without a host", ["https://", "http:///a.png", "https:a.png"]],
    ["another scheme", ["javascript:alert(1)", "file:///a.png", "blob:a", "x-y.z+1:a", "JavaScript:a"]],
    ["an asset without an id", ["asset:"]],
    ["an SVG, which may hold a script", [`data:image/svg+xml;base64,${data}`, "data:image/svg+xml,<svg/>"]],
    ["bytes that are no picture, or not in base64", [
      `data:text/html;base64,${data}`,
      `data:image/png,${data}`,
      "data:image/png;base64,",
      "data:image/png;base64,AA*A",
      "data:image/png;base64,A==="
    ]],
    ["what would end the attribute it is written in, or a control", [
      ...Array.map(
        [" ", "\"", "'", "<", ">", "`", "\\", "\t", "\n", "\u0000", "\u001f", "\u007f", "\u009f"],
        (c) => `a${c}.png`
      ),
      " https://example.com/a.png"
    ]]
  ]
  for (const [what, hrefs] of refused) {
    it(`is not ${what}`, () => {
      for (const href of hrefs) expect(Scene.safeImageHref(href), href).toEqual(Option.none())
    })
  }
})

describe("where a picture sits in its box", () => {
  type Placed = readonly [
    name: string,
    of: Partial<Scene.Image>,
    rect: readonly [number, number, number, number],
    cut: boolean
  ]
  const places: ReadonlyArray<Placed> = [
    // As large as covers the box, 200 by 100: 100 over across, shared out by the focus.
    ["covers it from the middle, cut to it", { natural: wide }, [-40, 20, 200, 100], true],
    ["covers it from its left", { natural: wide, focus: [0, 0] }, [10, 20, 200, 100], true],
    ["covers it from its right", { natural: wide, focus: [1, 1] }, [-90, 20, 200, 100], true],
    ["covers it from its top, when it is higher", { natural: high, focus: [1, 0] }, [10, 20, 100, 200], true],
    ["covers it from a quarter down", { natural: high, focus: [0, 0.25] }, [10, -5, 100, 200], true],
    // As large as fits in it, 100 by 50: 50 left over down.
    ["is held in its middle", { natural: wide, fit: "contain" }, [10, 45, 100, 50], false],
    ["is held at its top", { natural: wide, fit: "contain", focus: [1, 0] }, [10, 20, 100, 50], false],
    ["is held at its right", { natural: high, fit: "contain", focus: [1, 0] }, [60, 20, 50, 100], false],
    ["fills it when it is as wide as high", { natural: { width: 1, height: 1 } }, [10, 20, 100, 100], false],
    ["is stretched over it", { natural: wide, fit: "fill" }, [10, 20, 100, 100], false],
    ["is sat by a focus past an end as by that end", { natural: wide, focus: [-3, 9] }, [10, 20, 200, 100], true],
    ["is sat by a focus that is no number as by the middle", { natural: wide, focus: [NaN, 0] }, [
      -40,
      20,
      200,
      100
    ], true],
    // Under a hundredth of a pixel is not seen: no cut to write.
    [
      "is not cut for a hair",
      { natural: { width: 100.004, height: 100 }, focus: [0, 0] },
      [10, 20, 100.004, 100],
      false
    ]
  ]
  for (const [name, of, [x, y, width, height], cut] of places) {
    it(name, () => {
      const placed = Scene.placeImage(image(of))
      expect(placed.rect.x).toBeCloseTo(x, 9)
      expect(placed.rect.y).toBeCloseTo(y, 9)
      expect(placed.rect.width).toBeCloseTo(width, 9)
      expect(placed.rect.height).toBeCloseTo(height, 9)
      expect(placed.aspect).toBe("none")
      expect(placed.clip).toEqual(cut ? { box: frame, radius: 0 } : undefined)
    })
  }

  it("is left to whoever draws it while its own size is not known, its focus to the nearest third", () => {
    const aspect = (more: Partial<Scene.Image>) => {
      const placed = Scene.placeImage(image(more))
      expect(placed.rect).toEqual(frame)
      expect(placed.clip).toBeUndefined()
      return placed.aspect
    }
    expect(aspect({})).toBe("xMidYMid slice")
    expect(aspect({ fit: "contain" })).toBe("xMidYMid meet")
    expect(aspect({ fit: "fill", focus: [0, 0] })).toBe("none")
    expect(aspect({ focus: [0.33, 0.34] })).toBe("xMinYMid slice")
    expect(aspect({ focus: [0.66, 0.67] })).toBe("xMidYMax slice")
    // A side that is no size of a picture is as good as none given.
    for (const side of [0, -1, NaN, Infinity]) {
      expect(aspect({ natural: { width: side, height: 100 } }), `${side}`).toBe("xMidYMid slice")
      expect(aspect({ natural: { width: 100, height: side } }), `${side}`).toBe("xMidYMid slice")
    }
  })

  it("has round corners up to half its box's shorter side", () => {
    const cut = (more: Partial<Scene.Image>) => Scene.placeImage(image(more)).clip
    const low = { ...frame, height: 40 }
    expect(cut({ radius: 5 })).toEqual({ box: frame, radius: 5 })
    expect(cut({ radius: 60 })).toEqual({ box: frame, radius: 50 })
    expect(cut({ radius: 60, height: 40 })).toEqual({ box: low, radius: 20 })
    expect(cut({ radius: 60, width: 30 })).toEqual({ box: { ...frame, width: 30 }, radius: 15 })
    expect(cut({ radius: 5, natural: wide, fit: "contain" })).toEqual({ box: frame, radius: 5 })
    expect(cut({ radius: -5 })).toBeUndefined()
  })

  it("has no size in a box of none", () => {
    expect(Scene.placeImage(image({ width: -5, height: -5 })).rect).toEqual({ x: 10, y: 20, width: 0, height: 0 })
  })
})

describe("Scene.manifestOf", () => {
  const scaled = (by: number): Scene.Matrix => [by, 0, 0, by, 0, 0]
  const images = (scenes: ReadonlyArray<Scene.Scene>) => Array.fromIterable(Scene.manifestOf(scenes).images)
  const small = (more?: Partial<Scene.Image>) => image({ width: 20, height: 10, ...more })

  it("asks for nothing for scenes that need nothing, and says so of frames it was not shown only when told", () => {
    const none = { fonts: [], images: new Map(), grains: [], dynamic: false }
    expect(Scene.manifestOf([])).toEqual(none)
    expect(Scene.manifestOf([sceneOf([box("a", [0, 0, 10, 10])])])).toEqual(none)
    expect(Scene.manifestOf([], true)).toEqual({ ...none, dynamic: true })
  })

  it("asks for a picture at the size it is drawn, through its maps, the camera and the fit", () => {
    const empty = Scene.empty(100, 100)
    const s = sceneOf([small({ transform: scaled(2), group: "g" })], {
      groups: [{ id: "g", transform: scaled(5) }],
      camera: scaled(3),
      fit: { ...empty.fit, scale: 0.5 }
    })
    // 2 · 5 · 3 · ½ = 15 times its own.
    expect(images([s])).toEqual([["cat.png", { width: 300, height: 150 }]])
    // A turn makes it no larger.
    const turned = images([sceneOf([small({ pose: { rotate: 30, scale: 2 } })])])[0]?.[1]
    expect(turned?.width).toBeCloseTo(40, 9)
    expect(turned?.height).toBeCloseTo(20, 9)
  })

  it("asks for each picture once, at the most it is drawn across and down in any scene", () => {
    const one = sceneOf([small(), small({ id: "b", width: 5, height: 40 }), small({ id: "c", href: "dog.png" })])
    const two = sceneOf([small({ width: 30, height: 1 })])
    expect(images([one, two])).toEqual([
      ["cat.png", { width: 30, height: 40 }],
      ["dog.png", { width: 20, height: 10 }]
    ])
  })

  it("asks for each face once: a family in a weight and a style, whatever its size", () => {
    const said = (id: string, more: Partial<Text.Font>) =>
      words(id, [0, 20], "ab", { font: { family: "Geist", size: 12, ...more } })
    const s = sceneOf([
      said("a", {}),
      said("b", { size: 30, weight: 400, style: "normal" }),
      said("c", { weight: 700 }),
      said("d", { style: "italic" }),
      said("e", { family: "Inter" }),
      said("f", { weight: 700, size: 9 })
    ])
    expect(Array.map(Scene.manifestOf([s, s]).fonts, (f) => [f.family, f.weight ?? 400, f.style ?? "normal"])).toEqual([
      ["Geist", 400, "normal"],
      ["Geist", 700, "normal"],
      ["Geist", 400, "italic"],
      ["Inter", 400, "normal"]
    ])
  })

  it("asks for each grain a mark or a group wears once, by its size and seed, where there is any", () => {
    const effects: Record<string, Scene.EffectDef> = {
      plain: { _tag: "Grain", amount: 0.5 },
      again: { _tag: "Grain", amount: 1, size: 1, seed: 0, color: "text" },
      coarse: { _tag: "Grain", amount: 0.01, size: 4, seed: 7 },
      other: { _tag: "Grain", amount: 0.5, seed: 7 },
      none: { _tag: "Grain", amount: 0, size: 9, seed: 9 },
      unworn: { _tag: "Grain", amount: 1, size: 8, seed: 8 },
      lift: { _tag: "Shadow", dx: 1, dy: 1, blur: 1, color: "text" }
    }
    const worn = (id: string, effect: string | ReadonlyArray<string>) => box(id, [0, 0, 10, 10], { paint: { effect } })
    const marks = [worn("a", "plain"), worn("b", ["lift", "again", "coarse"]), worn("c", ["none", "unknown"])]
    const s = sceneOf(marks, { groups: [{ id: "g", effect: "other" }, { id: "h" }], defs: { effects } })
    expect(Scene.manifestOf([s]).grains).toEqual([[1, 0], [4, 7], [1, 7]])
    expect(Scene.manifestOf([sceneOf(marks)]).grains).toEqual([])
  })
})
