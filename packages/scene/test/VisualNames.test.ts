/**
 * Which visual a name finds: bound with `bind` or `withId`, prefixed by `qualify`, sealed by `localize`; as `boxOf`
 * answers from outside, and as a connector finds its ends from where it is. And where an anchor on a named visual is: a
 * spot or an angle of it, a point between, across or off others.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { bends, box, draw, markOf, prepare } from "./visuals.ts"

const ref = Visual.ref
const at = (x: number, y: number, width: number, height: number): Option.Option<Scene.Box> =>
  Option.some({ x, y, width, height })

describe("boxOf", () => {
  it.effect("says where a visual is in the whole drawing, however deep it sits", () =>
    Effect.gen(function*() {
      const inner = Visual.canvas([box("b", 20, 10).pipe(Visual.place({ x: 4, y: 6 }))])
      const cards = Visual.row([box("a", 10, 20), inner], { gap: 5 }).pipe(Visual.withId("cards"))
      const prepared = yield* prepare(Visual.pad(cards, 3))
      // The padding starts the row at (3, 3), a and the gap the canvas at 18, and b is (4, 6) into that.
      expect(prepared.boxOf(ref("a"))).toEqual(at(3, 3, 10, 20))
      expect(prepared.boxOf(ref("b"))).toEqual(at(22, 9, 20, 10))
      expect(prepared.boxOf("cards")).toEqual(at(3, 3, 39, 20))
      expect(prepared.size).toEqual({ width: 45, height: 26 })
    }))

  it.effect("answers to each name of a visual, and to its id", () =>
    Effect.gen(function*() {
      const v = Visual.rect({ width: 5, height: 5 }).pipe(
        Visual.withId("id"),
        Visual.bind(ref("one")),
        Visual.bind(ref("two"))
      )
      const prepared = yield* prepare(v)
      expect(Array.map(["id", "one", "two"], (name) => prepared.boxOf(name))).toEqual(
        Array.replicate(at(0, 0, 5, 5), 3)
      )
    }))

  it.effect("has none for a name no visual bears, nor for one that two bear", () =>
    Effect.gen(function*() {
      const small = Visual.rect({ width: 5, height: 5 }).pipe(Visual.bind(ref("a")))
      const prepared = yield* prepare(Visual.row([small, small]))
      expect([prepared.boxOf("b"), prepared.boxOf("a")]).toEqual([Option.none(), Option.none()])
    }))

  it.effect("gives the box a ref chooses for itself", () =>
    Effect.gen(function*() {
      const half = ref("a", { select: ({ size }) => ({ x: 0, y: 0, width: size.width / 2, height: size.height }) })
      const prepared = yield* prepare(Visual.pad(box("a", 10, 20), 5))
      expect(prepared.boxOf(half)).toEqual(at(0, 0, 10, 30))
    }))
})

/** Two boxes 10 apart joined by a line named `e`, their names `a` and `t`. */
const joined = (from = "a", to = "t") =>
  Visual.row([box("a", 10, 10), box("t", 10, 10)], { gap: 10 }).pipe(Visual.withOverlay([
    Visual.connect(ref(from).right, ref(to).left, { id: "e", route: "straight", arrow: "none" })
  ]))

describe("qualify", () => {
  it.effect("puts its prefix before each name inside, and one prefix before another", () =>
    Effect.gen(function*() {
      const left = box("a", 10, 10).pipe(Visual.qualify("left"))
      const right = box("a", 10, 10).pipe(Visual.qualify("right"))
      const prepared = yield* prepare(Visual.row([left, right]).pipe(Visual.qualify("all")))
      expect(prepared.boxOf("all.left.a")).toEqual(at(0, 0, 10, 10))
      expect(prepared.boxOf("all.right.a")).toEqual(at(10, 0, 10, 10))
      expect(Array.map(["a", "left.a", "all.a"], (name) => prepared.boxOf(name))).toEqual(
        Array.replicate(Option.none(), 3)
      )
    }))

  it.effect("lets a name inside find its own first, though another bears it outside", () =>
    Effect.gen(function*() {
      const scene = yield* draw(Visual.row([box("a", 10, 10), joined().pipe(Visual.qualify("p"))], { gap: 10 }))
      // The joined pair starts at 20: from its own a, which ends at 30, to t at 40.
      expect(bends(markOf(scene, "p.e"))).toEqual([[30, 5], [40, 5]])
    }))

  it.effect("lets a name inside find what is around it, the nearest first", () =>
    Effect.gen(function*() {
      const inner = joined("o", "t").pipe(Visual.qualify("q"))
      const middle = Visual.row([box("o", 10, 10), inner], { gap: 10 }).pipe(Visual.qualify("p"))
      const scene = yield* draw(Visual.row([box("o", 10, 10), middle], { gap: 10 }))
      // Three boxes before the pair's t: o at 0, p's o from 20 to 30, a at 40, and t at 60.
      expect(bends(markOf(scene, "p.q.e"))).toEqual([[30, 5], [60, 5]])
    }))

  it.effect("lets a relation outside reach in by the whole name", () =>
    Effect.gen(function*() {
      const part = Visual.canvas([box("a", 10, 10)]).pipe(Visual.qualify("p"), Visual.place({ x: 50, y: 0 }))
      const v = Visual.canvas([part, Visual.canvas([box("b", 10, 10)]).pipe(Visual.place({ x: 0, y: 20 }))]).pipe(
        Visual.withRelations([Visual.align("left", [ref("p.a"), ref("b")])])
      )
      expect((yield* prepare(v)).boxOf("b")).toEqual(at(50, 20, 10, 10))
    }))
})

describe("localize", () => {
  const sealed = joined().pipe(Visual.localize)

  it.effect("keeps names apart: each part's line runs between its own boxes", () =>
    Effect.gen(function*() {
      const scene = yield* draw(Visual.row([sealed, sealed], { gap: 10 }))
      const lines = Array.filter(scene.marks, (m) => m.role === "edge")
      expect(Array.map(lines, bends)).toEqual([[[10, 5], [20, 5]], [[50, 5], [60, 5]]])
    }))

  it.effect("lets a name inside find one outside", () =>
    Effect.gen(function*() {
      const part = joined("o", "t").pipe(Visual.localize)
      const scene = yield* draw(Visual.row([box("o", 10, 10), part], { gap: 10 }))
      expect(bends(markOf(scene, "e"))).toEqual([[10, 5], [40, 5]])
    }))

  it.effect("fails a line from outside to a name inside", () =>
    Effect.gen(function*() {
      const line = Visual.connect(ref("o").right, ref("t").left)
      const v = Visual.row([box("o", 10, 10), sealed]).pipe(Visual.withOverlay([line]))
      const e = yield* Effect.flip(draw(v))
      expect([e.reason, e.node]).toEqual(["Unresolved", "t"])
    }))

  it.effect("leaves a name given to the whole part in sight", () =>
    Effect.gen(function*() {
      const prepared = yield* prepare(Visual.pad(sealed.pipe(Visual.bind(ref("part"))), 2))
      expect(prepared.boxOf("part")).toEqual(at(2, 2, 30, 10))
      expect(prepared.boxOf("a")).toEqual(Option.none())
    }))
})

describe("a name nothing answers to", () => {
  const ghost = ref("ghost")
  const a = ref("a")
  const b = box("b", 10, 10)
  const pair = Visual.canvas([box("a", 10, 10), b])
  const related = (relation: Visual.Relation) => pair.pipe(Visual.withRelations([relation]))
  const over = (top: Visual.Visual) => pair.pipe(Visual.withOverlay([top]))
  const cases: ReadonlyArray<readonly [string, Visual.Visual, string]> = [
    ["a relation", related(Visual.align("left", [a, ghost], { id: "r" })), "r"],
    ["a frame", related(Visual.surround([ghost], { id: "f" })), "f"],
    ["a place", Visual.canvas([b.pipe(Visual.place(ghost.top))]).pipe(Visual.withRelations([])), "place(b)"],
    ["a connector", over(Visual.connect(a.right, ghost.left, { id: "e" })), "connect#e"],
    ["a callout", over(Visual.callout(ghost.top, b, { id: "n" })), "callout#n"],
    ["a callout's own anchor", over(Visual.callout(a.top, b, { id: "n", anchor: ghost.top })), "callout#n"]
  ]
  for (const [name, visual, owner] of cases) {
    it.effect(`fails ${name} that names it`, () =>
      Effect.gen(function*() {
        const e = yield* Effect.flip(draw(visual))
        expect([e.reason, e.node, e.owners]).toEqual(["Unresolved", "ghost", [owner]])
        expect(e.message).toBe("Unresolved at \"ghost\": no node is bound to \"ghost\" here")
      }))
  }

  it.effect("fails too when two answer", () =>
    Effect.gen(function*() {
      const v = Visual.canvas([pair, Visual.empty.pipe(Visual.bind(a))])
      const e = yield* Effect.flip(draw(v.pipe(Visual.withRelations([Visual.align("left", [ref("b"), a])]))))
      expect([e.reason, e.node, e.detail]).toEqual(["Unresolved", "a", "\"a\" names more than one node"])
    }))
})

// Anchors: each is read as the start of a straight line drawn from it. The box is 40 by 20 at (100, 50), so its centre is
// (120, 60).

const n = ref("n")
const far = ref("far")
const { Anchor } = Visual

/** The start of a line from an anchor, over a visual bound to `n` at (100, 50) and a box `far` at (400, 60). */
const startOf = (node: Visual.Visual, from: Visual.AnchorExpr, snapTo?: Visual.ConnectOptions["snapTo"]) =>
  Effect.map(
    draw(
      Visual.canvas([
        node.pipe(Visual.bind(n), Visual.place({ x: 100, y: 50 })),
        box("far", 10, 10).pipe(Visual.place({ x: 400, y: 60 }))
      ]).pipe(Visual.withOverlay([
        Visual.connect(from, far.topLeft, { id: "e", route: "straight", arrow: "none", snapTo })
      ]))
    ),
    (scene) => bends(markOf(scene, "e"))[0]
  )

/** Within a hundredth of a px: a circle is drawn as four cubics, which are up to 0.03% of its radius off it. */
const near = (p: ReadonlyArray<number> | undefined, x: number, y: number) =>
  expect(Math.hypot((p?.[0] ?? NaN) - x, (p?.[1] ?? NaN) - y), `how far ${p?.[0]}, ${p?.[1]} is off`).toBeLessThan(0.01)

const plain = Visual.rect({ width: 40, height: 20 })
const spots: ReadonlyArray<readonly [Visual.BoxAnchor, x: number, y: number]> = [
  ["topLeft", 100, 50],
  ["top", 120, 50],
  ["topRight", 140, 50],
  ["left", 100, 60],
  ["center", 120, 60],
  ["right", 140, 60],
  ["bottomLeft", 100, 70],
  ["bottom", 120, 70],
  ["bottomRight", 140, 70]
]

describe("a spot", () => {
  for (const [spot, x, y] of spots) {
    it.effect(`${spot} of a box is there`, () =>
      Effect.gen(function*() {
        expect(yield* startOf(plain, n[spot], "exact")).toEqual([x, y])
      }))
  }

  /** How far along x and y a circle of 10 goes at 45°. */
  const d = 10 * Math.SQRT1_2
  // The circle's box is 20 by 20 at (100, 50), its centre (110, 60).
  const round: ReadonlyArray<readonly [Visual.BoxAnchor, x: number, y: number]> = [
    ["top", 110, 50],
    ["right", 120, 60],
    ["topRight", 110 + d, 60 - d],
    ["bottomLeft", 110 - d, 60 + d]
  ]
  for (const [spot, x, y] of round) {
    it.effect(`${spot} of a circle is on the circle, not on its box`, () =>
      Effect.gen(function*() {
        near(yield* startOf(Visual.circle({ radius: 10 }), n[spot]), x, y)
      }))
  }

  it.effect("at the corner of a box with round corners is on the round", () =>
    Effect.gen(function*() {
      // The right end is a half circle of 10 around (130, 60). From (120, 60) toward (140, 50) the ray is at
      // (120 + 2s, 60 - s), on that circle where (2s - 10)² + s² = 100: s = 8.
      near(yield* startOf(Visual.rect({ width: 40, height: 20, radius: 10 }), n.topRight), 136, 52)
    }))

  it.effect("of what draws no shape of its own is on its box", () =>
    Effect.gen(function*() {
      const row = Visual.row([Visual.circle({ radius: 10 }), Visual.circle({ radius: 10 })])
      expect(yield* startOf(row, n.topRight)).toEqual([140, 50])
      // Words are 8 px a character, 16 high.
      expect(yield* startOf(Visual.text("abcde"), n.bottomRight)).toEqual([140, 66])
      expect(yield* startOf(Visual.icon("star", { size: 20 }), n.bottomRight)).toEqual([120, 70])
    }))

  it.effect("of a visual with a backdrop is on the backdrop's outline", () =>
    Effect.gen(function*() {
      const backed = Visual.text("ab").pipe(Visual.withBackdrop(Visual.circle({ radius: 10 })))
      // The words are 16 by 16, so the circle keeps its 20 by 20.
      near(yield* startOf(backed, n.topRight), 110 + d, 60 - d)
    }))
})

describe("an angle", () => {
  // Clockwise from the right, as y goes down. At 45° from (120, 60) the ray meets the foot, 10 below, 10 along.
  const angles: ReadonlyArray<readonly [deg: number, x: number, y: number]> = [
    [0, 140, 60],
    [45, 130, 70],
    [90, 120, 70],
    [135, 110, 70],
    [180, 100, 60],
    [270, 120, 50],
    [-90, 120, 50],
    [405, 130, 70]
  ]
  for (const [deg, x, y] of angles) {
    it.effect(`of ${deg}° is where the box ends that way`, () =>
      Effect.gen(function*() {
        near(yield* startOf(plain, n.angle(deg)), x, y)
      }))
  }

  it.effect("of a circle is on it", () =>
    Effect.gen(function*() {
      near(yield* startOf(Visual.circle({ radius: 10 }), n.angle(30)), 110 + 10 * Math.cos(Math.PI / 6), 65)
    }))
})

describe("an anchor made of others", () => {
  // n's right is (140, 60), and far's top left (400, 60), its foot's right (410, 70).
  const cases: ReadonlyArray<readonly [string, Visual.AnchorExpr, ReadonlyArray<number>]> = [
    ["between two, a share of the way", Anchor.lerp(n.topLeft, far.bottomRight, 0.1), [131, 52]],
    ["between two at 0, the first", Anchor.lerp(n.topLeft, far.bottomRight, 0), [100, 50]],
    ["between two at 1, the second", Anchor.lerp(n.topLeft, far.bottomRight, 1), [410, 70]],
    ["between two past 1, beyond the second", Anchor.lerp(n.topLeft, far.bottomRight, 1.1), [441, 72]],
    ["across from the first to under the second", Anchor.hv(n.topLeft, far.bottomRight), [410, 50]],
    ["down from the first to beside the second", Anchor.vh(n.topLeft, far.bottomRight), [100, 70]],
    ["off another", Anchor.offset(n.right, 7, -3), [147, 57]],
    ["off one between two", Anchor.offset(Anchor.lerp(n.topLeft, far.bottomRight, 0.1), 1, 2), [132, 54]]
  ]
  for (const [name, anchor, expected] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(yield* startOf(plain, anchor)).toEqual(expected)
      }))
  }
})

describe("what an end snaps to", () => {
  const circle = Visual.circle({ radius: 10 })
  // far's top left, (400, 60), is level with the circle's centre, (110, 60).
  const snaps: ReadonlyArray<readonly [Visual.ConnectOptions["snapTo"], spot: ReadonlyArray<number>, centre: number]> =
    [
      ["box", [120, 50], 120],
      ["exact", [120, 50], 110]
    ]
  for (const [snapTo, spot, centre] of snaps) {
    it.effect(`told ${snapTo}, a corner is the box's, and a line from the centre starts at ${centre}`, () =>
      Effect.gen(function*() {
        expect(yield* startOf(circle, n.topRight, snapTo)).toEqual(spot)
        expect(yield* startOf(circle, n.center, snapTo)).toEqual([centre, 60])
      }))
  }

  it.effect("a line from the centre starts where it leaves the outline, unless told", () =>
    Effect.gen(function*() {
      const tall = Visual.polygon([{ x: 0, y: 20 }, { x: 20, y: 0 }, { x: 40, y: 20 }, { x: 20, y: 40 }])
      // A diamond 40 by 40 around (120, 70), whose right corner is at 140; the line drops 10 over 280 on its way to
      // (400, 60). On its side x - 120 + 70 - y = 20 with y = 70 - (x - 120) / 28: x - 120 = 20 · 28 / 29.
      near(yield* startOf(tall, n.center), 120 + (20 * 28) / 29, 70 - 20 / 29)
      expect((yield* startOf(tall, n.center, "box"))?.[0]).toBe(140)
    }))

  it.effect("a visual of no size is its centre", () =>
    Effect.gen(function*() {
      expect(yield* startOf(Visual.empty, n.topRight)).toEqual([100, 50])
      expect(yield* startOf(Visual.empty, n.center)).toEqual([100, 50])
    }))
})

describe("an anchor on a posed visual", () => {
  it.effect("goes with it", () =>
    Effect.gen(function*() {
      // Turned a quarter about its centre (120, 60), the box stands 20 wide and 40 high: its right is below, at (120, 80).
      const turned = plain.pipe(Visual.withPose({ rotate: 90 }))
      expect(yield* startOf(turned, n.right)).toEqual([120, 80])
      // From the centre toward (400, 60) the line now leaves at 10.
      expect(yield* startOf(turned, n.center)).toEqual([130, 60])
      const moved = plain.pipe(Visual.withPose({ x: 5, y: 7 }))
      expect(yield* startOf(moved, n.right)).toEqual([145, 67])
    }))

  it.effect("goes with a posed group it is in, scaled with it", () =>
    Effect.gen(function*() {
      const group = Visual.canvas([plain.pipe(Visual.bind(Visual.ref("in")))]).pipe(
        Visual.withId("g"),
        Visual.withPose({ scale: 2 })
      )
      // Twice as large about (120, 60): the right edge is at 160.
      expect(yield* startOf(group, Visual.ref("in").right)).toEqual([160, 60])
    }))
})

it("a ref has every spot, and its own name", () => {
  expect(Array.map(spots, ([spot]) => [n[spot].spot, n[spot].ref])).toEqual(Array.map(spots, ([spot]) => [spot, n]))
  expect(n.id).toBe("n")
})
