/**
 * `Visual`'s relations: what `align`, `distribute` and `place` at an anchor move, and in which order; the frame that
 * `surround` draws; and how those that can't be met fail. Each box stands in a canvas of its own put at a point, so it
 * starts there and is free to move.
 */
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import { box, boxes, boxesOf, corners, draw, markOf, tidy } from "./visuals.ts"

const refs = (...names: ReadonlyArray<string>) => Array.map(names, (name) => Visual.ref(name))

/** A box that starts at a point and that a relation may move. */
const free = (name: string, width: number, height: number, x: number, y: number) =>
  Visual.canvas([box(name, width, height)]).pipe(Visual.place({ x, y }))

const a = free("a", 10, 20, 103, 104)
const b = free("b", 20, 10, 150, 160)
const c = free("c", 30, 30, 200, 120)
/** The three boxes, under some relations. */
const abc = (...relations: ReadonlyArray<Visual.Relation>) =>
  Visual.canvas([a, b, c]).pipe(Visual.withRelations(relations))
const start = { a: [103, 104], b: [150, 160], c: [200, 120] }
/** The three and a small fourth, `d`, under some relations. */
const four = (relations: ReadonlyArray<Visual.Relation>) =>
  Visual.canvas([a, b, c, free("d", 5, 5, 300, 100)]).pipe(Visual.withRelations(relations))

/** a (10 by 20) and b (20 by 10) in a row, 5 apart: together 35 by 20. */
const near = Visual.row([box("a", 10, 20), box("b", 20, 10)], { gap: 5 })
/** The two in a frame `f`. */
const framed = (options?: Visual.SurroundOptions) =>
  near.pipe(Visual.withRelations([Visual.surround(refs("a", "b"), { id: "f", ...options })]))

describe("align", () => {
  type Row = readonly [axis: Visual.AlignAxis, order: ReadonlyArray<string>, values: Readonly<Record<string, number>>]
  // Where the edge or middle named is in a, b and c at the start, and from those the least, the most and the mean. The
  // first is one that is neither the least nor the most.
  const across = ["b", "c", "a"]
  const down = ["c", "b", "a"]
  const table: ReadonlyArray<Row> = [
    ["left", across, { first: 150, min: 103, max: 200, mean: 151 }],
    ["centerX", across, { first: 160, min: 108, max: 215, mean: 161 }],
    ["right", across, { first: 170, min: 113, max: 230, mean: 171 }],
    ["top", down, { first: 120, min: 104, max: 160, mean: 128 }],
    ["centerY", down, { first: 135, min: 114, max: 165, mean: 138 }],
    ["bottom", down, { first: 150, min: 124, max: 170, mean: 148 }]
  ]
  /** How much of a box lies before the edge or middle an axis names. */
  const share = { left: 0, centerX: 0.5, right: 1, top: 0, centerY: 0.5, bottom: 1 }

  for (const [axis, order, values] of table) {
    for (const guide of ["first", "min", "max", "mean"] as const) {
      it.effect(`${axis} puts every ref at the ${guide}'s, and moves none the other way`, () =>
        Effect.gen(function*() {
          const drawn = boxesOf(yield* draw(abc(Visual.align(axis, refs(...order), { guide }))))
          const along = order === across ? 0 : 1
          const other = 1 - along
          for (const [name, at] of Record.toEntries(drawn)) {
            expect(tidy((at[along] ?? NaN) + share[axis] * (at[along + 2] ?? NaN)), name).toBe(values[guide])
          }
          expect([drawn["a"]?.[other], drawn["b"]?.[other], drawn["c"]?.[other]]).toEqual(
            Array.map([start.a, start.b, start.c], (at) => at[other])
          )
        }))
    }
  }

  it.effect("goes by the first unless told", () =>
    Effect.gen(function*() {
      expect(yield* corners(abc(Visual.align("left", refs("b", "a", "c"))))).toMatchObject({
        a: [150, 104],
        b: [150, 160],
        c: [150, 120]
      })
    }))

  it.effect("of one ref or none moves nothing", () =>
    Effect.gen(function*() {
      expect(yield* corners(abc(Visual.align("left", refs("a")), Visual.align("top", [])))).toMatchObject(start)
    }))
})

describe("distribute", () => {
  const cases: ReadonlyArray<readonly [string, Visual.Relation, Readonly<Record<string, ReadonlyArray<number>>>]> = [
    // a ends at 113: b from 121 to 141, and c from 149.
    ["puts each ref a gap after the one before", Visual.distribute("horizontal", refs("a", "b", "c"), { spacing: 8 }), {
      ...start,
      b: [121, 160],
      c: [149, 120]
    }],
    // a ends at 124: c from 132 to 162, and b from 170.
    ["puts them under each other too", Visual.distribute("vertical", refs("a", "c", "b"), { spacing: 8 }), {
      ...start,
      c: [200, 132],
      b: [150, 170]
    }],
    ["lets them overlap by a gap under nothing", Visual.distribute("horizontal", refs("a", "b"), { spacing: -5 }), {
      ...start,
      b: [108, 160]
    }],
    // From a's end at 113 to c's start at 200 are 87, of which b takes 20: 33.5 on each side.
    [
      "shares the room between the first and the last, which stay",
      Visual.distribute("horizontal", refs("a", "b", "c"), { spacing: "even" }),
      { ...start, b: [146.5, 160] }
    ],
    // From a's foot at 124 to b's top at 160 are 36, of which c takes 30.
    ["shares it downwards too", Visual.distribute("vertical", refs("a", "c", "b"), { spacing: "even" }), {
      ...start,
      c: [200, 127]
    }],
    ["evenly moves neither of two", Visual.distribute("horizontal", refs("a", "c"), { spacing: "even" }), start],
    ["of one ref moves nothing", Visual.distribute("horizontal", refs("b"), { spacing: 8 }), start],
    ["of none moves nothing", Visual.distribute("horizontal", [], { spacing: "even" }), start]
  ]
  for (const [name, relation, expected] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(yield* corners(abc(relation))).toMatchObject(expected)
      }))
  }

  it.effect("evenly gives every gap between four the same room", () =>
    Effect.gen(function*() {
      const four = Visual.canvas([a, b, c, free("d", 5, 5, 301, 100)]).pipe(
        Visual.withRelations([Visual.distribute("horizontal", refs("a", "b", "c", "d"), { spacing: "even" })])
      )
      // From 113 to 301 are 188, of which b and c take 50: 138 in three.
      expect(yield* corners(four)).toMatchObject({ ...start, b: [159, 160], c: [225, 120], d: [301, 100] })
    }))
})

describe("relations that build on each other", () => {
  // b takes a's left (103), c stands 8 after b (from 131 to 161), and d ends where c does.
  const chain = [
    Visual.align("left", refs("a", "b")),
    Visual.distribute("horizontal", refs("b", "c"), { spacing: 8 }),
    Visual.align("right", refs("c", "d"))
  ]
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    it.effect(`come out the same given in the order ${Array.join(Array.map(order, (i) => `${i + 1}`), ", ")}`, () =>
      Effect.gen(function*() {
        const given = Array.flatMap(order, (i) => Array.take(Array.drop(chain, i), 1))
        expect(yield* corners(four(given))).toMatchObject({
          a: [103, 104],
          b: [103, 160],
          c: [131, 120],
          d: [156, 100]
        })
      }))
  }

  it.effect("wait for every one they read", () =>
    Effect.gen(function*() {
      const v = Visual.canvas([a, b, c, free("d", 5, 5, 300, 100), free("m", 12, 5, 0, 0)]).pipe(
        Visual.withRelations([
          Visual.distribute("horizontal", refs("b", "m", "d"), { spacing: "even" }),
          Visual.align("left", refs("a", "b")),
          Visual.align("right", refs("c", "d"))
        ])
      )
      // From b's end at 123 to d's start at 225 are 102, of which m takes 12: 45 on each side.
      expect(yield* corners(v)).toMatchObject({ b: [103, 160], d: [225, 100], m: [168, 0] })
    }))
})

describe("a visual placed at an anchor", () => {
  const { Anchor } = Visual
  const refA = Visual.ref("a")
  const refB = Visual.ref("b")
  const note = (at: Visual.AnchorExpr) => box("note", 6, 4).pipe(Visual.place(at))

  it.effect("has its top left corner there", () =>
    Effect.gen(function*() {
      const v = Visual.canvas([a, b, note(Anchor.offset(refA.right, 5, -2))]).pipe(Visual.withRelations([]))
      expect(yield* corners(v)).toMatchObject({ ...{ a: start.a, b: start.b }, note: [118, 112] })
    }))

  it.effect("follows what a relation moves, across and down", () =>
    Effect.gen(function*() {
      const v = Visual.canvas([note(refA.bottomRight), a, b]).pipe(
        Visual.withRelations([Visual.align("left", [refB, refA]), Visual.align("top", [refB, refA])])
      )
      expect(yield* corners(v)).toMatchObject({ a: [150, 160], note: [160, 180] })
    }))

  it.effect("is on the outline of what isn't a box", () =>
    Effect.gen(function*() {
      const dot = Visual.circle({ radius: 10 }).pipe(Visual.bind(Visual.ref("dot")), Visual.place({ x: 20, y: 30 }))
      const v = Visual.canvas([dot, note(Visual.ref("dot").angle(90))]).pipe(Visual.withRelations([]))
      expect(yield* corners(v)).toMatchObject({ note: [30, 50] })
    }))

  it.effect("is read by a relation that follows it", () =>
    Effect.gen(function*() {
      const v = Visual.canvas([a, b, note(refA.topRight)]).pipe(
        Visual.withRelations([Visual.align("left", [Visual.ref("note"), refB])])
      )
      expect(yield* corners(v)).toMatchObject({ note: [113, 104], b: [113, 160] })
    }))
})

describe("a frame", () => {
  const paddings: ReadonlyArray<readonly [string, Visual.Padding | undefined, ReadonlyArray<number>]> = [
    // The room on the left, above, on the right and below.
    ["12 unless told", undefined, [12, 12, 12, 12]],
    ["one number", 5, [5, 5, 5, 5]],
    ["x and y", { x: 3, y: 4 }, [3, 4, 3, 4]],
    ["a number a side", { left: 1, top: 2, right: 3, bottom: 4 }, [1, 2, 3, 4]]
  ]
  for (const [name, padding, [left = 0, top = 0, right = 0, bottom = 0]] of paddings) {
    it.effect(`leaves its padding around what it holds, which moves as one: ${name}`, () =>
      Effect.gen(function*() {
        expect(yield* boxes(framed({ padding }))).toEqual({
          size: [left + 35 + right, top + 20 + bottom],
          f: [0, 0, left + 35 + right, top + 20 + bottom],
          a: [left, top, 10, 20],
          b: [left + 15, top, 20, 10]
        })
      }))
  }

  it.effect("goes around the visuals named, and no other", () =>
    Effect.gen(function*() {
      const three = Visual.row([box("a", 10, 20), box("b", 20, 10), box("c", 30, 30)], { gap: 5 })
      const { f } = yield* boxes(
        three.pipe(Visual.withRelations([Visual.surround(refs("b"), { id: "f", padding: 2 })]))
      )
      // b is at 15; two px around it is above the row, so the whole moves down by 2.
      expect(f).toEqual([13, 0, 24, 14])
    }))

  it.effect("is a group in the look's border and corners, behind what it holds", () =>
    Effect.gen(function*() {
      const scene = yield* draw(framed())
      const mark = markOf(scene, "f")
      expect(mark).toMatchObject({ role: "group", radius: 12, paint: { stroke: "border" } })
      expect(mark.paint?.fill).toBe(undefined)
      expect(scene.marks[0]).toBe(mark)
    }))

  it.effect("keeps the paint, the corners and the role it is told", () =>
    Effect.gen(function*() {
      const told = { fill: "subtle", opacity: 0.5, radius: 3, role: "decoration" } as const
      const mark = markOf(yield* draw(framed(told)), "f")
      expect(mark).toMatchObject({ role: "decoration", radius: 3 })
      expect(mark.paint).toEqual({ fill: "subtle", opacity: 0.5 })
      expect(markOf(yield* draw(framed({ stroke: "accent" })), "f").paint).toEqual({ stroke: "accent" })
    }))

  it.effect("told no id is named by what it holds", () =>
    Effect.gen(function*() {
      const scene = yield* draw(near.pipe(Visual.withRelations([Visual.surround(refs("a", "b"))])))
      expect(Array.map(scene.marks, (m) => m.id)).toEqual(["surround(a,b)", "a", "b"])
    }))

  it.effect("among others is drawn in the order of their ids, whatever order they are given in", () =>
    Effect.gen(function*() {
      const three = Visual.row([near, box("c", 5, 5)])
      const frames = [
        Visual.surround(refs("a"), { id: "n" }),
        Visual.surround(refs("a", "b", "c"), { id: "m" }),
        Visual.surround(refs("c"), { id: "p" })
      ]
      for (const given of [frames, Array.reverse(frames)]) {
        const scene = yield* draw(three.pipe(Visual.withRelations(given)))
        expect(Array.map(scene.marks, (m) => m.id)).toEqual(["m", "n", "p", "a", "b", "c"])
      }
    }))
})

describe("a frame's label", () => {
  const tag = box("tag", 14, 6)
  type Case = readonly [
    position: Visual.SurroundOptions["labelPosition"],
    where: "above" | "below",
    along: "left" | "middle"
  ]
  const cases: ReadonlyArray<Case> = [
    [undefined, "above", "left"],
    ["topLeft", "above", "left"],
    ["top", "above", "middle"],
    ["bottomLeft", "below", "left"],
    ["bottom", "below", "middle"]
  ]
  /** A box's sides, from its x, y, width and height. */
  const sides = ([x = NaN, y = NaN, w = NaN, h = NaN]: ReadonlyArray<number> = []) => ({
    left: x,
    top: y,
    right: x + w,
    bottom: y + h,
    middle: x + w / 2
  })
  for (const [labelPosition, where, along] of cases) {
    it.effect(`at ${labelPosition ?? "no place told"} is in the frame, ${where} what that holds, at its ${along}`, () =>
      Effect.gen(function*() {
        const drawn = yield* boxes(
          framed({ label: tag, labelPosition, padding: { left: 5, right: 9, top: 4, bottom: 7 } })
        )
        const label = sides(drawn["tag"])
        const frame = sides(drawn["f"])
        const held = sides(drawn["a"])
        expect(label.top).toBeGreaterThan(frame.top)
        expect(label.bottom).toBeLessThan(frame.bottom)
        if (where === "above") expect(label.bottom).toBeLessThanOrEqual(held.top)
        else expect(label.top).toBeGreaterThanOrEqual(held.bottom)
        if (along === "left") expect(label.left).toBe(held.left)
        else expect(label.middle).toBe(frame.middle)
        // What the frame holds keeps its padding on the side the label isn't.
        if (where === "above") expect(frame.bottom - held.bottom).toBe(7)
        else expect(held.top - frame.top).toBe(4)
      }))
  }

  // 60 wide over the 35 that a and b take: 5, 60 and 9 across, and 4, 10 for the label's band, 20 and 7 down.
  const wider: ReadonlyArray<
    readonly [Visual.SurroundOptions["labelPosition"], way: string, Readonly<Record<string, ReadonlyArray<number>>>]
  > = [
    ["topLeft", "to the right", { tag: [5, 2, 60, 6], a: [5, 14, 10, 20], b: [20, 14, 20, 10] }],
    ["top", "to both sides", { tag: [7, 2, 60, 6], a: [17.5, 14, 10, 20], b: [32.5, 14, 20, 10] }]
  ]
  for (const [labelPosition, way, held] of wider) {
    it.effect(`at ${labelPosition} is in the frame where it is wider than what that holds: it grows ${way}`, () =>
      Effect.gen(function*() {
        const padding = { left: 5, right: 9, top: 4, bottom: 7 }
        const drawn = yield* boxes(framed({ label: box("tag", 60, 6), labelPosition, padding }))
        expect(drawn).toEqual({ size: [74, 41], f: [0, 0, 74, 41], ...held })
      }))
  }

  it.effect("given as words is a label in the quieter text, named under the frame", () =>
    Effect.gen(function*() {
      const label = markOf(yield* draw(framed({ label: "abc" })), "f.label")
      expect(label).toMatchObject({ role: "label", lines: ["abc"], font: { weight: 500 }, paint: { fill: "text2" } })
    }))
})

/** How the drawing of a visual fails, and what is told of it. */
const failure = (v: Visual.Visual) => Effect.flip(draw(v))
const told = (e: Visual.LayoutError) => [e.reason, e.node, e.dimensions, e.owners]

describe("a relation that moves what a container places", () => {
  const one = box("a", 10, 10)
  const other = box("b", 10, 10)
  const both = [one, other]
  const own = Visual.customLayout({
    key: "k",
    version: 1,
    children: [{ id: "a", visual: one }],
    solve: () => ({ size: { width: 10, height: 10 }, positions: new Map([["a", { x: 0, y: 0 }]]) })
  })
  type Case = readonly [name: string, holder: Visual.Visual, owner: string, across: string, down: string]
  // Each container with what it calls itself, and which edge or middle of its children it holds, across and down.
  const cases: ReadonlyArray<Case> = [
    ["a row", Visual.row(both), "row", "left", "top"],
    ["a row that centres", Visual.row(both, { align: "center" }), "row", "left", "centerY"],
    ["a row that aligns at the end", Visual.row(both, { align: "end" }), "row", "left", "bottom"],
    ["a row that stretches", Visual.row(both, { align: "stretch" }), "row", "left", "top"],
    ["a column", Visual.column(both), "column", "left", "top"],
    ["a column that centres", Visual.column(both, { align: "center" }), "column", "centerX", "top"],
    ["a column that aligns at the end", Visual.column(both, { align: "end" }), "column", "right", "top"],
    ["a column that stretches", Visual.column(both, { align: "stretch" }), "column", "left", "top"],
    ["a grid", Visual.grid(both, { columns: 1 }), "grid", "left", "top"],
    ["a grid that centres", Visual.grid(both, { columns: 1, align: "center" }), "grid", "centerX", "centerY"],
    ["a grid that aligns at the end", Visual.grid(both, { columns: 1, align: "end" }), "grid", "right", "bottom"],
    ["a z-stack", Visual.zStack(both), "zStack", "centerX", "centerY"],
    ["a z-stack at a corner", Visual.zStack(both, { anchor: "topLeft" }), "zStack", "left", "top"],
    ["a z-stack at the far corner", Visual.zStack(both, { anchor: "bottomRight" }), "zStack", "right", "bottom"],
    ["padding", Visual.pad(one, 2), "pad", "left", "top"],
    ["a backdrop", Visual.withBackdrop(one, other), "backdrop", "left", "top"],
    ["what is behind", Visual.withBackdrop(other, one), "backdrop", "left", "top"],
    ["one beside another", Visual.beside(other, one, { direction: { x: 1, y: 0 } }), "beside", "centerX", "centerY"],
    ["a layout of one's own", own, "customLayout(k)", "left", "top"],
    ["a place given", Visual.place(one, { x: 0, y: 0 }), "place", "left", "top"],
    ["a container with an id", Visual.row(both).pipe(Visual.withId("cards")), "row#cards", "left", "top"],
    ["a container with a name", Visual.row(both).pipe(Visual.bind(Visual.ref("cards"))), "row#cards", "left", "top"]
  ]
  for (const [name, holder, owner, across, down] of cases) {
    it.effect(`is refused, naming both: ${name}`, () =>
      Effect.gen(function*() {
        const aligned = (axis: Visual.AlignAxis) =>
          failure(
            Visual.canvas([holder, box("z", 10, 10)]).pipe(
              Visual.withRelations([Visual.align(axis, refs("z", "a"), { id: "r" })])
            )
          )
        expect(told(yield* aligned("right"))).toEqual(["Overconstrained", "a", [across, "right"], [owner, "r"]])
        expect(told(yield* aligned("bottom"))).toEqual(["Overconstrained", "a", [down, "bottom"], [owner, "r"]])
      }))
  }

  it.effect("says so in one line", () =>
    Effect.gen(function*() {
      const e = yield* failure(
        Visual.row(both).pipe(Visual.withRelations([Visual.align("right", refs("a", "b"), { id: "r" })]))
      )
      expect(Visual.isLayoutError(e)).toBe(true)
      expect(e.message).toBe("Overconstrained at \"b\": left, right by row, r")
    }))
})

describe("relations that can't be met", () => {
  it.effect("wait for each other: those in the circle are named, and no other", () =>
    Effect.gen(function*() {
      const e = yield* failure(four([
        Visual.align("top", refs("a", "b"), { id: "apart" }),
        Visual.align("left", refs("a", "b"), { id: "ab" }),
        Visual.align("left", refs("c", "d"), { id: "after" }),
        Visual.align("left", refs("b", "c"), { id: "bc" }),
        Visual.distribute("horizontal", refs("c", "a"), { id: "ca", spacing: 4 })
      ]))
      expect(told(e)).toEqual(["Cycle", "b", ["left"], ["ab", "bc", "ca"]])
      expect(e.message).toBe("Cycle at \"b\": left by ab, bc, ca")
    }))

  it.effect("place a visual at an anchor on itself, or on what it holds", () =>
    Effect.gen(function*() {
      const placed = (v: Visual.Visual) => failure(Visual.canvas([v]).pipe(Visual.withRelations([])))
      const self = yield* placed(box("a", 10, 10).pipe(Visual.place(Visual.ref("a").right)))
      expect(told(self)).toEqual(["Cycle", "a", ["left", "top"], ["place(a)"]])
      const inside = Visual.row([box("b", 10, 10)]).pipe(Visual.withId("holder"), Visual.place(Visual.ref("b").right))
      expect(told(yield* placed(inside))).toEqual(["Cycle", "holder", ["left", "top"], ["place(holder)"]])
    }))

  it.effect("never come to rest: the one that goes on is named", () =>
    Effect.gen(function*() {
      // b is to start where z does, but z stands after the canvas b is in: as far as b moves, z is pushed on.
      const v = Visual.row([Visual.canvas([box("b", 10, 10)]), box("z", 10, 10)]).pipe(
        Visual.withRelations([Visual.align("left", refs("z", "b"), { id: "r" })])
      )
      const e = yield* failure(v)
      expect([e.reason, e.owners]).toEqual(["NotConverged", ["r"]])
    }))

  it.effect("are of a kind Visual doesn't make: named by their id", () =>
    Effect.gen(function*() {
      const odd = { ...Visual.align("left", refs("a", "b"), { id: "odd" }), _tag: "Odd" }
      expect(told(yield* failure(abc(odd)))).toEqual(["SolverFailed", "odd", [], ["odd"]])
    }))
})

describe("what stands around a visual a relation moves", () => {
  // Both start at the canvas's corner; b goes to 18, so the canvas becomes 38 wide.
  const pair = Visual.canvas([box("a", 10, 20), box("b", 20, 10)])
  const spread = Visual.withRelations([Visual.distribute("horizontal", refs("a", "b"), { spacing: 8 })])

  it.effect("makes room for it: what follows in a row", () =>
    Effect.gen(function*() {
      expect(yield* corners(Visual.row([pair, box("z", 5, 5)]).pipe(spread))).toEqual({
        size: [43, 20],
        a: [0, 0],
        b: [18, 0],
        z: [38, 0]
      })
    }))

  it.effect("grows with it: a backdrop, and the room around", () =>
    Effect.gen(function*() {
      const back = Visual.rect({}).pipe(Visual.withId("back"))
      expect(yield* boxes(pair.pipe(Visual.pad(3), Visual.withBackdrop(back), spread))).toEqual({
        size: [44, 26],
        back: [0, 0, 44, 26],
        a: [3, 3, 10, 20],
        b: [21, 3, 20, 10]
      })
    }))
})
