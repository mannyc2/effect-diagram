/** Groups, poses and the camera: where marks are drawn, what queries see, what writers nest and what the lint says. */
import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"
import * as Transition from "effect-diagram/Transition"
import * as Viewport from "effect-diagram/Viewport"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { placed } from "../../scene/src/internal/scene/space.ts"

const rect = (id: string, x: number, y: number, more: Partial<Scene.Rect> = {}): Scene.Rect => ({
  _tag: "Rect",
  id,
  part: id,
  role: "node",
  x,
  y,
  width: 100,
  height: 50,
  ...more
})
const text = (id: string, x: number, y: number, more: Partial<Scene.Text> = {}): Scene.Text => ({
  _tag: "Text",
  id,
  role: "label",
  x,
  y,
  lines: ["label"],
  widths: [34],
  font: { family: "Geist ED", size: 14 },
  anchor: "start",
  ...more
})
const base = { ...Scene.empty(300, 200), palette: { canvas: { light: "#ffffff" }, text: { light: "#1a2028" } } }
const make = (marks: ReadonlyArray<Scene.Mark>, more: Partial<Scene.Scene> = {}): Scene.Scene => ({
  ...base,
  marks,
  ...more
})
const near = (actual: ReadonlyArray<number>, expected: ReadonlyArray<number>) => {
  expect(actual).toHaveLength(expected.length)
  Array.forEach(expected, (v, i) => expect(actual[i]).toBeCloseTo(v, 9))
}
const nearBox = (actual: Scene.Box, expected: Scene.Box) =>
  near([actual.x, actual.y, actual.width, actual.height], [expected.x, expected.y, expected.width, expected.height])
/** The `<g>`s, their ends and the marks of an SVG, in order. */
const shape = (svg: string) => Option.getOrElse(String.match(svg, /<g[^>]*>|<\/g>|data-mark="[^"]*"/g), () => [])

describe("poses and groups", () => {
  it("poses a mark about its box: a quarter turn about its centre", () => {
    const bar = rect("bar", 0, 0, { height: 20, pose: { rotate: 90 } })
    const scene = make([bar])
    near(Scene.worldTransform(scene, bar), [0, 1, -1, 0, 60, -40])
    nearBox(Scene.boundsOf(scene, ["bar"]), { x: 40, y: -40, width: 20, height: 100 })
    // Moved after the turn, and about a named spot of its box.
    const corner = rect("c", 0, 0, { pose: { scale: 2, origin: "top-left", x: 10 } })
    nearBox(Scene.boundsOf(make([corner]), ["c"]), { x: 10, y: 0, width: 200, height: 100 })
  })

  it("composes groups from the innermost out, each posed about the box of what it holds", () => {
    const a = rect("a", 10, 10, { width: 10, height: 10, group: "inner" })
    const scene = make([a], {
      groups: [{ id: "outer", transform: [1, 0, 0, 1, 100, 0] }, {
        id: "inner",
        parent: "outer",
        transform: [2, 0, 0, 2, 0, 0]
      }]
    })
    near(Scene.worldTransform(scene, a), [2, 0, 0, 2, 100, 0])
    nearBox(Scene.boundsOf(scene, ["a"]), { x: 120, y: 20, width: 20, height: 20 })
    const card = make([rect("photo", 0, 0, { group: "card" }), rect("tape", 100, 50, { group: "card" })], {
      groups: [{ id: "card", pose: { scale: 2 } }]
    })
    // The card holds 0..200 by 0..100; doubled about its centre (100, 50).
    nearBox(Scene.boundsOf(card, ["photo", "tape"]), { x: -100, y: -50, width: 400, height: 200 })
    expect(Array.map(Scene.parts(card), (p) => p.part)).toEqual(["photo", "tape"])
  })

  it("multiplies a mark's opacity by each of its groups'", () => {
    const m = rect("m", 0, 0, { group: "c", paint: { opacity: 0.8 } })
    const scene = make([m], { groups: [{ id: "p", opacity: 0.5 }, { id: "c", parent: "p", opacity: 0.5 }] })
    expect(Scene.effectiveOpacity(scene, m)).toBeCloseTo(0.2, 9)
    expect(placed(scene).marks[0]?.paint?.opacity).toBeCloseTo(0.2, 9)
  })

  it("adds marks as one group, replacing a group of the same id", () => {
    const once = Scene.group(base, { id: "card", opacity: 0.5 }, [rect("photo", 0, 0)])
    const twice = Scene.group(once, { id: "card", opacity: 0.8 }, [rect("caption", 0, 60)])
    expect(twice.groups).toEqual([{ id: "card", opacity: 0.8 }])
    expect(Array.map(twice.marks, (m) => [m.id, m.group])).toEqual([["photo", "card"], ["caption", "card"]])
  })

  it("moves a turned group by exactly the offset: its outermost group moves, its marks do not", () => {
    const scene = make([rect("a", 0, 0, { group: "g" }), rect("loose", 0, 100)], {
      groups: [{ id: "g", pose: { rotate: 90 } }]
    })
    const moved = Scene.translate(scene, { x: 10, y: 5 })
    const before = Scene.boundsOf(scene, ["a"])
    const after = Scene.boundsOf(moved, ["a"])
    nearBox(after, { ...before, x: before.x + 10, y: before.y + 5 })
    expect(moved.marks[0]).toBe(scene.marks[0])
    nearBox(Scene.boundsOf(moved, ["loose"]), { x: 10, y: 105, width: 100, height: 50 })
  })

  it("moves what turns about a point with that point, and what is cut with its clip", () => {
    // A box of 100 by 50 from 0, 0, turned a quarter about that point, hangs left of it: 50 wide and 100 tall.
    const turned: Scene.Pose = { rotate: 90, origin: { x: 0, y: 0 } }
    const clip: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 30, height: 20 }
    const scene = make([
      rect("held", 0, 0, { group: "g" }),
      rect("own", 0, 0, { pose: turned }),
      rect("cut", 0, 0, { clip })
    ], { groups: [{ id: "g", pose: turned }] })
    const moved = Scene.translate(scene, { x: 200, y: 10 })
    nearBox(Scene.boundsOf(moved, ["held"]), { x: 150, y: 10, width: 50, height: 100 })
    nearBox(Scene.boundsOf(moved, ["own"]), { x: 150, y: 10, width: 50, height: 100 })
    nearBox(Scene.boundsOf(moved, ["cut"]), { x: 200, y: 10, width: 30, height: 20 })
  })

  it("places a scene nothing but transforms place as itself, once", () => {
    const plain = make([rect("a", 0, 0, { transform: [1, 0, 0, 1, 5, 5] })])
    expect(placed(plain)).toBe(plain)
    const posed = make([rect("a", 0, 0, { pose: { x: 5 } })])
    expect(placed(posed)).toBe(placed(posed))
    expect(placed(placed(posed))).toBe(placed(posed))
    expect(placed(posed).marks[0]?.pose).toBeUndefined()
  })

  it.effect("decodes and encodes groups, poses and the camera", () =>
    Effect.gen(function*() {
      const s = make([rect("a", 0, 0, { group: "g", pose: { rotate: 10, origin: [0, 1], skew: [5, 0] } })], {
        groups: [{ id: "g", space: "viewport", parallax: 0.5, opacity: 0.5, pose: { origin: { x: 1, y: 2 } } }],
        camera: [2, 0, 0, 2, 0, 0]
      })
      // Through its JSON text: the scene encoded and written, then read and decoded.
      const json = Schema.fromJsonString(Scene.Schema)
      expect(yield* Schema.decodeEffect(json)(yield* Schema.encodeEffect(json)(s))).toEqual(s)
    }))
})

describe("the camera", () => {
  const w = rect("w", 10, 10, { width: 10, height: 10 })
  const f = rect("f", 10, 10, { width: 10, height: 10, group: "far" })
  const h = rect("h", 10, 10, { width: 10, height: 10, group: "hud" })
  const scene = make([w, f, h], {
    camera: [2, 0, 0, 2, 0, 0],
    groups: [{ id: "far", parallax: 0.5 }, { id: "hud", space: "viewport" }]
  })

  it("moves the world, part of it by parallax, and leaves the viewport pinned", () => {
    near(Scene.worldTransform(scene, w), [2, 0, 0, 2, 0, 0])
    near(Scene.worldTransform(scene, f), [1.5, 0, 0, 1.5, 0, 0])
    near(Scene.worldTransform(scene, h), [1, 0, 0, 1, 0, 0])
    // A layer nearer than the world moves more.
    const near2 = make([{ ...f, group: "near" }], {
      camera: [2, 0, 0, 2, 10, 0],
      groups: [{ id: "near", parallax: 2 }]
    })
    near(Scene.worldTransform(near2, near2.marks[0]!), [3, 0, 0, 3, 20, 0])
    expect(Scene.project(scene, { x: 10, y: 10 })).toEqual({ x: 20, y: 20 })
  })

  it("unprojects a screen point back through the camera, and to none through a flat one", () => {
    // The camera doubles: (20, 20) on the screen shows the world's (10, 10).
    expect(Scene.unproject(scene, { x: 20, y: 20 })).toEqual(Option.some({ x: 10, y: 10 }))
    // x' = 2x + y + 10, y' = 3y - 6: (17, 6) comes from y = (6 + 6) / 3 = 4, x = (17 - 10 - 4) / 2 = 1.5.
    const skewed = make([w], { camera: [2, 0, 1, 3, 10, -6] })
    expect(Scene.project(skewed, { x: 1.5, y: 4 })).toEqual({ x: 17, y: 6 })
    expect(Scene.unproject(skewed, { x: 17, y: 6 })).toEqual(Option.some({ x: 1.5, y: 4 }))
    // No camera: the screen is the world.
    expect(Scene.unproject(make([w]), { x: 3, y: 4 })).toEqual(Option.some({ x: 3, y: 4 }))
    // Determinant 2 * 2 - 1 * 4 = 0: the world is drawn on a line, and no one point shows at a screen point.
    expect(Scene.unproject(make([w], { camera: [2, 1, 4, 2, 0, 0] }), { x: 1, y: 1 })).toEqual(Option.none())
  })

  it("is written once around each run it moves, the viewport's runs outside it", () => {
    expect(shape(Svg.write(scene))).toEqual([
      `<g data-camera="" transform="matrix(2 0 0 2 0 0)">`,
      `data-mark="w"`,
      "</g>",
      `<g data-camera="" transform="matrix(1.5 0 0 1.5 0 0)">`,
      `<g data-group="far">`,
      `data-mark="f"`,
      "</g>",
      "</g>",
      `<g data-group="hud">`,
      `data-mark="h"`,
      "</g>"
    ])
  })

  it("mixes from one scene's to the other's in a transition", () => {
    const from = make([w])
    const to = make([w], { camera: [3, 0, 0, 3, 0, 0] })
    const mid = Transition.between(from, to, { duration: 100, curve: "linear" }).at(50)
    near(mid.camera ?? [], [2, 0, 0, 2, 0, 0])
  })
})

describe("queries through groups", () => {
  const a = rect("a", 0, 0, { width: 50, height: 50, group: "g" })
  const scene = make([a], { groups: [{ id: "g", transform: [1, 0, 0, 1, 100, 100] }] })

  it("hits and finds marks where they are drawn, answering with the marks as authored", () => {
    expect(Option.getOrUndefined(Scene.hit(scene, { x: 120, y: 120 }))).toBe(a)
    expect(Option.getOrUndefined(Scene.hit(scene, { x: 20, y: 20 }))).toBeUndefined()
    expect(Scene.near(scene, { x: 160, y: 125 }, 20)).toEqual([{ mark: a, distance: 10 }])
  })
})

describe("writers", () => {
  it("write a group's run as one element with its map and opacity, and a posed mark with its own", () => {
    const scene = make([
      rect("photo", 0, 0, { group: "card" }),
      rect("caption", 0, 60, { group: "card" }),
      rect("loose", 0, 0, { pose: { x: 5 } })
    ], { groups: [{ id: "card", transform: [1, 0, 0, 1, 100, 0], opacity: 0.5 }] })
    const svg = Svg.write(scene)
    expect(shape(svg)).toEqual([
      `<g data-group="card" transform="matrix(1 0 0 1 100 0)" opacity="0.5">`,
      `data-mark="photo"`,
      `data-mark="caption"`,
      "</g>",
      `data-mark="loose"`
    ])
    expect(svg).toMatch(/data-mark="loose"[^>]*transform="matrix\(1 0 0 1 5 0\)"/)
  })

  it("keep a layer's run as before; a group supersedes the layer", () => {
    const scene = make([
      rect("a", 0, 0, { layer: "under" }),
      rect("b", 0, 0, { layer: "under" }),
      rect("c", 0, 0),
      rect("d", 0, 0, { layer: "under", group: "g" })
    ], { groups: [{ id: "g" }] })
    expect(shape(Svg.write(scene))).toEqual([
      `<g data-layer="under">`,
      `data-mark="a"`,
      `data-mark="b"`,
      "</g>",
      `data-mark="c"`,
      `<g data-group="g">`,
      `data-mark="d"`,
      "</g>"
    ])
  })
})

describe("Scene.lint of groups and frames", () => {
  const codes = (scene: Scene.Scene, options?: Scene.LintOptions) =>
    Array.map(Scene.lint(scene, options), (p) => p.code)

  it("draws and hit-tests a scene whose groups loop, posed or not, without end", () => {
    const loop = make([rect("a", 0, 0, { group: "a" }), rect("b", 0, 60, { group: "b" })], {
      groups: [{ id: "a", parent: "b", pose: { rotate: 10 } }, { id: "b", parent: "a", pose: { scale: 2 } }]
    })
    expect(Svg.write(loop)).toContain(`data-mark="b"`)
    expect(Option.getOrUndefined(Scene.hit(loop, { x: -1000, y: -1000 }))).toBeUndefined()
  })

  it("reports a loop once, missing parents and groups, and ids used twice", () => {
    const loop = Scene.lint(make([], { groups: [{ id: "a", parent: "b" }, { id: "b", parent: "a" }] }))
    expect(loop).toMatchObject([{ code: "cycle", severity: "error", related: ["a", "b"] }])
    expect(loop[0]?.message).toBe("the groups a → b → a loop: each is its own ancestor")
    expect(codes(make([rect("m", 0, 0, { group: "ghost" })], { groups: [{ id: "x", parent: "nope" }] })))
      .toEqual(["dangling-ref", "dangling-ref"])
    expect(codes(make([], { groups: [{ id: "d" }, { id: "d" }] }))).toEqual(["duplicate-id"])
  })

  it("warns when a see-through group is drawn in more than one run", () => {
    const card = (opacity: number, between: ReadonlyArray<Scene.Mark>) =>
      make([rect("photo", 0, 0, { group: "card" }), ...between, rect("caption", 0, 60, { group: "card" })], {
        groups: [{ id: "card", opacity }]
      })
    expect(codes(card(0.5, [rect("tape", 150, 0)]))).toEqual(["split-group"])
    expect(codes(card(1, [rect("tape", 150, 0)]))).toEqual([])
    expect(codes(card(0.5, []))).toEqual([])
  })

  it("measures text as drawn, against minText, and keeps it in the safe area when given one", () => {
    const small = make([text("t", 20, 40, { group: "g" })], {
      groups: [{ id: "g", transform: [0.5, 0, 0, 0.5, 0, 0] }]
    })
    expect(Scene.lint(small)[0]?.message).toBe("t is 7.0 px, under 11")
    expect(codes(make([text("t", 20, 40)]), { minText: 28 })).toEqual(["small-text"])
    const safeArea = Viewport.safeBox({ width: 300, height: 200, safe: { top: 50 } })
    expect(codes(make([text("t", 20, 30)]), { safeArea })).toEqual(["outside-safe-area"])
    expect(codes(make([text("t", 20, 80)]), { safeArea })).toEqual([])
  })

  it("lets marks the camera moves leave the frame, and not those pinned to the viewport", () => {
    const far = rect("far", 280, 10, { role: "decoration" })
    expect(codes(make([far], { camera: [1, 0, 0, 1, 0, 0] }))).toEqual([])
    expect(
      codes(
        make([{ ...far, group: "hud" }], { camera: [1, 0, 0, 1, 0, 0], groups: [{ id: "hud", space: "viewport" }] })
      )
    )
      .toEqual(["wrong-value"])
  })
})

describe("Viewport", () => {
  it("has the common sizes, and a safe box inside its margins", () => {
    const presets = [Viewport.vertical(), Viewport.landscape(), Viewport.square(), Viewport.slide(), Viewport.og()]
    expect(Array.map(presets, (f) => [f.width, f.height])).toEqual([
      [1080, 1920],
      [1920, 1080],
      [1080, 1080],
      [1600, 900],
      [1200, 630]
    ])
    expect(Viewport.safeBox(Viewport.vertical())).toEqual({ x: 0, y: 220, width: 1080, height: 1280 })
    expect(Viewport.safeBox(Viewport.og())).toEqual({ x: 0, y: 0, width: 1200, height: 630 })
    expect(Viewport.safeBox(Viewport.vertical({ safe: {} }))).toEqual({ x: 0, y: 0, width: 1080, height: 1920 })
  })

  it("is branded, keeps its brand through a spread and the combinators, and sets what they name", () => {
    const v = Viewport.withBackdrop(Viewport.withFit(Viewport.square(), "cover"), "transparent")
    expect(Viewport.withFit("none")(v).fit).toBe("none")
    expect(Viewport.isViewport(v)).toBe(true)
    expect(Viewport.isViewport({ ...v })).toBe(true)
    expect(Viewport.isViewport({ width: 1, height: 1 })).toBe(false)
    expect([v.fit, v.backdrop]).toEqual(["cover", "transparent"])
    expect(Viewport.withSafe(v, { top: 10 }).safe).toEqual({ top: 10 })
    expect(Viewport.landscape({ width: 1280, height: 720 })).toMatchObject({ width: 1280, height: 720 })
  })
})
