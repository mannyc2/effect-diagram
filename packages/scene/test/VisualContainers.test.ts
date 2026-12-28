/**
 * Where `Visual`'s containers put their children, every place added up by hand from the sizes and the gap; and the groups
 * they are drawn as.
 */
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { box, boxes, corners, draw } from "./visuals.ts"

type Corners = Readonly<Record<string, ReadonlyArray<number>>>
type Cases = ReadonlyArray<readonly [name: string, visual: Visual.Visual, expected: Corners]>

const a = box("a", 10, 20)
const b = box("b", 20, 10)
const c = box("c", 30, 30)
const abc = [a, b, c]

/** Each case drawn: the size of the whole, and each box's top left corner. */
const holds = (cases: Cases) => {
  for (const [name, visual, expected] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(yield* corners(visual)).toEqual(expected)
      }))
  }
}

describe("a row", () => {
  holds([
    ["puts its children side by side, touching, at the top", Visual.row(abc), {
      size: [60, 30],
      a: [0, 0],
      b: [10, 0],
      c: [30, 0]
    }],
    ["leaves the gap between them, and none at its ends", Visual.row(abc, { gap: 5 }), {
      size: [70, 30],
      a: [0, 0],
      b: [15, 0],
      c: [40, 0]
    }],
    ["centres them on the tallest", Visual.row(abc, { align: "center" }), {
      size: [60, 30],
      a: [0, 5],
      b: [10, 10],
      c: [30, 0]
    }],
    ["stands them on one line at the end", Visual.row(abc, { align: "end" }), {
      size: [60, 30],
      a: [0, 10],
      b: [10, 20],
      c: [30, 0]
    }],
    ["is as large as it is told, and aligns in that", Visual.row(abc, { width: 100, height: 50, align: "center" }), {
      size: [100, 50],
      a: [0, 15],
      b: [10, 20],
      c: [30, 10]
    }],
    // The inner row's boxes reach to 30, past the 25 it is told: what follows starts at 25.
    ["takes a width told as its own", Visual.row([Visual.row([a, b], { width: 25 }), c]), {
      size: [55, 30],
      a: [0, 0],
      b: [10, 0],
      c: [25, 0]
    }],
    ["of one child is as large as the child", Visual.row([a], { gap: 5 }), { size: [10, 20], a: [0, 0] }],
    ["of none has no size", Visual.row([], { gap: 5 }), { size: [0, 0] }]
  ])
})

describe("a column", () => {
  holds([
    ["puts its children one under another, at the left", Visual.column(abc), {
      size: [30, 60],
      a: [0, 0],
      b: [0, 20],
      c: [0, 30]
    }],
    ["leaves the gap between them, and none at its ends", Visual.column(abc, { gap: 5 }), {
      size: [30, 70],
      a: [0, 0],
      b: [0, 25],
      c: [0, 40]
    }],
    ["centres them on the widest", Visual.column(abc, { align: "center" }), {
      size: [30, 60],
      a: [10, 0],
      b: [5, 20],
      c: [0, 30]
    }],
    ["lines them up at the right", Visual.column(abc, { align: "end" }), {
      size: [30, 60],
      a: [20, 0],
      b: [10, 20],
      c: [0, 30]
    }],
    ["is as large as it is told, and aligns in that", Visual.column(abc, { width: 50, height: 100, align: "end" }), {
      size: [50, 100],
      a: [40, 0],
      b: [30, 20],
      c: [20, 30]
    }],
    ["takes a height told as its own", Visual.column([Visual.column([a, b], { height: 25 }), c]), {
      size: [30, 55],
      a: [0, 0],
      b: [0, 20],
      c: [0, 25]
    }]
  ])
})

describe("a stretched row or column", () => {
  const flat = Visual.rect({ width: 10 }).pipe(Visual.withId("flat"))
  const thin = Visual.rect({ height: 10 }).pipe(Visual.withId("thin"))

  it.effect("makes a rectangle with no height of its own as tall as the tallest", () =>
    Effect.gen(function*() {
      expect(yield* boxes(Visual.row([flat, b, a], { align: "stretch" }))).toEqual({
        size: [40, 20],
        flat: [0, 0, 10, 20],
        b: [10, 0, 20, 20],
        a: [30, 0, 10, 20]
      })
    }))

  it.effect("makes a rectangle with no width of its own as wide as the widest", () =>
    Effect.gen(function*() {
      const wide = box("wide", 30, 12)
      expect(yield* boxes(Visual.column([thin, wide], { align: "stretch" }))).toEqual({
        size: [30, 22],
        thin: [0, 0, 30, 10],
        wide: [0, 10, 30, 12]
      })
    }))

  it.effect("stretches to the size it is told", () =>
    Effect.gen(function*() {
      expect(yield* boxes(Visual.row([flat], { align: "stretch", height: 45 }))).toEqual({
        size: [10, 45],
        flat: [0, 0, 10, 45]
      })
      expect(yield* boxes(Visual.column([thin], { align: "stretch", width: 45 }))).toEqual({
        size: [45, 10],
        thin: [0, 0, 45, 10]
      })
    }))
})

describe("a grid", () => {
  // Two columns, 30 and 20 wide, and three rows, 20, 30 and 8 high.
  const cells = [...abc, box("d", 5, 5), box("e", 8, 8)]
  holds([
    [
      "makes each column as wide as its widest cell and each row as high as its highest",
      Visual.grid(cells, { columns: 2 }),
      { size: [50, 58], a: [0, 0], b: [30, 0], c: [0, 20], d: [30, 20], e: [0, 50] }
    ],
    ["puts one gap between columns and rows", Visual.grid(cells, { columns: 2, gap: 5 }), {
      size: [55, 68],
      a: [0, 0],
      b: [35, 0],
      c: [0, 25],
      d: [35, 25],
      e: [0, 60]
    }],
    ["takes a gap for columns and one for rows", Visual.grid(cells, { columns: 2, gap: [5, 7] }), {
      size: [55, 72],
      a: [0, 0],
      b: [35, 0],
      c: [0, 27],
      d: [35, 27],
      e: [0, 64]
    }],
    ["centres each cell in its place", Visual.grid(cells, { columns: 2, align: "center" }), {
      size: [50, 58],
      a: [10, 0],
      b: [30, 5],
      c: [0, 20],
      d: [37.5, 32.5],
      e: [11, 50]
    }],
    ["puts each cell at the end of its place", Visual.grid(cells, { columns: 2, align: "end" }), {
      size: [50, 58],
      a: [20, 0],
      b: [30, 10],
      c: [0, 20],
      d: [45, 45],
      e: [22, 50]
    }],
    ["has no more columns than cells", Visual.grid([a, b], { columns: 5, gap: 5 }), {
      size: [35, 20],
      a: [0, 0],
      b: [15, 0]
    }],
    ["has one column at least", Visual.grid([a, b], { columns: 0 }), { size: [20, 30], a: [0, 0], b: [0, 20] }],
    ["of none has no size", Visual.grid([], { columns: 2, gap: 5 }), { size: [0, 0] }]
  ])
})

describe("a facet", () => {
  const facet = (options: Omit<Visual.FacetOptions<Visual.Visual>, "data" | "render">) =>
    Visual.facet({ ...options, data: abc, render: (cell) => cell })
  // Shared, every cell is 30 by 30: the widest and the highest of all.
  holds([
    ["puts its cells in one row, all of one size", facet({ gap: 5 }), {
      size: [100, 30],
      a: [0, 0],
      b: [35, 0],
      c: [70, 0]
    }],
    ["shares the size over rows too", facet({ columns: 2, gap: [5, 7] }), {
      size: [65, 67],
      a: [0, 0],
      b: [35, 0],
      c: [0, 37]
    }],
    [
      "keeps each column's own width when x is independent",
      facet({ columns: 2, gap: [5, 7], resolve: { scale: { x: "independent" } } }),
      { size: [55, 67], a: [0, 0], b: [35, 0], c: [0, 37] }
    ],
    [
      "keeps each row's own height when y is independent",
      facet({ columns: 2, gap: [5, 7], resolve: { scale: { y: "independent" } } }),
      { size: [65, 57], a: [0, 0], b: [35, 0], c: [0, 27] }
    ],
    ["of no data has no size", Visual.facet({ data: Array.empty<Visual.Visual>(), render: (cell) => cell }), {
      size: [0, 0]
    }]
  ])

  it.effect("gives a cell its datum and its place in the data", () =>
    Effect.gen(function*() {
      const facet = Visual.facet({ data: [10, 20], render: (width, i) => box(`cell${i}`, width, 5) })
      expect(yield* boxes(facet)).toEqual({ size: [40, 5], cell0: [0, 0, 10, 5], cell1: [20, 0, 20, 5] })
    }))
})

describe("a z-stack", () => {
  // Together 30 wide (b's) and 20 high (a's), so that a has 20 to spare across and b 10 down.
  const wide = box("b", 30, 10)
  const anchors: ReadonlyArray<readonly [Visual.BoxAnchor, ReadonlyArray<number>, ReadonlyArray<number>]> = [
    ["topLeft", [0, 0], [0, 0]],
    ["top", [10, 0], [0, 0]],
    ["topRight", [20, 0], [0, 0]],
    ["left", [0, 0], [0, 5]],
    ["center", [10, 0], [0, 5]],
    ["right", [20, 0], [0, 5]],
    ["bottomLeft", [0, 0], [0, 10]],
    ["bottom", [10, 0], [0, 10]],
    ["bottomRight", [20, 0], [0, 10]]
  ]
  holds([
    ...Array.map(
      anchors,
      ([anchor, atA, atB]) =>
        [`puts its children together at ${anchor}`, Visual.zStack([a, wide], { anchor }), {
          size: [30, 20],
          a: atA,
          b: atB
        }] as const
    ),
    ["centres them when it is told nothing", Visual.zStack([a, wide]), { size: [30, 20], a: [10, 0], b: [0, 5] }]
  ])
})

describe("a canvas", () => {
  holds([
    [
      "holds its children where they are placed, else at its corner",
      Visual.canvas([
        a,
        b.pipe(Visual.place({ x: 40, y: 5 })),
        c.pipe(Visual.place({ x: 8, y: 25 }))
      ]),
      { size: [60, 55], a: [0, 0], b: [40, 5], c: [8, 25] }
    ],
    ["is as large as it is told", Visual.canvas([a], { width: 100, height: 50 }), { size: [100, 50], a: [0, 0] }],
    // The box placed in it reaches to (15, 25), which the drawing takes in; what follows starts at 10.
    [
      "takes a size told as its own",
      Visual.row([
        Visual.canvas([a.pipe(Visual.place({ x: 5, y: 5 }))], { width: 10, height: 20 }),
        b
      ]),
      { size: [30, 25], a: [5, 5], b: [10, 0] }
    ]
  ])
})

describe("room around a visual", () => {
  const paddings: ReadonlyArray<readonly [string, Visual.Padding, Corners]> = [
    ["one number on every side", 5, { size: [20, 30], a: [5, 5] }],
    ["x at the sides and y above and below", { x: 3, y: 4 }, { size: [16, 28], a: [3, 4] }],
    ["x alone", { x: 3 }, { size: [16, 20], a: [3, 0] }],
    ["y alone", { y: 4 }, { size: [10, 28], a: [0, 4] }],
    ["a number a side", { top: 1, right: 2, bottom: 3, left: 4 }, { size: [16, 24], a: [4, 1] }],
    ["the sides named, and none on the others", { left: 4 }, { size: [14, 20], a: [4, 0] }]
  ]
  holds(Array.map(paddings, ([name, padding, expected]) => [name, Visual.pad(a, padding), expected] as const))
})

describe("visuals laid over another", () => {
  const over = (...tops: ReadonlyArray<Visual.Visual>) => Visual.withOverlay(a, tops)
  const from = Visual.ref("a").top
  holds([
    ["start where it does, and the whole takes in the largest", over(b), { size: [20, 20], a: [0, 0], b: [0, 0] }],
    ["stand where they are placed, and the whole reaches as far", over(b.pipe(Visual.place({ x: 15, y: 25 }))), {
      size: [35, 35],
      a: [0, 0],
      b: [15, 25]
    }],
    // The note stands over the box, out of the drawing, and the line runs far to its right.
    [
      "take no room when they are notes and lines",
      over(
        Visual.callout(from, Visual.text("")),
        Visual.connect(from, Visual.Anchor.offset(from, 90, 0), { label: Visual.text("") })
      ),
      { size: [10, 20], a: [0, 0] }
    ]
  ])

  it.effect("are drawn after it, in the order given", () =>
    Effect.gen(function*() {
      expect(Array.map((yield* draw(over(c, b))).marks, (m) => m.id)).toEqual(["a", "c", "b"])
    }))
})

describe("one visual beside another", () => {
  const self = box("self", 40, 20)
  const that = box("that", 20, 10)
  const beside = (x: number, y: number, gap?: number) => Visual.beside(self, that, { direction: { x, y }, gap })
  holds([
    ["stands right of it, touching, the centres level", beside(1, 0), { size: [60, 20], self: [0, 0], that: [40, 5] }],
    ["keeps the gap", beside(1, 0, 5), { size: [65, 20], self: [0, 0], that: [45, 5] }],
    ["stands left of it", beside(-1, 0, 5), { size: [65, 20], self: [25, 0], that: [0, 5] }],
    ["stands under it", beside(0, 1, 5), { size: [40, 35], self: [0, 0], that: [10, 25] }],
    ["stands over it", beside(0, -1, 5), { size: [40, 35], self: [0, 15], that: [10, 0] }],
    // Along (3, 4) / 5 the first reaches (0.6 · 40 + 0.8 · 20) / 2 = 20 from its centre and the second 10, so with the
    // gap of 5 the centres are 35 apart: from (20, 10) to (41, 38).
    ["stands off at an angle as far as both reach that way", beside(3, 4, 5), {
      size: [51, 43],
      self: [0, 0],
      that: [31, 33]
    }],
    ["stands right of it when the direction has no length", beside(0, 0), {
      size: [60, 20],
      self: [0, 0],
      that: [40, 5]
    }]
  ])
})

describe("the groups a visual draws", () => {
  const leaf = Visual.rect({ width: 5, height: 5 })
  /** Each group with the one it is in, and each mark's group. */
  const groupsOf = (v: Visual.Visual) =>
    Effect.map(draw(v), (scene) => ({
      groups: Array.map(scene.groups ?? [], (g) => [g.id, g.parent]),
      marks: Array.map(scene.marks, (m) => m.group)
    }))

  it.effect("are its containers with an id, a pose or an opacity, each in the nearest around it", () =>
    Effect.gen(function*() {
      const inner = Visual.row([Visual.column([leaf]).pipe(Visual.withId("in"))])
      expect(yield* groupsOf(Visual.row([inner, leaf]).pipe(Visual.withId("out")))).toEqual({
        groups: [["out", undefined], ["in", "out"]],
        marks: ["in", "out"]
      })
      expect((yield* groupsOf(Visual.row([leaf]).pipe(Visual.withPose({ x: 1 })))).marks).toEqual(["v"])
      expect((yield* groupsOf(Visual.row([leaf]).pipe(Visual.withOpacity(0.5)))).marks).toEqual(["v"])
    }))

  it.effect("are none for a container with none of these, nor for a shape", () =>
    Effect.gen(function*() {
      expect(yield* groupsOf(Visual.row([leaf]))).toEqual({ groups: [], marks: [undefined] })
      const shape = leaf.pipe(Visual.withId("a"), Visual.withPose({ x: 1 }), Visual.withOpacity(0.5))
      expect(yield* groupsOf(shape)).toEqual({ groups: [], marks: [undefined] })
    }))

  it.effect("hold the lines drawn over them, heads and labels too", () =>
    Effect.gen(function*() {
      const from = Visual.ref("a")
      const to = Visual.ref("b")
      const line = Visual.connect(from.right, to.left, { crossing: "gap", label: "x", labelSide: "center" })
      const v = Visual.row([a, b], { gap: 60 }).pipe(
        Visual.withOverlay([line, Visual.callout(from.top, box("tag", 5, 5), { arrow: "target" })]),
        Visual.withId("g")
      )
      const { marks } = yield* groupsOf(v)
      // Two boxes; a gap, a line, a head, a backing and a word; a leader, a head and a note.
      expect(marks).toEqual(Array.replicate("g", 10))
    }))
})
