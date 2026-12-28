/**
 * A whole scene read, changed and set into another: its parts and what stands on it, a page as a scene, the scene
 * moved, squashed or painted in another look, and where one is placed in the other. On boxes of 10, worked by hand.
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import { box, line, sceneOf, words } from "./paintedMarks.ts"

const near = (found: Scene.Box | Scene.Point | ReadonlyArray<number>, expected: ReadonlyArray<number>, name = "") => {
  const numbers = "x" in found
    ? "width" in found ? [found.x, found.y, found.width, found.height] : [found.x, found.y]
    : found
  expect(numbers.length, name).toBe(expected.length)
  for (const [i, v] of expected.entries()) expect(numbers[i], `${name} ${i}`).toBeCloseTo(v, 9)
}
const small = (id: string, x: number, y: number, more?: Partial<Scene.Rect>) => box(id, [x, y, 10, 10], more)
const moved = (x: number, y = 0): Scene.Matrix => [1, 0, 0, 1, x, y]
const scaled = (by: number, x = 0, y = 0): Scene.Matrix => [by, 0, 0, by, x, y]

describe("a scene and its marks", () => {
  it("are told from anything else, whatever is asked", () => {
    const scene = Scene.empty(10, 20)
    const others: ReadonlyArray<unknown> = [undefined, null, 1, "a", [], {}, () => 0]
    for (const u of [...others, { marks: [], width: 10, height: 20 }]) expect(Scene.isScene(u)).toBe(false)
    expect(Scene.isScene(scene)).toBe(true)
    expect(Scene.isScene({ ...scene, width: 5 })).toBe(true)
    for (const u of [...others, scene, { _tag: "Rect" }, { _tag: "Rect", id: 1 }, { _tag: "Star", id: "a" }]) {
      expect(Scene.isMark(u)).toBe(false)
    }
    for (const _tag of ["Rect", "Ellipse", "Path", "Text", "Icon", "Image"]) {
      expect(Scene.isMark({ _tag, id: "a" }), _tag).toBe(true)
    }
  })

  it("keep what a change of the scene does not name", () => {
    const before = sceneOf([small("a", 0, 0)], { title: "before" })
    const after = Scene.modify(before, (s) => ({ width: s.width / 2, title: "after" }))
    expect(after).toEqual({ ...before, width: 100, title: "after" })
    expect(Scene.isScene(after)).toBe(true)
  })

  it("are found by id, the first of several, and by each part they draw or show", () => {
    const first = small("a", 0, 0, { part: "p" })
    const second = small("a", 20, 0, { parts: ["q", "p"] })
    const s = sceneOf([first, second, small("b", 40, 0)])
    expect(Scene.find(s, "a")).toEqual(Option.some(first))
    expect(Scene.find(s, "p")).toEqual(Option.none())
    expect(Scene.ofPart(s, "p")).toEqual([first, second])
    expect(Scene.ofPart(s, "q")).toEqual([second])
    expect(Scene.ofPart(s, "b")).toEqual([])
  })
})

describe("Scene.parts", () => {
  const names = (marks: ReadonlyArray<Scene.Mark>) => Array.map(Scene.parts(sceneOf(marks)), (p) => p.part)
  const at = (part: string, x: number, y: number) => small(part, x, y, { part })

  it("reads them from the top down, then from the left, to the pixel, then by name", () => {
    expect(names([at("low", 0, 30), at("right", 20, 10.4), at("b", 40, 9.6), at("a", 40, 10), at("left", 0, 10.2)]))
      .toEqual(["left", "right", "a", "b", "low"])
    expect(names([at("b", 9.6, 0), at("a", 10.4, 0), at("c", 9.4, 0)])).toEqual(["c", "a", "b"])
    expect(names([small("no part", 0, 0)])).toEqual([])
  })

  it("calls each by its shape's label, else by its words, else by its own name, and gives the shape's role", () => {
    const said = (part: string, ...lines: ReadonlyArray<string>) =>
      words(`${part} words`, [0, 20], "", { part, lines, widths: Array.map(lines, () => 8), role: "note" })
    const told = Scene.parts(sceneOf([
      said("a", "not", "this"),
      small("a", 0, 0, { part: "a", label: "First", role: "series" }),
      said("b", "two", "lines"),
      small("b", 0, 100, { part: "b", role: "handle" }),
      said("c", "words", "alone"),
      small("d", 0, 200, { part: "d" })
    ]))
    expect(Record.fromIterableWith(told, (p) => [p.part, [p.label, p.role]])).toEqual({
      a: ["First", "series"],
      b: ["two lines", "handle"],
      c: ["words alone", "note"],
      d: ["d", "node"]
    })
  })

  it("boxes all that draws or shows a part, where it is drawn", () => {
    const s = sceneOf([
      small("a", 0, 0, { part: "p", group: "g" }),
      small("b", 20, 0, { parts: ["p", "q"] })
    ], { groups: [{ id: "g", transform: moved(100) }], camera: scaled(2) })
    // From 20 to 110, twice as large.
    const [p, q] = Scene.parts(s)
    near(q?.box ?? [], [40, 0, 20, 20])
    near(p?.box ?? [], [40, 0, 180, 20])
  })
})

describe("Scene.surfaces", () => {
  it("are the tops of boxes and shapes, where they are drawn, from the left", () => {
    const s = sceneOf([
      box("b", [50, 20, 30, 10]),
      box("a", [0, 5, 100, 50], { role: "group" }),
      small("c", 0, 0, { group: "g" }),
      // Nothing to stand on: words, a line, a mark on a thing, and a box that is nowhere.
      words("words", [0, 40], "ab", { role: "node" }),
      line("line", [0, 0], [9, 0]),
      small("tick", 0, 0, { role: "decoration" }),
      small("nowhere", NaN, 0)
    ], { groups: [{ id: "g", transform: moved(20, 7) }], camera: scaled(2) })
    expect(Scene.surfaces(s)).toEqual([
      { id: "a", from: { x: 0, y: 10 }, to: { x: 200, y: 10 } },
      { id: "c", from: { x: 40, y: 14 }, to: { x: 60, y: 14 } },
      { id: "b", from: { x: 100, y: 40 }, to: { x: 160, y: 40 } }
    ])
  })
})

describe("Scene.fromPage", () => {
  const heading = {
    id: "h1",
    viewport: { x: 10, y: -20, width: 100, height: 30 },
    document: { x: 10, y: 400, width: 100, height: 30 },
    name: "Title",
    text: "Title, in full"
  }
  const button = {
    id: "go",
    viewport: { x: 60, y: 50, width: 80, height: 20 },
    document: { x: 60, y: 470, width: 80, height: 20 },
    text: "Go"
  }

  it("draws each box of a page on the screen or in the page, called by its name, else by its text", () => {
    const drawn = (space: "viewport" | "document") => {
      const page = Scene.fromPage([heading, button], space)
      return [page.width, page.height, ...Array.map(page.marks, (m) => [m.id, m.part, m.label, Scene.bounds([m])])]
    }
    expect(drawn("viewport"))
      .toEqual([140, 70, ["h1", "h1", "Title", heading.viewport], ["go", "go", "Go", button.viewport]])
    expect(drawn("document"))
      .toEqual([140, 490, ["h1", "h1", "Title", heading.document], ["go", "go", "Go", button.document]])
  })

  it("has no size without boxes", () => {
    expect(Scene.fromPage([], "document")).toEqual({ ...Scene.empty(0, 0), type: "page" })
  })
})

describe("Scene.deform", () => {
  const flat = { origin: { x: 0, y: 0 }, angle: 0, scale: 1, keep: 0 }
  const drawn = (by: Partial<Scene.Deform>, more?: Partial<Scene.Rect>) =>
    Scene.boundsOf(Scene.deform(sceneOf([small("a", 0, 0, more)]), ["a"], { ...flat, ...by }))
  const cases: ReadonlyArray<readonly [name: string, by: Partial<Scene.Deform>, at: ReadonlyArray<number>]> = [
    ["stretches along its axis alone, keeping nothing", { scale: 2 }, [0, 0, 20, 10]],
    ["narrows as much as it stretches, keeping the area", { scale: 2, keep: 1 }, [0, 0, 20, 5]],
    ["widens as much as it squashes, keeping the area", { scale: 0.5, keep: 1 }, [0, 0, 5, 20]],
    ["narrows by the root, keeping half", { scale: 4, keep: 0.5 }, [0, 0, 40, 5]],
    ["leaves its origin where it is", { scale: 2, keep: 1, origin: { x: 10, y: 10 } }, [-10, 5, 20, 5]],
    // Down the page: twice as high, half as wide, from its top left.
    ["goes along its angle", { scale: 2, keep: 1, angle: 90 }, [0, 0, 5, 20]],
    ["goes along its angle through its origin", { scale: 2, keep: 1, angle: 90, origin: { x: 10, y: 10 } }, [
      5,
      -10,
      5,
      20
    ]],
    // Its foot stays, and its top, 10 higher, leans 10 to the left.
    ["leans from its origin", { skew: 45, origin: { x: 0, y: 10 } }, [-10, 0, 20, 10]],
    // 20 wide, then leaned by 10: leaned first it would be 40.
    ["leans what it has stretched", { scale: 2, skew: 45 }, [0, 0, 30, 10]],
    ["leans by half a turn as by none", { skew: 180 }, [0, 0, 10, 10]]
  ]
  for (const [name, by, at] of cases) {
    it(name, () => {
      near(drawn(by), at)
    })
  }

  it("goes over the map the mark has", () => {
    near(drawn({ scale: 2 }, { transform: moved(5) }), [10, 0, 20, 10])
  })

  it("deforms what is named by id or part, a label with its part, and nothing else", () => {
    const s = sceneOf([
      small("a", 0, 0),
      small("b", 0, 0, { part: "p" }),
      small("c", 0, 0, { part: "q", parts: ["p"] }),
      words("d", [0, 0], "d", { part: "p" }),
      small("e", 0, 0, { group: "p" })
    ])
    const touched = (...names: ReadonlyArray<string>) =>
      Array.flatMap(
        Scene.deform(s, names, { ...flat, scale: 2 }).marks,
        (m) => (m.transform === undefined ? [] : [m.id])
      )
    expect(touched("a")).toEqual(["a"])
    expect(touched("p")).toEqual(["b", "c", "d"])
    expect(touched("a", "q")).toEqual(["a", "c"])
    expect(touched("none")).toEqual([])
  })

  it("leaves a scene as it is by what would flatten it or is no number", () => {
    const s = sceneOf([small("a", 0, 0)])
    const none: ReadonlyArray<Partial<Scene.Deform>> = [
      ...Array.map([0, -1, NaN, Infinity], (scale) => ({ scale })),
      ...Array.map([90, -90, 270, 450, NaN, Infinity], (skew) => ({ skew })),
      { scale: 2, keep: NaN },
      { scale: 2, keep: -2000 }
    ]
    for (const by of none) expect(Scene.deform(s, ["a"], { ...flat, ...by }), `${by.scale} ${by.skew}`).toBe(s)
  })
})

describe("Scene.repaint", () => {
  const shadow = (color: string): Scene.EffectDef => ({ _tag: "Shadow", dx: 1, dy: 1, blur: 1, color })
  const fade = (...colours: ReadonlyArray<string>): Scene.FillDef => ({
    _tag: "LinearGradient",
    angle: 0,
    stops: Array.map(colours, (color, offset) => ({ offset, color }))
  })
  const swatch = (token: "accent" | "canvas" | "danger" | "edge" | "strong" | "success" | "text" | "warning") => ({
    light: Look.standard.light[token],
    dark: Look.standard.dark?.[token]
  })
  const worn = (id: string, paint: Scene.Paint) => small(id, 0, 0, { paint })

  it("defines the fills and effects the scene names, the look's over its own, and drops the rest", () => {
    const look: Look.Look = {
      ...Look.standard,
      defs: {
        fills: { sky: fade("accent"), moon: fade("danger") },
        effects: { lift: shadow("edge"), halo: shadow("success"), other: shadow("danger") }
      }
    }
    const s = sceneOf([
      worn("a", { fill: "sky", stroke: "ground", effect: ["lift", "own"] }),
      worn("b", { fill: "unknown", effect: "unknown" })
    ], {
      groups: [{ id: "g", effect: "halo" }, { id: "h" }],
      defs: {
        fills: { sky: fade("danger"), ground: fade("strong", "warning"), sun: fade("danger") },
        effects: { lift: shadow("danger"), own: shadow("text"), unworn: shadow("danger") }
      }
    })
    const painted = Scene.repaint(s, look)
    expect(painted.defs).toEqual({
      fills: { sky: fade("accent"), ground: fade("strong", "warning") },
      effects: { lift: shadow("edge"), own: shadow("text"), halo: shadow("success") }
    })
    // And the colours of those alone, with the page's and the words'.
    expect(painted.palette).toEqual(
      Record.fromIterableWith(
        ["accent", "canvas", "edge", "strong", "success", "text", "warning"] as const,
        (t) => [t, swatch(t)]
      )
    )
  })

  const filled = (it: Scene.FillDef): Scene.Defs => ({ fills: { it } })
  const effect = (it: Scene.EffectDef): Scene.Defs => ({ effects: { it } })
  const lines = { _tag: "Pattern", kind: "dots", size: 8, color: "edge" } as const
  const sticker = { _tag: "Sticker", width: 2, color: "edge" } as const
  const under = { dx: 0, dy: 0, blur: 1, color: "strong" }
  const defs: ReadonlyArray<readonly [name: string, defs: Scene.Defs, colours: ReadonlyArray<string>]> = [
    ["a gradient's stops", filled(fade("edge", "strong")), ["edge", "strong"]],
    ["a pattern's lines", filled(lines), ["edge"]],
    ["a pattern's lines and ground", filled({ ...lines, background: "muted" }), ["edge", "muted"]],
    ["a sticker's outline", effect(sticker), ["edge"]],
    ["a sticker's outline and shadow", effect({ ...sticker, shadow: under }), ["edge", "strong"]],
    ["a glow", effect({ _tag: "Glow", blur: 2, color: "accent" }), ["accent"]],
    ["grain's specks", effect({ _tag: "Grain", amount: 1, color: "grid" }), ["grid"]],
    ["grain with no colour", effect({ _tag: "Grain", amount: 1 }), []],
    ["a blur", effect({ _tag: "Blur", radius: 2 }), []]
  ]
  for (const [name, own, colours] of defs) {
    it(`gives the palette the colours of ${name}`, () => {
      const painted = Scene.repaint(sceneOf([worn("a", { fill: "it", effect: "it" })], { defs: own }), Look.standard)
      expect(Array.sort(Record.keys(painted.palette), Order.String))
        .toEqual(Array.sort(["canvas", "text", ...colours], Order.String))
    })
  }

  it("has no defs left where the scene names none", () => {
    expect(Scene.repaint(sceneOf([worn("a", { fill: "accent" })]), Look.standard)).not.toHaveProperty("defs")
    const named = sceneOf([worn("a", { fill: "accent" })], { defs: { fills: { sky: fade("danger") } } })
    expect(Scene.repaint(named, Look.standard).defs).toBeUndefined()
  })
})

describe("Scene.translate", () => {
  it("moves all that is drawn and every point by as much, whatever holds it", () => {
    const s = sceneOf([
      small("loose", 0, 0),
      small("held", 0, 0, { group: "out" }),
      small("deep", 0, 0, { group: "in" }),
      small("astray", 0, 0, { group: "none" }),
      small("orphan", 0, 0, { group: "left" })
    ], {
      groups: [{ id: "out", transform: moved(5) }, { id: "in", parent: "out", transform: scaled(2) }, {
        id: "left",
        parent: "none"
      }],
      points: { hand: { x: 1, y: 2 } }
    })
    const after = Scene.translate(s, { x: 10, y: 20 })
    const at = (id: string) => Scene.boundsOf(after, [id])
    near(at("loose"), [10, 20, 10, 10])
    near(at("held"), [15, 20, 10, 10])
    near(at("deep"), [15, 20, 20, 20])
    near(at("astray"), [10, 20, 10, 10])
    near(at("orphan"), [10, 20, 10, 10])
    expect(after.points).toEqual({ hand: { x: 11, y: 22 } })
  })

  it("moves a mark and a group that turn about a point of the page, the point with them", () => {
    // Half a turn about (0, 4) takes the box from (0, 0) to (10, 10) to the one from (-10, -2) to (0, 8).
    const turned: Scene.Pose = { rotate: 180, origin: { x: 0, y: 4 } }
    const s = sceneOf([
      small("a", 0, 0, { pose: turned }),
      small("mapped", 0, 0, { pose: turned, transform: moved(0) }),
      small("held", 0, 0, { group: "g" }),
      small("inner", 0, 0, { group: "in" })
    ], { groups: [{ id: "g", pose: turned }, { id: "out" }, { id: "in", parent: "out", pose: turned }] })
    const after = Scene.translate(s, { x: 100, y: 7 })
    for (const id of ["a", "mapped", "held", "inner"]) {
      near(Scene.boundsOf(s, [id]), [-10, -2, 10, 10], id)
      near(Scene.boundsOf(after, [id]), [90, 5, 10, 10], id)
    }
  })

  it("leaves a pose about a spot of its own box as it is, since the box moves", () => {
    const corner: Scene.Pose = { rotate: 180, origin: "bottom-right" }
    const after = Scene.translate(sceneOf([small("a", 0, 0, { pose: corner })]), { x: 100, y: 7 })
    near(Scene.boundsOf(after, ["a"]), [110, 17, 10, 10])
  })

  it("takes along what a mark in no group is cut to", () => {
    const cut = small("a", 0, 0, { clip: { _tag: "Rect", x: 2, y: 0, width: 3, height: 4 } })
    near(Scene.boundsOf(Scene.translate(sceneOf([cut]), { x: 100, y: 7 }), ["a"]), [102, 7, 3, 4])
  })
})

describe("where a scene is placed in another", () => {
  // Turned a quarter, what was 10 to the right of the origin is 10 below it.
  const at = { x: 100, y: 50, scale: 2, rotate: 90 }
  const prop = sceneOf([small("m", 0, 0), small("n", 20, 0, { group: "arm" })], {
    points: { grip: { x: 10, y: 0 } },
    groups: [{ id: "arm" }],
    palette: { accent: { light: "red" }, own: { light: "green" } }
  })

  it("is a map that scales, turns, then moves", () => {
    near(Scene.matrixOf(at), [0, 2, -2, 0, 100, 50])
    near(Scene.matrixOf({ x: 1, y: 2, scale: 1, rotate: 0 }), [1, 0, 0, 1, 1, 2])
  })

  it("puts its named point there, or its origin when none is named or it has no such point", () => {
    const origin = (by?: string) => Scene.placementOf(prop, { at, by })
    const { x, y, ...rest } = origin("grip")
    near([x, y], [100, 30])
    expect(rest).toEqual({ scale: 2, rotate: 90 })
    near(origin(), [100, 50])
    near(origin("none"), [100, 50])
  })

  it("draws it there as one, as opaque as asked, its points along with it", () => {
    const host = sceneOf([small("m", 0, 0)], {
      palette: { accent: { light: "blue" } },
      points: { grip: { x: 1, y: 1 } }
    })
    const placed = Scene.place(host, prop, { id: "prop", transform: scaled(2, 100, 50), opacity: 0.5 })
    near(Scene.boundsOf(placed, ["m"]), [0, 0, 10, 10])
    near(Scene.boundsOf(placed, ["prop/m"]), [100, 50, 20, 20])
    near(Scene.boundsOf(placed, ["prop/n"]), [140, 50, 20, 20])
    near(Scene.boundsOf(placed, ["prop"]), [100, 50, 60, 20])
    expect(Array.map(placed.marks, (m) => Scene.effectiveOpacity(placed, m))).toEqual([1, 0.5, 0.5])
    expect(placed.points).toEqual({ grip: { x: 1, y: 1 }, "prop/grip": { x: 120, y: 50 } })
    // The host's own colour under a name holds, and the guest's others come along.
    expect(placed.palette).toEqual({ accent: { light: "blue" }, own: { light: "green" } })
    expect(placed).not.toHaveProperty("defs")
  })
})

describe("Scene.surfaceUnder", () => {
  const flat = (id: string, y: number) => ({ id, from: { x: 0, y }, to: { x: 10, y } })
  const under = (
    surfaces: ReadonlyArray<Scene.Spanning & { readonly id: string }>,
    x: number,
    y: number,
    slop?: number
  ) => Option.map(Scene.surfaceUnder(surfaces, { x, y }, { slop }), (s) => [s.id, s.y])

  it("is the nearest at or below the point", () => {
    const floors = [flat("low", 90), flat("mid", 50), flat("high", 10), flat("lowest", 99)]
    expect(under(floors, 5, 20)).toEqual(Option.some(["mid", 50]))
    expect(under(floors, 5, 50)).toEqual(Option.some(["mid", 50]))
    expect(under(floors, 5, 60)).toEqual(Option.some(["low", 90]))
    expect(under(floors, 5, 101)).toEqual(Option.none())
    expect(under([], 5, 0)).toEqual(Option.none())
  })

  it("may be a pixel above it, or as much as is given", () => {
    expect(under([flat("a", 49)], 5, 50)).toEqual(Option.some(["a", 49]))
    expect(under([flat("a", 48.9)], 5, 50)).toEqual(Option.none())
    expect(under([flat("a", 45)], 5, 50, 5)).toEqual(Option.some(["a", 45]))
    expect(under([flat("a", 49.9)], 5, 50, 0)).toEqual(Option.none())
    expect(under([flat("a", 50)], 5, 50, 0)).toEqual(Option.some(["a", 50]))
  })

  it("covers the point from one end to the other", () => {
    for (const x of [0, 5, 10]) expect(under([flat("a", 9)], x, 0), `${x}`).toEqual(Option.some(["a", 9]))
    for (const x of [-0.1, 10.1, NaN]) expect(under([flat("a", 9)], x, 0), `${x}`).toEqual(Option.none())
  })

  it("is as high as the slope is there, whichever way it is written", () => {
    // Down 40 over 20 across: a quarter along, 10 below its start.
    const top = { x: 10, y: 100 }
    const foot = { x: 30, y: 140 }
    expect(under([{ id: "down", from: top, to: foot }], 15, 0)).toEqual(Option.some(["down", 110]))
    expect(under([{ id: "up", from: foot, to: top }], 15, 0)).toEqual(Option.some(["up", 110]))
    // Upright, it has a height all the same.
    const wall = Option.getOrThrow(under([{ id: "wall", from: { x: 5, y: 0 }, to: { x: 5, y: 9 } }], 5, 0))
    expect(wall[1]).toBeGreaterThanOrEqual(0)
    expect(wall[1]).toBeLessThanOrEqual(9)
  })

  it("takes its surfaces first or last", () => {
    const floors = [flat("a", 9), flat("b", 20)]
    expect(Scene.surfaceUnder({ x: 5, y: 15 })(floors)).toEqual(Option.some({ ...flat("b", 20), y: 20 }))
    expect(Scene.surfaceUnder({ x: 5, y: 15 }, { slop: 6 })(floors)).toEqual(Option.some({ ...flat("a", 9), y: 9 }))
  })
})
