/**
 * What `kit/Graph` draws a group as: its box under what it holds, tinted by how deep it is, and its caption at the top,
 * clear of the lines that pass there. The engine's 0, 0 is drawn at 20, 60 (`graphs.ts`); a caption's character is 7 wide
 * and its line 20 high.
 */
import * as Draw from "@effect-diagram/core/kit/Draw"
import type * as Kit from "@effect-diagram/core/kit/Graph"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import { isRect } from "./fixtures.ts"
import { type Asks, drawn, edge, group, linesOf, node, type Places, roundOf, X, Y } from "./graphs.ts"
import { boxOf, drawnBy, topOf, wordsOf } from "./sheets.ts"

const KEY = "groups/g"
type Box = readonly [x: number, y: number, width: number, height: number]

/** One group in this box. */
const draw = (own: Partial<Kit.GroupSpec> = {}, box: Box = [100, 100, 200, 120], asks: Asks = {}) =>
  drawn({ groups: [group("g", own)], nodes: [node("a", { group: KEY })] }, {
    nodes: { a: [200, 170] },
    groups: { g: box }
  }, asks)
const styled = (set: Look.Style): Asks => ({ rules: [Look.rule({ ids: ["g"] }, set)] })

describe("a group's box", () => {
  it.effect("is where the engine puts it, its corners round, tinted and with no border", () =>
    Effect.gen(function*() {
      const { height, paint, radius, width, x, y } = boxOf(yield* draw(), KEY, "group")
      expect([x, y, width, height]).toEqual([X + 100, Y + 100, 200, 120])
      expect([radius, paint]).toEqual([12, { fill: "subtle" }])
    }))

  it.effect("is under the groups in it, whichever is written first, in two tints by turns", () =>
    Effect.gen(function*() {
      const within = (id: string, parent: string) => group(id, { parent: `groups/${parent}` })
      const scene = yield* drawn({ groups: [within("c", "b"), within("b", "a"), group("a"), within("d", "c")] }, {
        groups: { a: [0, 0, 400, 300], b: [10, 10, 300, 200], c: [20, 20, 200, 100], d: [30, 30, 100, 50] }
      })
      const boxes = Array.filter(Array.filter(scene.marks, (m) => m.role === "group"), isRect)
      expect(Array.map(boxes, (b) => [b.part, b.paint?.fill])).toEqual([
        ["groups/a", "subtle"],
        ["groups/b", "muted"],
        ["groups/c", "subtle"],
        ["groups/d", "muted"]
      ])
    }))

  it.effect("is painted as a look rule says, with a border only in a colour the rule gives", () =>
    Effect.gen(function*() {
      const paintOf = (set: Look.Style) =>
        Effect.map(draw({}, undefined, styled(set)), (scene) => boxOf(scene, KEY, "group").paint)
      expect([
        yield* paintOf({ fill: "accent" }),
        yield* paintOf({ stroke: "danger" }),
        yield* paintOf({ stroke: "danger", strokeWidth: "emphasis" }),
        yield* paintOf({ strokeWidth: "emphasis" })
      ]).toEqual([
        { fill: "accent" },
        { fill: "subtle", stroke: "danger", strokeWidth: 2 },
        { fill: "subtle", stroke: "danger", strokeWidth: 4 },
        { fill: "subtle" }
      ])
    }))

  it.effect("says its id for a reader where it has no caption to say", () =>
    Effect.gen(function*() {
      const bare = yield* draw()
      const named = yield* draw({ label: "abc" })
      expect([boxOf(bare, KEY, "group").label, boxOf(named, KEY, "group").label]).toEqual(["g", undefined])
      expect(drawnBy(bare, KEY, "label")).toEqual([])
    }))

  it.effect("is not drawn when a rule hides it, nor its caption; what it holds is", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ label: "abc" }, undefined, styled({ hidden: true }))
      expect(Array.filter(scene.marks, (m) => m.part === KEY)).toEqual([])
      expect(drawnBy(scene, "nodes/a", "node")).toHaveLength(1)
      expect(scene.fit.problems).toEqual([])
    }))

  it.effect("is not drawn where the engine gives it no width, said", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ label: "abc" }, [100, 100, 0, 120])
      expect(Array.filter(scene.marks, (m) => m.part === KEY)).toEqual([])
      expect(Array.map(scene.fit.problems, (p) => [p.code, p.at, p.message])).toEqual([
        ["omitted", "/groups/g", "the group g holds nothing; it is not drawn"]
      ])
    }))
})

describe("a group's caption", () => {
  it.effect("is 8 in and 4 down in its box, on the box's tint, 2 past it at each side", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ label: "abc" })
      const words = wordsOf(scene, KEY)
      expect([words.anchor, words.x, topOf(words), words.paint]).toEqual([
        "start",
        X + 108,
        Y + 104,
        { fill: "text2" }
      ])
      const { height, paint, width, x, y } = boxOf(scene, KEY, "label")
      expect([x, y, width, height, paint]).toEqual([X + 106, Y + 104, 21 + 4, 20, { fill: "subtle" }])
    }))

  it.effect("is in a look rule's colour, on the box's own fill", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ label: "abc" }, undefined, styled({ color: "danger", fill: "accent" }))
      expect([wordsOf(scene, KEY).paint, boxOf(scene, KEY, "label").paint]).toEqual([
        { fill: "danger" },
        { fill: "accent" }
      ])
    }))

  it.effect("has its icon before it, a line of it high, in strokes of its colour", () =>
    Effect.gen(function*() {
      const scene = yield* drawn({
        shapes: { mark: { path: "M0.1 0.2L0.9 0.2L0.9 1L0.1 1Z M0.5 0L0.5 0.4" } },
        groups: [group("g", { label: "abc", icon: "mark" })]
      }, { groups: { g: [100, 100, 200, 120] } })
      const [outline, detail, ...more] = linesOf(scene, KEY, "decoration")
      // In a square of 20 from 108, 104.
      expect([roundOf(outline), roundOf(detail), more]).toEqual([
        [X + 110, Y + 108, 16, 16],
        [X + 118, Y + 104, 0, 8],
        []
      ])
      expect([outline?.paint, detail?.paint]).toEqual([{ fill: "none", stroke: "text2" }, {
        fill: "none",
        stroke: "text2"
      }])
      expect(wordsOf(scene, KEY).x).toBe(X + 108 + 20 + 4)
    }))

  it.effect("keeps its icon to a caption: a group with none has no icon", () =>
    Effect.gen(function*() {
      expect(drawnBy(yield* draw({ icon: "cloud" }), KEY, "decoration")).toEqual([])
    }))

  it.effect("is what a line's words keep clear of", () =>
    Effect.gen(function*() {
      const at = (x: number) =>
        Effect.map(
          drawn({
            groups: [group("g", { label: "abc" })],
            nodes: [node("a"), node("b")],
            edges: [edge("a", "b", { label: "x" })]
          }, {
            nodes: { a: [120, 280], b: [280, 280] },
            groups: { g: [100, 100, 200, 120] },
            lines: { "a-b": Draw.poly([110, 200, 290, 200]) },
            labels: { "a-b": [x, 114] }
          }),
          (scene) => {
            const { width, x: left } = boxOf(scene, "edges/a-b", "label")
            return left + width / 2 - X
          }
        )
      // The words' box is 15 wide, the caption from 108 to 129: they meet up to 136.5.
      expect([yield* at(137), yield* at(136)]).toEqual([137, 200])
    }))
})

describe("a caption where lines pass", () => {
  // A caption of 21, from 108 when nothing passes; what passes in the first 28 down of the box is in its way.
  const captionAt = (lines: ReadonlyArray<ReadonlyArray<number>>, box: Box = [100, 100, 200, 120], own = {}) => {
    const places: Places = {
      nodes: { a: [120, 280], b: [280, 280] },
      groups: { g: box },
      lines: Record.fromEntries(Array.map(lines, (points, i) => [`e${i}`, Draw.poly(points)] as const))
    }
    return Effect.map(
      drawn({
        groups: [group("g", { label: "abc", ...own })],
        nodes: [node("a"), node("b")],
        edges: Array.map(lines, (_, i) => edge("a", "b", { id: `e${i}` }))
      }, places),
      (scene) => wordsOf(scene, KEY).x - X
    )
  }
  /** A line straight down through the top of the box. */
  const down = (x: number) => [x, 60, x, 140]

  const cases: ReadonlyArray<readonly [string, ReadonlyArray<ReadonlyArray<number>>, expected: number]> = [
    ["starts 6 after a line that leaves it no room before", [down(120)], 126],
    ["stays before a line 6 past its end", [down(135)], 108],
    ["goes after a line any nearer", [down(134)], 140],
    ["goes between two lines where it fits, with 6 at each side", [down(120), down(153)], 126],
    ["goes after both where it does not", [down(120), down(152)], 158],
    ["goes by where lines are, not by which is written first", [down(152), down(120)], 158],
    ["goes after a line that runs along it", [[90, 115, 130, 115]], 136],
    ["stays where a line passes under it", [[120, 128, 120, 200]], 108],
    ["stays where a line ends above the box", [[120, 40, 120, 100]], 108],
    ["stays where a line passes beside the box", [down(99), down(100), down(301)], 108]
  ]
  for (const [name, lines, expected] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(yield* captionAt(lines)).toBe(expected)
      }))
  }

  it.effect("stays at the start of a box with no room after the line, 4 from its other side", () =>
    Effect.gen(function*() {
      // 60 wide, to 160: after 156 - 6 - 21 = 129 it does not fit.
      const small: Box = [100, 100, 60, 120]
      expect([yield* captionAt([down(123)], small), yield* captionAt([down(124)], small)]).toEqual([129, 108])
    }))

  it.effect("makes room for its icon too", () =>
    Effect.gen(function*() {
      // 24 more: a line 135 across is in the way now, and the words are 24 after the start.
      expect(yield* captionAt([down(135)], undefined, { icon: "cloud" })).toBe(141 + 24)
    }))
})
