/**
 * `Visual.connect`: the way a line takes from one visual to another, its arrowheads and its label. Both boxes are 20 by
 * 10; `a` is at (0, 0), so its right side is at (20, 5) and its foot at (10, 10), and `b` is put where a test says. And
 * `Visual.callout`: a note put by a visual, and the leader from the note to it.
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { isPath, measure } from "./fixtures.ts"
import { bends, box, boxes, boxesOf, draw, handles, look, markOf, tidy } from "./visuals.ts"

const a = Visual.ref("a")
const b = Visual.ref("b")
const boxA = box("a", 20, 10)
const boxB = (x: number, y: number) => box("b", 20, 10).pipe(Visual.place({ x, y }))

/** `a`, and `b` at a point, with a line `e` between two of their anchors. */
const joined = (
  [x, y]: readonly [x: number, y: number],
  options?: Visual.ConnectOptions,
  [from, to]: readonly [Visual.AnchorExpr, Visual.AnchorExpr] = [a.right, b.left]
) =>
  Visual.canvas([boxA, boxB(x, y)]).pipe(
    Visual.withOverlay([Visual.connect(from, to, { id: "e", arrow: "none", ...options })])
  )

const third = (n: number) => tidy(n / 3)

describe("a curved line, which a line is unless told", () => {
  const middle = Visual.Anchor.lerp(a.left, a.right, 0.5)
  const cases: ReadonlyArray<readonly [string, Visual.Visual, ReadonlyArray<ReadonlyArray<number>>]> = [
    // 40 from side to side, so its handles reach a third of that.
    ["leaves and enters straight out of the sides", joined([60, 0]), [[20, 5], [third(100), 5], [third(140), 5], [
      60,
      5
    ]]],
    // From the foot (10, 10) to the left side at (40, 50) are 30 and 40: 50 apart.
    ["leaves down from a foot", joined([40, 45], {}, [a.bottom, b.left]), [
      [10, 10],
      [10, third(80)],
      [third(70), 50],
      [40, 50]
    ]],
    // From (20, 10) to (50, 50) are 50 again; a third of that at 45° is 50 / 3 / √2 each way.
    ["leaves a corner at 45°", joined([50, 50], {}, [a.bottomRight, b.topLeft]), [
      [20, 10],
      [tidy(20 + 50 / 3 / Math.SQRT2), tidy(10 + 50 / 3 / Math.SQRT2)],
      [tidy(50 - 50 / 3 / Math.SQRT2), tidy(50 - 50 / 3 / Math.SQRT2)],
      [50, 50]
    ]],
    // The centres are 60 apart; the line is seen from one side to the other.
    ["between centres goes from one to the other", joined([60, 0], {}, [a.center, b.center]), [
      [20, 5],
      [30, 5],
      [50, 5],
      [60, 5]
    ]],
    ["from a point to itself is that point", joined([60, 0], {}, [middle, middle]), [[10, 5], [10, 5], [10, 5], [
      10,
      5
    ]]],
    // From (21, 5) to (51, 45): 30 and 40, so 50 apart.
    [
      "leaves an anchor off a side as it would the side",
      joined([60, 40], {}, [
        Visual.Anchor.offset(a.right, 1, 0),
        Visual.Anchor.offset(b.left, -9, 0)
      ]),
      [[21, 5], [tidy(21 + 50 / 3), 5], [tidy(51 - 50 / 3), 45], [51, 45]]
    ]
  ]
  for (const [name, visual, expected] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(handles(markOf(yield* draw(visual), "e"))).toEqual(expected)
      }))
  }
})

describe("a line at right angles", () => {
  type Case = readonly [
    name: string,
    at: readonly [number, number],
    ends: readonly [Visual.AnchorExpr, Visual.AnchorExpr],
    expected: ReadonlyArray<ReadonlyArray<number>>
  ]
  const cases: ReadonlyArray<Case> = [
    ["turns halfway from side to side", [60, 40], [a.right, b.left], [[20, 5], [40, 5], [40, 45], [60, 45]]],
    ["turns halfway from foot to top", [60, 40], [a.bottom, b.top], [[10, 10], [10, 25], [70, 25], [70, 40]]],
    ["turns once from a side to a top", [60, 40], [a.right, b.top], [[20, 5], [70, 5], [70, 40]]],
    ["turns once from a foot to a side", [60, 40], [a.bottom, b.left], [[10, 10], [10, 45], [60, 45]]],
    ["runs straight between sides that are level", [60, 0], [a.right, b.left], [[20, 5], [60, 5]]],
    ["runs straight down to a top right under it", [0, 40], [a.bottom, b.top], [[10, 10], [10, 40]]]
  ]
  for (const [name, at, ends, expected] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(bends(markOf(yield* draw(joined(at, { route: "orthogonal" }, ends)), "e"))).toEqual(expected)
      }))
  }

  /** Whether a run between two bends passes through a box, more than along its edge. */
  const through = ([[x0 = NaN, y0 = NaN], [x1 = NaN, y1 = NaN]]: readonly [
    ReadonlyArray<number>,
    ReadonlyArray<number>
  ], [x = NaN, y = NaN, w = NaN, h = NaN]: ReadonlyArray<number>) =>
    Math.max(x0, x1) > x && Math.min(x0, x1) < x + w && Math.max(y0, y1) > y && Math.min(y0, y1) < y + h

  // From (20, 25) to (60, 65) the way halfway is at x 40. Another box, 10 by 10, stands on it or beside it.
  const others: ReadonlyArray<readonly [name: string, x: number, y: number, halfway: boolean]> = [
    ["on it", 35, 40, false],
    ["on its first run", 25, 20, false],
    ["right of it", 42, 40, true],
    ["left of it", 28, 40, true],
    ["over it", 35, 5, true],
    ["under it", 35, 68, true],
    ["with its left side on it", 40, 40, true],
    ["with its right side on it", 30, 40, true],
    ["with its top on its first run", 25, 25, true],
    ["with its foot on its first run", 25, 15, true]
  ]
  for (const [name, x, y, halfway] of others) {
    it.effect(`${halfway ? "keeps its way by" : "goes around"} a box that stands ${name}`, () =>
      Effect.gen(function*() {
        const boxes = [
          boxA.pipe(Visual.place({ x: 0, y: 20 })),
          boxB(60, 60),
          box("c", 10, 10).pipe(Visual.place({ x, y }))
        ]
        const line = Visual.connect(a.right, b.left, { id: "e", route: "orthogonal", arrow: "none" })
        const at = bends(markOf(yield* draw(Visual.canvas(boxes).pipe(Visual.withOverlay([line]))), "e"))
        const runs = Array.zip(at, Array.drop(at, 1))
        expect(Array.filter(runs, (run) => through(run, [x, y, 10, 10]))).toEqual([])
        expect([at[0], at.at(-1)]).toEqual([[20, 25], [60, 65]])
        expect(at.length === 4 && at[1]?.[0] === 40).toBe(halfway)
      }))
  }
})

describe("arrowheads", () => {
  // The line runs level from (20, 5) to (60, 5). A head on a line 1 wide is 6 long and as wide, its tip on the visual.
  const head = [[54, 2], [60, 5], [54, 8]]
  const tail = [[26, 8], [20, 5], [26, 2]]
  const straight = { route: "straight" } as const
  /** The heads drawn: the shapes that close. */
  const headsOf = (scene: Scene.Scene) =>
    Array.filter(scene.marks, (m) => isPath(m) && m.outline.contours[0]?.closed === true)
  /** A head's corners: its outline is written back to its start. */
  const tips = (m: Scene.Mark) => Array.dropRight(bends(m), 1)

  const arrows: ReadonlyArray<readonly [string, Visual.ConnectOptions, ReadonlyArray<ReadonlyArray<object>>]> = [
    ["at the end unless told", { arrow: undefined }, [head]],
    ["at the end", { arrow: "end" }, [head]],
    ["at the start", { arrow: "start" }, [tail]],
    ["at both ends", { arrow: "both" }, [head, tail]],
    ["at neither", { arrow: "none" }, []],
    ["at an end told by name", { arrow: "none", tail: "arrow" }, [tail]],
    ["not where told none", { arrow: "both", head: "none" }, [tail]],
    ["as an arrow where the look has no such marker", { arrow: "none", head: "no such" }, [head]]
  ]
  for (const [name, options, expected] of arrows) {
    it.effect(`stand ${name}`, () =>
      Effect.gen(function*() {
        const scene = yield* draw(joined([60, 0], { ...straight, ...options }))
        expect(Array.map(headsOf(scene), tips)).toEqual(expected)
      }))
  }

  it.effect("grow with the line's width, in its colour", () =>
    Effect.gen(function*() {
      const scene = yield* draw(joined([60, 0], { ...straight, arrow: "end", stroke: "accent", strokeWidth: 5 }))
      // Six times 0.8 of the width: 24.
      expect(Array.map(headsOf(scene), (m) => [tips(m), m.paint, m.role])).toEqual([
        [[[36, -7], [60, 5], [36, 17]], { fill: "accent" }, "edge"]
      ])
    }))

  it.effect("cover the end of the line, which stops under them", () =>
    Effect.gen(function*() {
      const [from, to] = bends(markOf(yield* draw(joined([60, 0], { ...straight, arrow: "both" })), "e"))
      expect(from?.[0]).toBeGreaterThan(20)
      expect(from?.[0]).toBeLessThan(26)
      expect(to?.[0]).toBeGreaterThan(54)
      expect(to?.[0]).toBeLessThan(60)
    }))

  it.effect("that aren't filled are drawn in the line's stroke, and the line runs to its end", () =>
    Effect.gen(function*() {
      // A stroke across the end, and a triangle seen through: both 4 long and wide.
      const markers: Look.Look["markers"] = {
        bar: { path: "M1 0L1 1", size: 4, filled: false },
        hollow: { path: "M0 0L1 0.5L0 1Z", size: 4, filled: false }
      }
      const v = joined([60, 0], { ...straight, head: "bar", tail: "hollow", stroke: "accent", strokeWidth: 1.25 })
      const scene = yield* Visual.compile(v, { measure, look: Look.merge(look, { markers }) })
      const [line, bar, hollow] = Array.filter(scene.marks, isPath)
      const stroke = { stroke: "accent", strokeWidth: 1.25 }
      expect([line && bends(line), line?.paint]).toEqual([[[20, 5], [60, 5]], stroke])
      expect([bar && bends(bar), bar?.paint]).toEqual([[[60, 3], [60, 7]], { ...stroke, fill: "none" }])
      expect([hollow && tips(hollow), hollow?.paint]).toEqual([
        [[24, 7], [20, 5], [24, 3]],
        { ...stroke, fill: "canvas" }
      ])
    }))

  it.effect("are none in a look without any, and the line runs to its ends", () =>
    Effect.gen(function*() {
      const v = joined([60, 0], { ...straight, arrow: "both" })
      const scene = yield* Visual.compile(v, { measure, look: { ...look, markers: {} } })
      expect(Array.map(scene.marks, (m) => m.id)).toEqual(["a", "b", "e"])
      expect(bends(markOf(scene, "e"))).toEqual([[20, 5], [60, 5]])
    }))

  it.effect("stand at the ends of a line drawn on its own", () =>
    Effect.gen(function*() {
      const line = Visual.line({ x: 0, y: 0 }, { x: 40, y: 0 }, { head: "arrow", tail: "arrow", stroke: "accent" })
      const scene = yield* draw(Visual.pad(line, 5))
      expect(Array.map(headsOf(scene), (m) => [tips(m), m.paint])).toEqual([
        [[[39, 2], [45, 5], [39, 8]], { fill: "accent" }],
        [[[11, 8], [5, 5], [11, 2]], { fill: "accent" }]
      ])
    }))
})

describe("a line's label", () => {
  /** Where a label 10 by 4 is drawn. */
  const labelled = (
    at: readonly [number, number],
    options: Visual.ConnectOptions,
    ends?: Parameters<typeof joined>[2]
  ) =>
    Effect.map(boxes(joined(at, { route: "straight", label: box("tag", 10, 4), ...options }, ends)), ({ tag }) => tag)
  const level = [60, 0] as const
  const under = [0, 50] as const

  type Case = readonly [string, readonly [number, number], Visual.ConnectOptions, Parameters<typeof joined>[2], object]
  // The level line's middle is (40, 5), the upright one's (10, 30). A label 6 off is 6 from its near edge.
  const cases: ReadonlyArray<Case> = [
    ["is over a level line, 6 off", level, {}, [a.right, b.left], [35, -5, 10, 4]],
    ["is over it too when it runs left", level, {}, [b.left, a.right], [35, -5, 10, 4]],
    ["is right of an upright line", under, {}, [a.bottom, b.top], [16, 28, 10, 4]],
    ["is right of it too when it runs up", under, {}, [b.top, a.bottom], [16, 28, 10, 4]],
    ["is as far off as told", level, { labelSep: 10 }, [a.right, b.left], [35, -9, 10, 4]],
    ["on the left is over a line that runs right", level, { labelSide: "left" }, [a.right, b.left], [35, -5, 10, 4]],
    ["on the right is under it", level, { labelSide: "right" }, [a.right, b.left], [35, 11, 10, 4]],
    ["on the left is under a line that runs left", level, { labelSide: "left" }, [b.left, a.right], [35, 11, 10, 4]],
    ["on the right is left of a line that runs down", under, { labelSide: "right" }, [a.bottom, b.top], [
      -6,
      28,
      10,
      4
    ]],
    ["in the centre is on the line", level, { labelSide: "center" }, [a.right, b.left], [35, 3, 10, 4]],
    ["a quarter along is there", level, { labelPos: 0.25 }, [a.right, b.left], [25, -5, 10, 4]],
    ["before the start is at it", level, { labelPos: -1 }, [a.right, b.left], [15, -5, 10, 4]],
    ["past the end is at it", level, { labelPos: 2 }, [a.right, b.left], [55, -5, 10, 4]],
    // 80 long in all: 20 across, 40 down at x 40, and 20 across. An eighth is 10 along, a half 20 down.
    ["goes by the length of the whole way", [60, 40], { route: "orthogonal", labelPos: 0.125 }, [a.right, b.left], [
      25,
      -5,
      10,
      4
    ]],
    ["goes around the bends", [60, 40], { route: "orthogonal" }, [a.right, b.left], [46, 23, 10, 4]],
    // From (20, 5) to (50, 45), along (0.6, 0.8): over to the side (0.8, -0.6), by 6 and what the label reaches that
    // way, (0.8 · 10 + 0.6 · 4) / 2 = 5.2, from the middle (35, 25).
    ["stands off a slanted line by as much", [50, 40], {}, [a.right, b.left], [38.96, 16.28, 10, 4]],
    // A curve that turns the same way at both ends is at its middle halfway between them, running level there.
    ["is at the middle of a curve", level, { route: "curved" }, [a.right, b.left], [35, -5, 10, 4]]
  ]
  for (const [name, at, options, ends, expected] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(yield* labelled(at, options, ends)).toEqual(expected)
      }))
  }

  // However its short pieces add up, a curve's whole length is its end: b's left side, at (x, y + 5).
  for (const [x, y] of [[60, 0], [60, 40], [50, 45], [37, 23], [90, 71]] as const) {
    it.effect(`all the way along a curve is at its end, (${x}, ${y + 5})`, () =>
      Effect.gen(function*() {
        const at = yield* labelled([x, y], { route: "curved", labelSide: "center", labelPos: 1 })
        expect(at).toEqual([x - 5, y + 3, 10, 4])
      }))
  }

  it.effect("is halfway along a bend that turns alike at both ends", () =>
    Effect.gen(function*() {
      // From the foot (10, 10) down, and into the side (40, 40) from the left: the handles are a third of 30√2 long, so
      // the middle, an eighth of the ends and three of the handles, is 3.75√2 off the middle between them, (25, 25).
      const at = yield* labelled([40, 35], { route: "curved", labelSide: "center" }, [a.bottom, b.left])
      const off = 3.75 * Math.SQRT2
      expect(at).toEqual([tidy(25 - off - 5), tidy(25 + off - 2), 10, 4])
    }))

  it.effect("in the centre covers the line behind it", () =>
    Effect.gen(function*() {
      const drawn = yield* draw(joined(level, { route: "straight", label: box("tag", 10, 4), labelSide: "center" }))
      const over = Array.takeRight(drawn.marks, 2)
      expect(over[0]).toMatchObject({ role: "decoration", paint: { fill: "canvas" } })
      const [back, label] = Array.map(over, (m) => Scene.bounds([m]))
      expect(
        back && label && [
          back.x < label.x,
          back.y < label.y,
          back.x + back.width > label.x + label.width,
          back.y + back.height > label.y + label.height
        ]
      ).toEqual([true, true, true, true])
    }))

  it.effect("given as words is a label in the quieter text", () =>
    Effect.gen(function*() {
      const scene = yield* draw(joined(level, { route: "straight", label: "abc" }))
      expect(scene.marks.at(-1)).toMatchObject({
        role: "label",
        lines: ["abc"],
        font: { size: 16, weight: 500 },
        paint: { fill: "text2" }
      })
    }))
})

// The note's visual is 20 by 10 at (100, 100), so the middle of its top is at (110, 100); the note is 30 by 10.
const target = Visual.canvas([box("a", 20, 10).pipe(Visual.place({ x: 100, y: 100 }))])

/** What a callout draws: its lines, and the box of its note. */
const noted = (options?: Visual.CalloutOptions, at: Visual.AnchorExpr = a.top) =>
  Effect.map(
    draw(target.pipe(Visual.withOverlay([Visual.callout(at, box("tag", 30, 10), { id: "n", ...options })]))),
    (scene) => ({ scene, lines: Array.filter(scene.marks, isPath), note: boxesOf(scene)["tag"] ?? [] })
  )

describe("a callout's note", () => {
  it.effect("stands over its target, a leader dropping from its foot, unless told where", () =>
    Effect.gen(function*() {
      const { lines, note: [x = NaN, y = NaN, width = NaN, height = NaN] } = yield* noted()
      expect(x + width / 2).toBe(110)
      expect(y + height).toBeLessThan(100)
      expect(Array.map(lines, bends)).toEqual([[[110, y + height], [110, 100]]])
    }))

  it.effect("is centred on the point it is told", () =>
    Effect.gen(function*() {
      expect((yield* noted({ anchor: { x: 200, y: 50 } })).note).toEqual([185, 45, 30, 10])
    }))

  it.effect("is centred on the anchor it is told", () =>
    Effect.gen(function*() {
      expect((yield* noted({ anchor: Visual.Anchor.offset(a.right, 50, -20) })).note).toEqual([155, 80, 30, 10])
    }))

  it.effect("is drawn over its leader, and makes the drawing no larger", () =>
    Effect.gen(function*() {
      const { scene } = yield* noted({ anchor: { x: 500, y: 50 } })
      expect(Array.map(scene.marks, (m) => m.id)).toEqual(["a", "n", "tag"])
      expect([scene.width, scene.height]).toEqual([120, 110])
    }))
})

describe("a callout's leader", () => {
  // From the note's centre (140, 20) to (110, 100) are 30 left and 80 down: it leaves the foot, 5 down, 1.875 left.
  const steep = { x: 140, y: 20 }
  // From (200, 80) are 90 left and 20 down: it leaves the left side, 15 left, a third of 10 down.
  const flat = { x: 200, y: 80 }
  const ways: ReadonlyArray<readonly [string, Visual.CalloutOptions, ReadonlyArray<ReadonlyArray<number>>]> = [
    ["runs straight from the note's edge", { anchor: steep }, [[138.125, 25], [110, 100]]],
    ["turns once, down first where that is the longer way", { anchor: steep, leader: "elbow" }, [
      [138.125, 25],
      [138.125, 100],
      [110, 100]
    ]],
    ["turns once, across first where that is", { anchor: flat, leader: "elbow" }, [
      [185, 83.333333],
      [110, 83.333333],
      [110, 100]
    ]]
  ]
  for (const [name, options, expected] of ways) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(Array.map((yield* noted(options)).lines, bends)).toEqual([expected])
      }))
  }

  it.effect("curves out of the note's foot and into its target from the side", () =>
    Effect.gen(function*() {
      const [line] = (yield* noted({ anchor: steep, leader: "curved" })).lines
      const [from, out, into, to] = line === undefined ? [] : handles(line)
      expect([from, to]).toEqual([[138.125, 25], [110, 100]])
      // The first handle is straight under the start, and the last level with the end, both on the way.
      expect(out?.[0]).toBe(138.125)
      expect(out?.[1]).toBeGreaterThan(25)
      expect(into?.[1]).toBe(100)
      expect(into?.[0]).toBeGreaterThan(110)
    }))

  it.effect("told none is not drawn", () =>
    Effect.gen(function*() {
      const { lines, note } = yield* noted({ anchor: steep, leader: "none" })
      expect([lines, note]).toEqual([[], [125, 15, 30, 10]])
    }))

  it.effect("points at its target only when told", () =>
    Effect.gen(function*() {
      const headed = (yield* noted({ arrow: "target" })).lines
      expect(headed.length).toBe(2)
      // A head on a line 1 wide is 6 long and as wide; this one points down at (110, 100).
      expect(Array.take(headed[1] === undefined ? [] : bends(headed[1]), 3)).toEqual([[113, 94], [110, 100], [107, 94]])
      expect((yield* noted({ arrow: "none" })).lines.length).toBe(1)
    }))

  it.effect("is a note's line in the edge's paint, or as told", () =>
    Effect.gen(function*() {
      const [plain] = (yield* noted()).lines
      expect([plain?.role, plain?.paint]).toEqual(["note", { stroke: "edge", strokeWidth: 1 }])
      const [own] = (yield* noted({ stroke: "accent", strokeWidth: 3, role: "decoration" })).lines
      expect([own?.role, own?.paint]).toEqual(["decoration", { stroke: "accent", strokeWidth: 3 }])
    }))
})

describe("a line's paint", () => {
  it.effect("is an edge's in the look's width, or as told", () =>
    Effect.gen(function*() {
      const plain = markOf(yield* draw(joined([60, 0])), "e")
      expect([plain.role, plain.paint]).toEqual(["edge", { stroke: "edge", strokeWidth: 1 }])
      const told = { stroke: "accent", strokeWidth: 3, dash: [4, 2], opacity: 0.5 }
      const own = markOf(yield* draw(joined([60, 0], { ...told, role: "decoration" })), "e")
      expect([own.role, own.paint]).toEqual(["decoration", told])
    }))

  it.effect("told to leave a gap where it crosses lies on a wider line in the page's colour", () =>
    Effect.gen(function*() {
      const scene = yield* draw(joined([60, 0], { crossing: "gap", strokeWidth: 2 }))
      const [gap, line] = Array.takeRight(scene.marks, 2)
      expect(gap).toMatchObject({ role: "decoration", paint: { stroke: "canvas" } })
      expect(line?.id).toBe("e")
      expect(gap && handles(gap)).toEqual(line && handles(line))
      expect(gap?.paint?.strokeWidth).toBeGreaterThan(2)
    }))

  it.effect("told no gap has none", () =>
    Effect.gen(function*() {
      expect((yield* draw(joined([60, 0], { crossing: "none" }))).marks.length).toBe(3)
    }))
})
