/**
 * `Visual.sameLayout` and `Visual.repaint`: a visual that differs from a prepared one only in its paint's values is
 * drawn at the prepared layout, each mark under the id Stage 1 gave it, as preparing it afresh draws it; anything
 * more (a scene brought in, a bulk leaf's data, a relation's options, a callback) is a new layout. And
 * `Visual.evaluate`: a prepared visual drawn with live poses, opacities and paints, its lines following what they join.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import { bends, box as part, boxesOf, draw, handles, markOf, prepare, tidy } from "./visuals.ts"

const prepared = (v: Visual.Visual) => Visual.prepare(v, { measure: Text.measureBuiltin })
const box = (fill: string) => Visual.rect({ width: 20, height: 10, fill })
const fills = (scene: Scene.Scene) => Array.map(scene.marks, (m) => [m.id, m.paint?.fill])

describe("Visual.repaint", () => {
  const a = Visual.ref("a")
  const b = Visual.ref("b")
  /** Backdrops, text, an opacity, a connector with a head and a surround: one each of what a repaint redraws. */
  const card = (fill: string, ink: string, opacity: number) =>
    Visual.row([
      Visual.withBackdrop(Visual.text("A", { fill: ink }), Visual.rect({ fill })).pipe(Visual.bind(a)),
      Visual.withOpacity(Visual.column([box(fill), box(fill)], { gap: 4 }), opacity).pipe(Visual.bind(b)),
      Visual.icon("star", { color: ink }),
      Visual.line({ x: 0, y: 0 }, { x: 20, y: 10 }, { stroke: ink, head: "arrow" })
    ], { gap: 30 }).pipe(
      Visual.withOverlay([Visual.connect(a.right, b.left, { arrow: "end", stroke: ink, label: "go" })]),
      Visual.withRelations([Visual.surround([a, b], { label: "both" })])
    )

  it.effect("draws a paint-only change at the prepared layout as preparing it afresh draws it", () =>
    Effect.gen(function*() {
      const next = card("#3050d0", "#d03030", 0.25)
      const out = Visual.repaint(yield* prepared(card("#ffffff", "#000000", 1)), next)
      expect(Option.getOrThrow(out)).toEqual((yield* prepared(next)).scene)
    }))

  it.effect("gives None for a change that lays out anew, or a preparation not made by prepare", () =>
    Effect.gen(function*() {
      const base = yield* prepared(card("#ffffff", "#000000", 1))
      expect(Option.isNone(Visual.repaint(base, Visual.pad(card("#ffffff", "#000000", 1), 2)))).toBe(true)
      // A preparation no Stage 1 made: a scene standing as one, as a diagram's drawing stands.
      const plain: Visual.PreparedVisual = {
        [Visual.PreparedTypeId]: Visual.PreparedTypeId,
        scene: base.scene,
        size: base.size,
        boxOf: base.boxOf,
        toJSON: () => ({ _id: "PreparedVisual" }),
        [Inspectable.NodeInspectSymbol]: () => ({ _id: "PreparedVisual" })
      }
      expect(Option.isNone(Visual.repaint(plain, card("#3050d0", "#000000", 1)))).toBe(true)
    }))

  it.effect("repaints a backdrop's host and its backdrop by the numbers layout gives them, the backdrop first", () =>
    Effect.gen(function*() {
      const backed = (host: string, back: string) => Visual.withBackdrop(box(host), Visual.rect({ fill: back }))
      const out = Visual.repaint(yield* prepared(backed("#ff0000", "#ffffff")), backed("#0000ff", "#eeeeee"))
      expect(fills(Option.getOrThrow(out))).toEqual([["v.0", "#eeeeee"], ["v.1", "#0000ff"]])
    }))

  it.effect("does not mutate prepared extra surround frames or their targets across repaints", () =>
    Effect.gen(function*() {
      const x = Visual.ref("x")
      const y = Visual.ref("y")
      const labelVisual = Visual.withOverlay(
        Visual.text("grp"),
        [Visual.connect(x.right, y.left, { stroke: "edge" })]
      )
      const make = (fill: string) =>
        Visual.row([box(fill).pipe(Visual.bind(x)), box(fill).pipe(Visual.bind(y))], { gap: 20 }).pipe(
          Visual.withRelations([Visual.surround([x, y], { label: labelVisual })])
        )
      const base = yield* prepared(make("#ff0000"))
      // Deeply freeze the prepared object tree (including internal Laid nodes and their targets) to prove zero mutation.
      const seen = new Set<unknown>()
      const deepFreeze = (u: unknown): void => {
        if (typeof u !== "object" || u === null || seen.has(u)) return
        seen.add(u)
        if (!(u instanceof Map) && !(u instanceof Set) && !ArrayBuffer.isView(u)) {
          Object.freeze(u)
          for (const k of Reflect.ownKeys(u)) deepFreeze(Reflect.get(u, k))
        }
      }
      deepFreeze(base)
      const r1 = Option.getOrThrow(Visual.repaint(base, make("#00ff00")))
      const r2 = Option.getOrThrow(Visual.repaint(base, make("#0000ff")))
      expect(r1).toEqual((yield* prepared(make("#00ff00"))).scene)
      expect(r2).toEqual((yield* prepared(make("#0000ff"))).scene)
    }))
})

describe("Visual.sameLayout", () => {
  it("is alike for paint's values, not for paint given or taken away, nor a stroke's width", () => {
    expect(Visual.sameLayout(box("#ff0000"), box("#0000ff"))).toBe(true)
    expect(Visual.sameLayout(box("#ff0000").pipe(Visual.withOpacity(1)), box("#ff0000"))).toBe(false)
    expect(Visual.sameLayout(box("#ff0000"), Visual.rect({ width: 20, height: 10 }))).toBe(false)
    const stroked = (strokeWidth: number) => Visual.rect({ width: 20, height: 10, stroke: "edge", strokeWidth })
    expect(Visual.sameLayout(stroked(1), stroked(2))).toBe(false)
  })

  it("compares a relation by every field: a distribute's spacing, an align's guide, a surround's options", () => {
    const a = Visual.ref("a")
    const b = Visual.ref("b")
    const pair = (relation: Visual.Relation) =>
      Visual.canvas([box("#ff0000").pipe(Visual.bind(a)), box("#ff0000").pipe(Visual.bind(b))]).pipe(
        Visual.withRelations([relation])
      )
    const spaced = (spacing: number) => pair(Visual.distribute("horizontal", [a, b], { spacing }))
    expect(Visual.sameLayout(spaced(10), spaced(10))).toBe(true)
    expect(Visual.sameLayout(spaced(10), spaced(40))).toBe(false)
    const aligned = (guide: "min" | "max") => pair(Visual.align("top", [a, b], { guide }))
    expect(Visual.sameLayout(aligned("min"), aligned("max"))).toBe(false)
    const framed = (padding: number) => pair(Visual.surround([a, b], { padding }))
    expect(Visual.sameLayout(framed(4), framed(16))).toBe(false)
  })

  it("compares a custom layout's solve and a bulk leaf's encoder by reference, whatever (key, version) says", () => {
    const solve = () => ({ size: { width: 20, height: 10 }, positions: new Map([["x", { x: 0, y: 0 }]]) })
    const custom = (f: typeof solve) =>
      Visual.customLayout({
        key: "k",
        version: 1,
        children: [{ id: "x", visual: box("#f00") }],
        solve: f
      })
    expect(Visual.sameLayout(custom(solve), custom(solve))).toBe(true)
    expect(Visual.sameLayout(custom(solve), custom(() => solve()))).toBe(false)
    const encode = (d: number): Scene.Mark => ({
      _tag: "Rect",
      id: `m${d}`,
      role: "node",
      x: d,
      y: 0,
      width: 4,
      height: 4
    })
    const bulk = (f: (d: number, i: number) => Scene.Mark) =>
      Visual.marks({ key: "k", version: 1, size: { width: 20, height: 4 }, data: [0, 8], encode: f })
    expect(Visual.sameLayout(bulk(encode), bulk(encode))).toBe(true)
    expect(Visual.sameLayout(bulk(encode), bulk((d, i) => encode(d + i)))).toBe(false)
  })
})

// Kind by kind: what is only paint, and what is more.

const a = Visual.ref("a")
const b = Visual.ref("b")
const pair = Visual.row([part("a", 20, 10), part("b", 20, 10)], { gap: 60 })
const solve = () => ({
  size: { width: 40, height: 20 },
  positions: new Map([["x", { x: 1, y: 2 }], ["y", { x: 21, y: 2 }]]),
  routes: new Map([["r", [{ x: 0, y: 0 }, { x: 30, y: 0 }]]])
})
/** A layout of one's own of two children, its solve one and the same. */
const own = (x: Visual.Visual, y: Visual.Visual, ids: readonly [string, string] = ["x", "y"]) =>
  Visual.customLayout({ key: "k", version: 1, children: [{ id: ids[0], visual: x }, { id: ids[1], visual: y }], solve })

describe("another colour or opacity is only paint", () => {
  const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]
  const start = { x: 0, y: 0 }
  const end = { x: 40, y: 0 }
  type Make = (ink: string, opacity: number) => Visual.Visual
  const kinds: ReadonlyArray<readonly [string, Make]> = [
    ["a rectangle", (fill, opacity) => Visual.rect({ width: 20, height: 10, fill, stroke: fill, opacity })],
    ["a circle", (fill, opacity) => Visual.circle({ radius: 5, fill, opacity })],
    ["an ellipse", (stroke, opacity) => Visual.ellipse({ rx: 5, ry: 8, stroke, opacity })],
    ["a path", (stroke, opacity) => Visual.path(Scene.polyline(square), { stroke, opacity })],
    ["a polygon", (fill, opacity) => Visual.polygon(square, { fill, opacity })],
    [
      "a line with heads",
      (stroke, opacity) => Visual.line(start, end, { stroke, opacity, head: "arrow", tail: "arrow" })
    ],
    ["a dashed line", (stroke, opacity) => Visual.line(start, end, { stroke, dash: [opacity * 10, 2] })],
    ["words", (fill, opacity) => Visual.text("ab", { fill, opacity })],
    ["an icon", (color, opacity) => Visual.icon("star", { color, opacity })],
    ["a picture", (_, opacity) => Visual.image("a.png", { width: 5, height: 5, opacity })],
    ["an opacity over a shape", (_, opacity) => box("accent").pipe(Visual.withOpacity(opacity))],
    ["an opacity over a container", (fill, opacity) => Visual.row([box(fill)]).pipe(Visual.withOpacity(opacity))],
    ["a shape in a row", (fill) => Visual.row([box(fill), box("accent")])],
    ["a shape in a column", (fill) => Visual.column([box("accent"), box(fill)])],
    ["a shape in a grid", (fill) => Visual.grid([box("accent"), box(fill)], { columns: 1 })],
    ["a shape in a stack", (fill) => Visual.zStack([box(fill)])],
    ["a shape on a canvas", (fill) => Visual.canvas([box(fill).pipe(Visual.place({ x: 3, y: 4 }))])],
    ["a shape with room around", (fill) => Visual.pad(box(fill), 3)],
    ["a shape under a prefix", (fill) => box(fill).pipe(Visual.withId("x"), Visual.qualify("p"))],
    ["a sealed shape", (fill) => Visual.localize(box(fill))],
    ["a backdrop", (fill) => Visual.withBackdrop(box("accent"), Visual.rect({ fill, minWidth: 30 }))],
    ["a shape before a backdrop", (fill) => Visual.withBackdrop(box(fill), Visual.rect({ minWidth: 30 }))],
    ["a shape laid over", (fill) => Visual.withOverlay(box("accent"), [box(fill)])],
    ["a shape beside another", (fill) => Visual.beside(box("accent"), box(fill), { direction: { x: 1, y: 1 } })],
    ["children of a layout of one's own", (fill) => own(box(fill), Visual.text("a", { fill }))],
    ["a connector, its heads and its label", (stroke, opacity) =>
      pair.pipe(Visual.withOverlay([
        Visual.connect(a.right, b.left, { stroke, opacity, arrow: "both", label: Visual.text("to", { fill: stroke }) })
      ]))],
    ["a note and its leader", (stroke, opacity) =>
      pair.pipe(Visual.withOverlay([
        Visual.callout(a.top, Visual.text("note", { fill: stroke }), { stroke, opacity, arrow: "target" })
      ]))],
    [
      "a shape in a frame",
      (fill) =>
        Visual.row([box(fill).pipe(Visual.bind(a)), box("accent").pipe(Visual.bind(b))]).pipe(
          Visual.withRelations([Visual.surround([a, b], { label: "both" })])
        )
    ]
  ]
  for (const [name, make] of kinds) {
    it.effect(`${name}: drawn on the other's layout as if afresh`, () =>
      Effect.gen(function*() {
        const before = yield* prepare(make("#ff0000", 0.2))
        const after = make("#0000ff", 0.7)
        expect(Visual.sameLayout(make("#ff0000", 0.2), after)).toBe(true)
        const afresh = yield* prepare(after)
        expect(afresh.scene).not.toEqual(before.scene)
        expect(Visual.repaint(before, after)).toEqual(Option.some(afresh.scene))
        expect(Visual.repaint(after)(before)).toEqual(Option.some(afresh.scene))
      }))
  }

  it("an option told as undefined is one not told", () => {
    const told = Visual.rect({ width: 20, height: 10, fill: "accent", radius: undefined })
    expect(Visual.sameLayout(box("accent"), told)).toBe(true)
  })
})

describe("more than paint", () => {
  const plain = box("accent")
  const line = (options?: Visual.ConnectOptions) =>
    pair.pipe(Visual.withOverlay([Visual.connect(a.right, b.left, options)]))
  const mark = (id: string, x: number): Scene.Mark => ({ _tag: "Rect", id, role: "node", x, y: 0, width: 4, height: 4 })
  const scene = (fill: string) =>
    Visual.fromScene({ ...Scene.empty(5, 5), marks: [{ ...mark("m", 0), paint: { fill } }] })
  const encode = (d: number) => mark(`m${d}`, d)
  const bulk = (...data: ReadonlyArray<number>) =>
    Visual.marks({ key: "k", version: 1, size: { width: 20, height: 4 }, data, encode })
  const cases: ReadonlyArray<readonly [string, Visual.Visual, Visual.Visual]> = [
    ["another kind with the same fields", Visual.row([plain]), Visual.column([plain])],
    ["one child more", Visual.row([plain]), Visual.row([plain, plain])],
    ["a child of another size", Visual.row([plain]), Visual.row([part("a", 20, 11)])],
    ["another gap", Visual.row([plain], { gap: 1 }), Visual.row([plain], { gap: 2 })],
    ["another radius", plain, Visual.rect({ width: 20, height: 10, fill: "accent", radius: 2 })],
    ["another role", Visual.rect({ role: "node" }), Visual.rect({ role: "note" })],
    ["other words", Visual.text("a"), Visual.text("b")],
    ["words of another size", Visual.text("a", { size: 16 }), Visual.text("a", { size: 17 })],
    ["another icon", Visual.icon("star"), Visual.icon("moon")],
    ["another picture", Visual.image("a", { width: 1, height: 1 }), Visual.image("b", { width: 1, height: 1 })],
    ["an id", plain, plain.pipe(Visual.withId("a"))],
    ["another id", plain.pipe(Visual.withId("a")), plain.pipe(Visual.withId("b"))],
    ["a name", plain, plain.pipe(Visual.bind(a))],
    ["another pose", plain.pipe(Visual.withPose({ x: 1 })), plain.pipe(Visual.withPose({ x: 2 }))],
    ["another place", plain.pipe(Visual.place({ x: 1, y: 1 })), plain.pipe(Visual.place({ x: 2, y: 1 }))],
    ["another prefix", plain.pipe(Visual.qualify("p")), plain.pipe(Visual.qualify("q"))],
    ["a fill where there was a stroke", Visual.rect({ fill: "#f00" }), Visual.rect({ stroke: "#f00" })],
    ["another scene brought in, if only its paint", scene("#f00"), scene("#00f")],
    ["other data", bulk(1, 2), bulk(1, 3)],
    ["a line another way", line(), line({ route: "straight" })],
    ["a line with a label", line(), line({ label: "to" })],
    ["a layout of one's own with a child of another size", own(plain, plain), own(plain, part("a", 20, 11))],
    ["a layout of one's own with a child under another id", own(plain, plain), own(plain, plain, ["x", "z"])]
  ]
  for (const [name, before, after] of cases) {
    it.effect(`${name} is another layout, whichever is first`, () =>
      Effect.gen(function*() {
        expect([Visual.sameLayout(before, after), Visual.sameLayout(after)(before)]).toEqual([false, false])
        expect(Visual.repaint(yield* prepare(before), after)).toEqual(Option.none())
      }))
  }
})

// Live: poses, opacities and paints told to `Visual.evaluate`.

/** A part's box as it is drawn, every pose taken in. */
const seen = (scene: Scene.Scene, id: string) => {
  const { height, width, x, y } = Scene.boundsOf(scene, [id])
  return Array.map([x, y, width, height], tidy)
}

/** A visual prepared, and drawn with poses. */
const posed = (v: Visual.Visual, poses: Readonly<Record<string, Scene.Pose>>) =>
  Effect.map(prepare(v), (p) => Visual.evaluate(p, { poses: new Map(Record.toEntries(poses)) }))

describe("a live pose", () => {
  // The box is 20 by 10 at (30, 40), so its centre is (40, 45).
  const one = Visual.canvas([part("a", 20, 10).pipe(Visual.place({ x: 30, y: 40 }))])
  const poses: ReadonlyArray<readonly [string, Scene.Pose, ReadonlyArray<number>]> = [
    ["moves it", { x: 5, y: -3 }, [35, 37, 20, 10]],
    ["turns it about its centre", { rotate: 90 }, [35, 35, 10, 20]],
    ["scales it about its centre", { scale: 2 }, [20, 35, 40, 20]],
    ["scales it about the corner it names", { scale: 2, origin: "bottom-right" }, [10, 30, 40, 20]],
    ["scales it about a share of its box", { scale: 2, origin: [0, 0] }, [30, 40, 40, 20]],
    ["scales it about a point", { scale: 2, origin: { x: 0, y: 0 } }, [60, 80, 40, 20]]
  ]
  for (const [name, pose, expected] of poses) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(seen(yield* posed(one, { a: pose }), "a")).toEqual(expected)
      }))
  }

  it.effect("takes the place of the pose it holds", () =>
    Effect.gen(function*() {
      const held = Visual.withPose(part("a", 20, 10), { x: 100 })
      expect(seen(yield* draw(held), "a")).toEqual([100, 0, 20, 10])
      expect(seen(yield* posed(held, { a: { y: 7 } }), "a")).toEqual([0, 7, 20, 10])
    }))

  it.effect("reaches it by its name or by its id, and nothing by another", () =>
    Effect.gen(function*() {
      const v = Visual.rect({ width: 20, height: 10 }).pipe(Visual.withId("id"), Visual.bind(Visual.ref("name")))
      expect(seen(yield* posed(v, { id: { x: 5 } }), "id")).toEqual([5, 0, 20, 10])
      expect(seen(yield* posed(v, { name: { x: 5 } }), "id")).toEqual([5, 0, 20, 10])
      expect(seen(yield* posed(v, { other: { x: 5 } }), "id")).toEqual([0, 0, 20, 10])
    }))

  it.effect("moves all a container holds, about the middle of it, and one inside with it", () =>
    Effect.gen(function*() {
      // The row is 40 by 10 around (20, 5). Turned a quarter, its left end is up: a, 20 by 10 around (10, 5), stands
      // 10 by 20 around (20, -5).
      const row = Visual.row([part("a", 20, 10), part("b", 20, 10)]).pipe(Visual.withId("row"))
      const turned = yield* posed(row, { row: { rotate: 90 } })
      expect([seen(turned, "a"), seen(turned, "b")]).toEqual([[15, -15, 10, 20], [15, 5, 10, 20]])
      // b moved 3 right in the row is moved 3 down where the row is turned.
      expect(seen(yield* posed(row, { row: { rotate: 90 }, b: { x: 3 } }), "b")).toEqual([15, 8, 10, 20])
    }))
})

describe("a line whose ends move", () => {
  const joined = (
    [x, y]: readonly [number, number],
    route: Visual.ConnectOptions["route"],
    from: Visual.AnchorExpr = a.right,
    to: Visual.AnchorExpr = b.left
  ) =>
    Visual.canvas([part("a", 20, 10), part("b", 20, 10).pipe(Visual.place({ x, y }))]).pipe(
      Visual.withOverlay([Visual.connect(from, to, { id: "e", arrow: "none", route })])
    )

  type Case = readonly [
    string,
    Visual.Visual,
    Readonly<Record<string, Scene.Pose>>,
    ReadonlyArray<ReadonlyArray<number>>
  ]
  const cases: ReadonlyArray<Case> = [
    ["straight, it runs to where they are", joined([60, 0], "straight"), { a: { x: 1, y: 2 }, b: { x: 3, y: 4 } }, [
      [21, 7],
      [63, 9]
    ]],
    // It turned at x 40, halfway from 20 to 60; the end goes to 80, so it turns at 50.
    ["at right angles, it turns as far along as before", joined([60, 40], "orthogonal"), { b: { x: 20, y: 10 } }, [
      [20, 5],
      [50, 5],
      [50, 55],
      [80, 55]
    ]],
    // It turned at y 25, halfway from 10 to 40; the end goes to y 60, so it turns at 35.
    [
      "from foot to top, it turns as far down as before",
      joined([60, 40], "orthogonal", a.bottom, b.top),
      { b: { x: 5, y: 20 } },
      [[10, 10], [10, 35], [75, 35], [75, 60]]
    ],
    ["with one bend, it bends over the end", joined([60, 40], "orthogonal", a.right, b.top), { b: { x: 10, y: 20 } }, [
      [20, 5],
      [80, 5],
      [80, 60]
    ]],
    ["level, it turns halfway once they no longer are", joined([60, 0], "orthogonal"), { b: { y: 20 } }, [
      [20, 5],
      [40, 5],
      [40, 25],
      [60, 25]
    ]],
    [
      "upright, it turns halfway once they no longer are",
      joined([0, 40], "orthogonal", a.bottom, b.top),
      { b: { x: 30 } },
      [[10, 10], [10, 25], [40, 25], [40, 40]]
    ],
    ["level still, it stays straight", joined([60, 0], "orthogonal"), { b: { x: 20 } }, [[20, 5], [80, 5]]],
    ["both moved alike, it moves with them", joined([60, 40], "orthogonal"), { a: { x: 7, y: 3 }, b: { x: 7, y: 3 } }, [
      [27, 8],
      [47, 8],
      [47, 48],
      [67, 48]
    ]]
  ]
  for (const [name, visual, poses, expected] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(bends(markOf(yield* posed(visual, poses), "e"))).toEqual(expected)
      }))
  }

  // From the foot (10, 10) to b's left side at (40, 50): 30 and 40. The handles are a third of 50 under the start, and
  // left of the end: (0, 50/3) and (40/3, 40) from the start.
  const curve = joined([40, 45], "curved", a.bottom, b.left)

  it.effect("curved, it is turned as they are", () =>
    Effect.gen(function*() {
      // The end goes to (-30, 40): from 30 and 40 to -40 and 30, a quarter turn, which takes (x, y) to (-y, x).
      const scene = yield* posed(curve, { b: { x: -70, y: -10 } })
      expect(handles(markOf(scene, "e"))).toEqual([
        [10, 10],
        [tidy(10 - 50 / 3), 10],
        [-30, tidy(10 + 40 / 3)],
        [-30, 40]
      ])
    }))

  it.effect("curved, it grows as they part", () =>
    Effect.gen(function*() {
      // The end goes to (70, 90), twice as far.
      const scene = yield* posed(curve, { b: { x: 30, y: 40 } })
      expect(handles(markOf(scene, "e"))).toEqual([
        [10, 10],
        [10, tidy(10 + 100 / 3)],
        [tidy(10 + 80 / 3), 90],
        [70, 90]
      ])
    }))

  it.effect("takes its label along", () =>
    Effect.gen(function*() {
      const label = part("tag", 10, 4)
      const line = Visual.connect(a.right, b.left, { route: "straight", labelSide: "center", label })
      const v = Visual.canvas([part("a", 20, 10), part("b", 20, 10).pipe(Visual.place({ x: 60, y: 0 }))]).pipe(
        Visual.withOverlay([line])
      )
      // The line's middle goes from (40, 5) to (45, 15).
      expect(boxesOf(yield* posed(v, { b: { x: 10, y: 20 } }))["tag"]).toEqual([40, 13, 10, 4])
    }))

  it.effect("so does a note: it stands as far from its target as before", () =>
    Effect.gen(function*() {
      const v = Visual.canvas([part("a", 20, 10).pipe(Visual.place({ x: 50, y: 50 }))]).pipe(
        Visual.withOverlay([Visual.callout(a.top, part("tag", 30, 10), { id: "n" })])
      )
      const [x = NaN, y = NaN] = boxesOf(yield* draw(v))["tag"] ?? []
      const moved = yield* posed(v, { a: { x: 11, y: 12 } })
      expect(boxesOf(moved)["tag"]).toEqual([x + 11, y + 12, 30, 10])
      expect(bends(markOf(moved, "n"))[1]).toEqual([71, 62])
    }))
})

describe("live opacities and paints", () => {
  const paint = { fill: "accent", stroke: "strong", opacity: 0.5 }
  const v = Visual.rect({ width: 20, height: 10, ...paint }).pipe(Visual.withId("a"), Visual.withOpacity(0.5))
  const paintOf = (scene: Scene.Scene, id: string) => markOf(scene, id).paint

  it.effect("an opacity is taken of the paint's own", () =>
    Effect.gen(function*() {
      expect(paintOf(yield* draw(v), "a")).toEqual({ ...paint, opacity: 0.25 })
    }))

  it.effect("a live one takes the place of the visual's, not of its paint's", () =>
    Effect.gen(function*() {
      const scene = Visual.evaluate(yield* prepare(v), { opacities: new Map([["a", 0.1]]) })
      expect(paintOf(scene, "a")).toEqual({ ...paint, opacity: 0.05 })
    }))

  it.effect("a live paint changes what it names, and leaves the rest", () =>
    Effect.gen(function*() {
      const plain = Visual.rect({ width: 20, height: 10, ...paint }).pipe(Visual.withId("a"))
      const scene = Visual.evaluate(yield* prepare(plain), { paints: new Map([["a", { fill: "danger" }]]) })
      expect(paintOf(scene, "a")).toEqual({ ...paint, fill: "danger" })
    }))

  it.effect("a live opacity of a container is its group's", () =>
    Effect.gen(function*() {
      const row = Visual.row([part("a", 5, 5)]).pipe(Visual.withId("row"), Visual.withOpacity(0.5))
      const opacities = (scene: Scene.Scene) => Array.map(scene.groups ?? [], (g) => [g.id, g.opacity])
      const rest = yield* prepare(row)
      expect(opacities(rest.scene)).toEqual([["row", 0.5]])
      expect(opacities(Visual.evaluate(rest, { opacities: new Map([["row", 0.2]]) }))).toEqual([["row", 0.2]])
      expect(paintOf(rest.scene, "a")?.opacity).toBe(undefined)
    }))

  it.effect("the camera is the scene's", () =>
    Effect.gen(function*() {
      const rest = yield* prepare(v)
      expect(Visual.evaluate(rest, { camera: [2, 0, 0, 2, 5, 6] }).camera).toEqual([2, 0, 0, 2, 5, 6])
      expect(rest.scene.camera).toBe(undefined)
    }))

  it.effect("told nothing, it is drawn as at rest", () =>
    Effect.gen(function*() {
      const rest = yield* prepare(v)
      expect(Visual.evaluate(rest)).toBe(rest.scene)
      expect(Visual.evaluate(rest, {})).toEqual(rest.scene)
    }))
})

describe("envelope", () => {
  // Two boxes in 35 by 20, whose centre is (17.5, 10): a to (10, 20), b from (15, 0) to (35, 10).
  const two = Visual.row([part("a", 10, 20), part("b", 20, 10)], { gap: 5 })
  const directions: ReadonlyArray<readonly [x: number, y: number, far: number]> = [
    [1, 0, 17.5],
    [-2, 0, 17.5],
    [0, 1, 10],
    // Along (3, 4) / 5, b's far corner, 17.5 right of the centre, is the farthest: 0.6 · 17.5.
    [3, 4, 10.5]
  ]
  for (const [x, y, far] of directions) {
    it.effect(`along (${x}, ${y}) is how far a mark reaches from the centre`, () =>
      Effect.gen(function*() {
        const rest = yield* prepare(two)
        expect(tidy(Visual.envelope(rest, { x, y }))).toBe(far)
        expect(tidy(Visual.envelope({ x, y })(rest))).toBe(far)
      }))
  }

  it.effect("of a visual that draws nothing goes by its size", () =>
    Effect.gen(function*() {
      const rest = yield* prepare(Visual.canvas([], { width: 40, height: 20 }))
      // Along (3, 4) / 5: (0.6 · 40 + 0.8 · 20) / 2.
      expect(tidy(Visual.envelope(rest, { x: 3, y: 4 }))).toBe(20)
    }))
})
