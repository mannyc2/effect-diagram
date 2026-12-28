/**
 * What `kit/Graph` draws a line as: its stroke and dashes, the ends it has, where they point and how far the line stops
 * before them. The lines here run where the test's engine puts them (`graphs.ts`), its 0, 0 drawn at 20, 60. In the
 * tests' look a line is 3 wide, and an end's size of 6 is drawn 6 · 0.8 · 3 = 14.4 long.
 */
import * as Draw from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { type Asks, drawn, edge, linesOf, node, pointsOf, rounded, roundOf, X, Y } from "./graphs.ts"

const KEY = "edges/a-b"
const LONG = 14.4
/** How far a line stops before the tip of a filled end: 0.8 of the end. */
const BACK = 11.52

type Run = readonly [x0: number, y0: number, x1: number, y1: number]
const across: Run = [100, 50, 300, 50]

/** The marks of one line that runs straight from one point to another: the line, then its ends. */
const draw = (own: Partial<Kit.EdgeSpec>, run: Run = across, asks: Asks = {}, parts: Partial<Kit.Spec> = {}) =>
  drawn({ nodes: [node("a"), node("b")], edges: [edge("a", "b", own)], ...parts }, {
    nodes: { a: [60, 150], b: [340, 150] },
    lines: { "a-b": Draw.poly(run) }
  }, asks)
const marksOf = (...args: Parameters<typeof draw>) => Effect.map(draw(...args), (scene) => linesOf(scene, KEY))
const styled = (set: Look.Style): Asks => ({ rules: [Look.rule({ ids: ["a-b"], role: "edge" }, set)] })
/** Where a line starts and where it ends, through its margin and title. */
const endsOf = (line: Scene.Path | undefined) => {
  const points = pointsOf(line)
  return [...points.slice(0, 2), ...points.slice(-2)]
}
const said = (scene: Scene.Scene) => Array.map(scene.fit.problems, (p) => [p.code, p.at, p.message])

describe("a line's stroke", () => {
  const plain = { fill: "none", stroke: "edge", strokeWidth: 3 }
  const cases: ReadonlyArray<readonly [string, Partial<Kit.EdgeSpec>, Look.Style, paint: Scene.Paint]> = [
    ["is the look's for a line", {}, {}, plain],
    ["is half as wide again as the look's for emphasis when it is thick", { line: "thick" }, {}, {
      ...plain,
      strokeWidth: 6
    }],
    ["is a look rule's colour, width and dash", {}, { stroke: "danger", strokeWidth: "grid", dash: [5, 2] }, {
      fill: "none",
      stroke: "danger",
      strokeWidth: 1,
      dash: [5, 2]
    }],
    ["is the rule's width when it is thick, too", { line: "thick" }, { strokeWidth: 2.5 }, {
      ...plain,
      strokeWidth: 2.5
    }],
    ["is dashed as the rule says when it is dotted", { line: "dotted" }, { dash: [5, 2] }, { ...plain, dash: [5, 2] }]
  ]
  for (const [name, own, set, paint] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const [line, ...ends] = yield* marksOf(own, across, styled(set))
        expect([line?.paint, ends]).toEqual([paint, []])
      }))
  }

  it.effect("is dashed when it is dotted, in dashes as long as it is wide", () =>
    Effect.gen(function*() {
      const dashOf = (strokeWidth: number) =>
        Effect.map(marksOf({ line: "dotted" }, across, styled({ strokeWidth })), ([line]) => line?.paint?.dash ?? [])
      const thin = yield* dashOf(2)
      expect(thin).toHaveLength(2)
      expect(yield* dashOf(6)).toEqual(Array.map(thin, (long) => 3 * long))
    }))

  it.effect("is not drawn when it is invisible, or a rule hides it", () =>
    Effect.gen(function*() {
      const invisible = yield* draw({ line: "invisible", head: "arrow", label: "ab" })
      const hidden = yield* draw({ head: "arrow", label: "ab", fromLabel: "1" }, across, styled({ hidden: true }))
      expect(Array.map([invisible, hidden], (s) => Array.filter(s.marks, (m) => m.part === KEY))).toEqual([[], []])
      // A line that is laid out and not drawn has no place for words.
      expect([said(invisible), said(hidden)]).toEqual([
        [["omitted", "/edges/a-b", "the invisible line a-b draws no label"]],
        []
      ])
    }))

  it.effect("is not drawn where the engine gives it no route, said", () =>
    Effect.gen(function*() {
      const scene = yield* drawn({
        nodes: [node("a"), node("b")],
        edges: [edge("a", "b", { head: "arrow", label: "ab" })]
      })
      expect(Array.filter(scene.marks, (m) => m.part === KEY)).toEqual([])
      expect(said(scene)).toEqual([["omitted", "/edges/a-b", "the engine gave the line a-b no route; it is not drawn"]])
    }))

  it.effect("is of the part it is told, when it is none itself", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ part: "nodes/a", head: "arrow", label: "ab" })
      expect(Array.filter(scene.marks, (m) => m.part === KEY)).toEqual([])
      // The line, its end, and its label on its back, still named by the line.
      const own = Array.filter(scene.marks, (m) => m.part === "nodes/a")
      expect(Array.map(own, (m) => String.split(m.id, "#")[0])).toEqual([
        KEY,
        KEY,
        "nodes/a",
        "nodes/a",
        KEY,
        KEY
      ])
    }))
})

describe("a line's ends", () => {
  /** The corner of an arrow its tip is at: where the first side of its outline ends. */
  const tipOf = (end: Scene.Path | undefined) => pointsOf(end).slice(6, 8)
  const half = LONG / 2
  /** A line along a curve, and its ends: an arrow at both, unless said. */
  const curve = (points: ReadonlyArray<number>, own: Partial<Kit.EdgeSpec> = { head: "arrow", tail: "arrow" }) =>
    Effect.map(
      drawn({ nodes: [node("a"), node("b")], edges: [edge("a", "b", own)] }, {
        nodes: { a: [60, 250], b: [340, 250] },
        lines: { "a-b": points }
      }),
      (scene) => linesOf(scene, KEY)
    )
  const ways: ReadonlyArray<readonly [string, Run, tip: readonly [number, number], box: ReadonlyArray<number>, Run]> = [
    ["right", across, [300, 50], [300 - LONG, 50 - half], [100, 50, 300 - BACK, 50]],
    ["left", [300, 50, 100, 50], [100, 50], [100, 50 - half], [300, 50, 100 + BACK, 50]],
    ["down", [100, 50, 100, 200], [100, 200], [100 - half, 200 - LONG], [100, 50, 100, 200 - BACK]],
    ["up", [100, 200, 100, 50], [100, 50], [100 - half, 50], [100, 200, 100, 50 + BACK]]
  ]
  for (const [way, run, [x, y], [left = 0, top = 0], stops] of ways) {
    it.effect(`has its head's tip where it ends, ${way}, and stops 0.8 of the head before it`, () =>
      Effect.gen(function*() {
        const [line, head] = yield* marksOf({ head: "arrow" }, run)
        expect(tipOf(head)).toEqual([X + x, Y + y])
        expect(roundOf(head)).toEqual([X + left, Y + top, LONG, LONG])
        expect(endsOf(line)).toEqual(rounded([X + stops[0], Y + stops[1], X + stops[2], Y + stops[3]]))
      }))
  }

  it.effect("has its tail's tip where it starts, pointing out, drawn after its head", () =>
    Effect.gen(function*() {
      const [line, head, tail, ...more] = yield* marksOf({ head: "circle", tail: "arrow" })
      expect([tipOf(tail), roundOf(tail)]).toEqual([[X + 100, Y + 50], [X + 100, Y + 50 - half, LONG, LONG]])
      // The look's circle is 5 of a stroke's 2.4: 12 across, and the line stops 9.6 before its far side.
      expect(roundOf(head)).toEqual([X + 288, Y + 44, 12, 12])
      expect([endsOf(line), more]).toEqual([[X + 100 + BACK, Y + 50, X + 300 - 9.6, Y + 50], []])
    }))

  it.effect("point the way a curve leaves and arrives, and stop it on that way, its handles with it", () =>
    Effect.gen(function*() {
      // It leaves to the right and arrives downwards.
      const [line, head, tail] = yield* curve([100, 50, 160, 50, 300, 110, 300, 170])
      expect([roundOf(head), tipOf(head)]).toEqual([[X + 300 - half, Y + 170 - LONG, LONG, LONG], [X + 300, Y + 170]])
      expect([roundOf(tail), tipOf(tail)]).toEqual([[X + 100, Y + 50 - half, LONG, LONG], [X + 100, Y + 50]])
      const stopped = [100 + BACK, 50, 160 + BACK, 50, 300, 110 - BACK, 300, 170 - BACK]
      expect(pointsOf(line)).toEqual(rounded(Array.map(stopped, (at, i) => at + (i % 2 === 0 ? X : Y))))
    }))

  it.effect("point along its next handle where one lies on the end, or on to the other end", () =>
    Effect.gen(function*() {
      // From its start to its second handle it goes right, and from its first handle to its end down.
      const [, tail] = yield* curve([100, 50, 100, 50, 300, 50, 300, 170], { tail: "arrow" })
      const [, head] = yield* curve([100, 50, 300, 50, 300, 170, 300, 170], { head: "arrow" })
      expect([roundOf(tail), roundOf(head)]).toEqual([
        [X + 100, Y + 50 - half, LONG, LONG],
        [X + 300 - half, Y + 170 - LONG, LONG, LONG]
      ])
      // Both on their ends, 80 across and 60 down: 100 long, so it stops 0.8 and 0.6 of an end's way back.
      const [line] = yield* curve([100, 50, 100, 50, 180, 110, 180, 110])
      expect(endsOf(line)).toEqual(
        rounded([X + 100 + 0.8 * BACK, Y + 50 + 0.6 * BACK, X + 180 - 0.8 * BACK, Y + 110 - 0.6 * BACK])
      )
    }))

  it.effect("is filled in the line's colour", () =>
    Effect.gen(function*() {
      const [, plain] = yield* marksOf({ head: "arrow" })
      const [, red] = yield* marksOf({ head: "arrow" }, across, styled({ stroke: "danger" }))
      expect([plain?.paint, red?.paint]).toEqual([{ fill: "edge" }, { fill: "danger" }])
      expect(plain?.outline.contours[0]?.closed).toBe(true)
    }))

  it.effect("is drawn in lines when it is hollow, the canvas in it, and the line runs up to its tip", () =>
    Effect.gen(function*() {
      const [line, head] = yield* marksOf({ head: "hollow" }, across, {}, { markers: { hollow: Kit.TRIANGLE } })
      expect(head?.paint).toEqual({ fill: "canvas", stroke: "edge", strokeWidth: 3 })
      expect([endsOf(line), roundOf(head)]).toEqual([[X + 100, Y + 50, X + 300, Y + 50], [X + 276, Y + 38, 24, 24]])
    }))

  it.effect("is each of its strokes, with nothing in them, when it is a cross", () =>
    Effect.gen(function*() {
      const [line, one, other, ...more] = yield* marksOf({ head: "cross" })
      const stroke = { fill: "none", stroke: "edge", strokeWidth: 3 }
      expect([one?.paint, other?.paint, more]).toEqual([stroke, stroke, []])
      expect(endsOf(line)).toEqual([X + 100, Y + 50, X + 300, Y + 50])
    }))

  it.effect("grows with a line over 1.25 wide, and not under", () =>
    Effect.gen(function*() {
      // 6 long at the least, and 6 · 0.8 · 5.
      const longOf = (strokeWidth: number) =>
        Effect.map(marksOf({ head: "arrow" }, across, styled({ strokeWidth })), ([, head]) => roundOf(head)[2])
      expect([yield* longOf(1), yield* longOf(5)]).toEqual([6, 24])
    }))

  it.effect("is a look rule's over its own, each end its own", () =>
    Effect.gen(function*() {
      const [, head, tail] = yield* marksOf(
        { head: "none", tail: "arrow" },
        across,
        styled({ head: "arrow", tail: "circle" })
      )
      expect([roundOf(head), roundOf(tail)]).toEqual([
        [X + 300 - LONG, Y + 50 - half, LONG, LONG],
        [X + 100, Y + 44, 12, 12]
      ])
      expect(yield* marksOf({ head: "arrow" }, across, styled({ head: "none" }))).toHaveLength(1)
    }))

  it.effect("is an arrow where the look has none of its name, said, and none for `none`", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ head: "toString", tail: "none" })
      const [, head, ...more] = linesOf(scene, KEY)
      expect([roundOf(head), more]).toEqual([[X + 300 - LONG, Y + 50 - half, LONG, LONG], []])
      expect(said(scene)).toEqual([
        ["unknown-marker", "/edges/a-b", "the line end toString is not in the look; drawn as an arrow"]
      ])
    }))

  it.effect("is the look's where the type has one of its name too", () =>
    Effect.gen(function*() {
      const [, head] = yield* marksOf({ head: "circle" }, across, {}, { markers: { circle: { ...Kit.TRIANGLE } } })
      expect(roundOf(head)).toEqual([X + 288, Y + 44, 12, 12])
    }))
})
