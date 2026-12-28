/**
 * Where `kit/Graph` runs a line its engine has routed: curved, straight or square, to the outline of a shape that is no
 * box, to a figure over its words, and beside others between the same two parts. Every place here is the engine's, whose
 * 0, 0 is drawn at 20, 60 (`graphs.ts`).
 */
import * as Draw from "@effect-diagram/core/kit/Draw"
import type * as Kit from "@effect-diagram/core/kit/Graph"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import { type Asks, drawn, edge, middleOf, node, type Places, rounded, routeOf } from "./graphs.ts"
import { boxOf, look } from "./sheets.ts"

/** The straight runs from point to point. */
const straight = (...points: ReadonlyArray<number>) => rounded(Draw.poly(points))

describe("a line's route", () => {
  // 200 across and 120 down.
  const from = [100, 50] as const
  const to = [300, 170] as const
  type At = readonly [x: number, y: number]
  const route = (out: At, into: At) => [...from, ...out, ...into, ...to]
  const draw = (
    points: ReadonlyArray<number>,
    settings: Layout.Settings = {},
    asks: Asks = {},
    line = edge("a", "b")
  ) =>
    Effect.map(
      drawn(
        { nodes: [node("a"), node("b")], edges: [line] },
        { nodes: { a: [60, 250], b: [340, 250] }, lines: { [line.id]: points } },
        { ...asks, settings }
      ),
      (scene) => routeOf(scene, line.id)
    )
  const bend = route([180, 60], [290, 100])

  it.effect("is the engine's own when it is curved", () =>
    Effect.gen(function*() {
      expect(yield* draw(bend, { routes: "curved" })).toEqual(bend)
    }))

  it.effect("is straight from joint to joint when it is straight", () =>
    Effect.gen(function*() {
      expect(yield* draw(bend, { routes: "straight" })).toEqual(straight(...from, ...to))
      expect(yield* draw([...bend, 310, 200, 320, 210, 350, 215], { routes: "straight" }))
        .toEqual(straight(...from, ...to, 350, 215))
    }))

  it.effect("is the look's when nothing is asked, and what is asked over the look's", () =>
    Effect.gen(function*() {
      const asks: Asks = { look: Look.merge(look, { metrics: { curve: "straight" } }) }
      expect(yield* draw(bend, {}, asks)).toEqual(straight(...from, ...to))
      expect(yield* draw(bend, { routes: "curved" }, asks)).toEqual(bend)
    }))

  // Where a line turns, by the way its handles leave and enter.
  const squares: ReadonlyArray<readonly [string, route: ReadonlyArray<number>, turns: ReadonlyArray<number>]> = [
    ["leaves and enters across, it turns twice, half way across", route([180, 50], [220, 170]), [200, 50, 200, 170]],
    ["leaves and enters down, it turns twice, half way down", route([100, 90], [300, 130]), [100, 110, 300, 110]],
    ["leaves across and enters down, it turns once, over its end", route([200, 50], [300, 100]), [300, 50]],
    ["leaves down and enters across, it turns once, under its start", route([100, 150], [200, 170]), [100, 170]]
  ]
  for (const [name, given, turns] of squares) {
    it.effect(`is square where it ${name}, whichever way the flow is`, () =>
      Effect.gen(function*() {
        const down = yield* draw(given, { routes: "orthogonal", direction: "TB" })
        const right = yield* draw(given, { routes: "orthogonal", direction: "LR" })
        const expected = straight(...from, ...turns, ...to)
        expect([down, right]).toEqual([expected, expected])
      }))
  }

  it.effect("is square along the flow where its handles say no way, and down it for a line from a part to itself", () =>
    Effect.gen(function*() {
      const byY = straight(...from, 100, 110, 300, 110, ...to)
      const byX = straight(...from, 200, 50, 200, 170, ...to)
      // Handles on their ends, and as far across as down.
      for (const given of [route(from, to), route([130, 80], [270, 140])]) {
        const flow = (direction: Layout.Direction, line?: Kit.EdgeSpec) =>
          draw(given, { routes: "orthogonal", direction }, {}, line)
        expect([yield* flow("TB"), yield* flow("BT"), yield* flow("LR"), yield* flow("RL")])
          .toEqual([byY, byY, byX, byX])
        expect(yield* flow("LR", edge("a", "a"))).toEqual(byY)
      }
    }))

  it.effect("is square at each of its joints", () =>
    Effect.gen(function*() {
      // Down into a joint at 200, 110, then across out of it.
      const joined = [100, 50, 100, 80, 200, 80, 200, 110, 240, 110, 260, 170, 300, 170]
      expect(yield* draw(joined, { routes: "orthogonal" })).toEqual(
        straight(100, 50, 100, 80, 200, 80, 200, 110, 250, 110, 250, 170, 300, 170)
      )
    }))

  it.effect("is one straight run where it is level or upright to a px, and turns past that", () =>
    Effect.gen(function*() {
      const square = { routes: "orthogonal" } as const
      expect(yield* draw([100, 50, 150, 50, 250, 51, 300, 51], square)).toEqual(straight(100, 50, 300, 51))
      expect(yield* draw([100, 50, 100, 90, 101, 130, 101, 170], square)).toEqual(straight(100, 50, 101, 170))
      expect(yield* draw([100, 50, 150, 50, 250, 52, 300, 52], square)).toEqual(
        straight(100, 50, 200, 50, 200, 52, 300, 52)
      )
    }))
})

describe("where a line ends on a shape", () => {
  const shapes = { kite: { path: "M0.5 0L1 0.5L0.5 1L0 0.5Z" } }
  /** Where a line drawn from one point to another ends, its shapes `a` about 100, 100 and `b` about 300, 80. */
  const endsOf = (
    run: ReadonlyArray<number>,
    { a = {}, b = {} }: { readonly a?: Partial<Kit.NodeSpec>; readonly b?: Partial<Kit.NodeSpec> }
  ) =>
    Effect.map(
      drawn({
        shapes,
        nodes: [node("a", { label: "abc", ...a }), node("b", { label: "abc", ...b })],
        edges: [edge("a", "b")]
      }, { nodes: { a: [100, 100], b: [300, 80] }, lines: { "a-b": Draw.poly(run) } }),
      (scene) => {
        const points = routeOf(scene, "a-b")
        return [...points.slice(0, 2), ...points.slice(-2)]
      }
    )

  it.effect("is where the engine ended it when that is a box, or bare words, or a dot or a figure over its words", () =>
    Effect.gen(function*() {
      const run = [130, 110, 275.5, 70]
      const own: ReadonlyArray<Partial<Kit.NodeSpec>> = [
        { shape: "box" },
        { shape: "round" },
        { shape: "stadium" },
        { shape: "text" },
        { shape: "sm-circ" },
        { shape: "kite", figure: [30, 20] }
      ]
      for (const b of own) expect(yield* endsOf(run, { a: b, b }), b.shape).toEqual(run)
    }))

  it.effect("is on the outline of any other, on the way to its middle, at either end", () =>
    Effect.gen(function*() {
      // A rhombus of 98 by 80: 49 across and 20 down from its middle is 1 + 1/2 of the way out, so it ends 2/3 along.
      const far = [100 + 49, 100 - 20, 300 - 49, 80 - 20]
      const into = [300 - 98 / 3, 80 - 40 / 3]
      expect(yield* endsOf(far, { a: { shape: "kite" }, b: { shape: "kite" } }))
        .toEqual(rounded([100 + 98 / 3, 100 - 40 / 3, ...into]))
      expect(yield* endsOf(far, { b: { shape: "kite" } })).toEqual(rounded([149, 80, ...into]))
    }))

  it.effect("is on the circle, not on its box, for one ring or two", () =>
    Effect.gen(function*() {
      // `ab` in a circle is 58 across: at its box's corner a line is 29 and 29 out, and √2 of the radius.
      for (const [shape, radius] of [["circle", 29], ["dbl-circ", 33]] as const) {
        const [, , x = 0, y = 0] = yield* endsOf([0, 0, 300 - radius, 80 + radius], { b: { label: "ab", shape } })
        // The kit's circle is a chain of curves, within a hundredth of a true one.
        expect(Math.abs(Math.hypot(x - 300, y - 80) / radius - 1)).toBeLessThan(0.01)
        expect(x - 300).toBeCloseTo(80 - y, 6)
      }
    }))

  it.effect("is on a figure's outline when it has no words", () =>
    Effect.gen(function*() {
      // A rhombus of 60 by 40: 30 across and 10 up is 1 + 1/2 out.
      const b = { label: "", shape: "kite", figure: [60, 40] as const }
      expect(yield* endsOf([150, 100, 270, 70], { b })).toEqual(rounded([150, 100, 280, 80 - 20 / 3]))
    }))

  it.effect("is where the engine ended it when that is in the outline", () =>
    Effect.gen(function*() {
      expect(yield* endsOf([130, 110, 290, 75], { b: { shape: "kite" } })).toEqual([130, 110, 290, 75])
    }))

  it.effect("moves the handle with it, so the line keeps its way in", () =>
    Effect.gen(function*() {
      const scene = yield* drawn({
        shapes,
        nodes: [node("a"), node("b", { label: "abc", shape: "kite" })],
        edges: [edge("a", "b")]
      }, {
        nodes: { a: [100, 100], b: [300, 80] },
        lines: { "a-b": [120, 100, 160, 100, 200, 50, 251, 60] }
      })
      // A third of the way to its middle: 49 / 3 across and 20 / 3 down.
      expect(routeOf(scene, "a-b")).toEqual(
        rounded([120, 100, 160, 100, 200 + 49 / 3, 50 + 20 / 3, 251 + 49 / 3, 60 + 20 / 3])
      )
    }))
})

describe("a square line at a figure over its words", () => {
  // `abcdef` under a figure of 30 by 50 is 42 by 74: at 100, 80 it is from 79 to 121 across and from 43 down.
  const actor = node("a", { label: "abcdef", figure: [30, 50] })
  const draw = (line: Kit.EdgeSpec, points: ReadonlyArray<number>, routes: Layout.Settings["routes"], a = actor) =>
    Effect.map(
      drawn({ nodes: [a, node("b")], edges: [line] }, {
        nodes: { a: [100, 80], b: [300, 80] },
        lines: { [line.id]: points }
      }, { settings: { routes, direction: "LR" } }),
      (scene) => routeOf(scene, line.id)
    )
  const out = [121, 80, 280, 80]

  it.effect("meets the figure at its middle from the side, not the box its words widen", () =>
    Effect.gen(function*() {
      // The figure's side is 15 from the middle, and its middle 43 + 25 down.
      expect(yield* draw(edge("a", "b"), Draw.poly(out), "orthogonal")).toEqual(
        straight(115, 68, 197.5, 68, 197.5, 80, 280, 80)
      )
      expect(yield* draw(edge("b", "a"), Draw.poly([280, 80, 121, 80]), "orthogonal")).toEqual(
        straight(280, 80, 197.5, 80, 197.5, 68, 115, 68)
      )
      const left = yield* draw(edge("a", "b"), Draw.poly([79, 80, 10, 80]), "orthogonal")
      expect(Array.take(left, 2)).toEqual([85, 68])
    }))

  it.effect("meets the box from above or below, or in a curve, or with no words under the figure", () =>
    Effect.gen(function*() {
      const under = [100, 117, 100, 200]
      expect(yield* draw(edge("a", "b"), Draw.poly(under), "orthogonal")).toEqual(straight(...under))
      expect(yield* draw(edge("a", "b"), Draw.poly(out), "curved")).toEqual(straight(...out))
      expect(yield* draw(edge("a", "b"), Draw.poly(out), "orthogonal", { ...actor, label: "", shape: "round" }))
        .toEqual(straight(...out))
    }))
})

describe("lines between the same two parts", () => {
  const run = [100, 50, 300, 50] as const
  type Runs = ReadonlyArray<readonly [Kit.EdgeSpec, ReadonlyArray<number>]>
  const draw = (runs: Runs, labels: Places["labels"] = {}) =>
    drawn({ nodes: [node("a"), node("b"), node("c")], edges: Array.map(runs, ([line]) => line) }, {
      nodes: { a: [60, 250], b: [340, 250], c: [200, 250] },
      lines: Record.fromEntries(Array.map(runs, ([line, points]) => [line.id, Draw.poly(points)] as const)),
      labels
    })
  /** How far each line's two handles are moved off its own straight run. */
  const bowed = (runs: Runs) =>
    Effect.map(draw(runs), (scene) =>
      Array.map(runs, ([line, points]) => {
        const plain = straight(...points)
        return rounded(Array.map(routeOf(scene, line.id).slice(2, 6), (v, i) => v - (plain[i + 2] ?? NaN)))
      }))
  const line = (id: string, from = "a", to = "b") => edge(from, to, { id })

  it.effect("bow aside from the second on, to one side and to the other, and further from the fourth", () =>
    Effect.gen(function*() {
      // One em of 14 to the right of the way it runs, one to its left, then two.
      expect(yield* bowed([[line("1"), run], [line("2"), run], [line("3"), run], [line("4"), run], [line("5"), run]]))
        .toEqual([[0, 0, 0, 0], [0, 14, 0, 14], [0, -14, 0, -14], [0, 28, 0, 28], [0, -28, 0, -28]])
    }))

  it.effect("bow each by its own way, so one that runs back is on the other side", () =>
    Effect.gen(function*() {
      expect(yield* bowed([[line("1"), run], [line("2", "b", "a"), [300, 50, 100, 50]]]))
        .toEqual([[0, 0, 0, 0], [0, -14, 0, -14]])
      const down = [100, 50, 100, 200]
      expect(yield* bowed([[line("1"), down], [line("2"), down]])).toEqual([[0, 0, 0, 0], [-14, 0, -14, 0]])
    }))

  it.effect("stay where the engine has already put them apart", () =>
    Effect.gen(function*() {
      const at = (y: number): Runs => [[line("1"), run], [line("2"), [100, y, 300, y]]]
      expect([yield* bowed(at(55)), yield* bowed(at(56))]).toEqual([
        [[0, 0, 0, 0], [0, 14, 0, 14]],
        [[0, 0, 0, 0], [0, 0, 0, 0]]
      ])
    }))

  it.effect("are no lines of other parts, nor of a part with itself", () =>
    Effect.gen(function*() {
      const still = [0, 0, 0, 0]
      expect(yield* bowed([[line("1"), run], [line("2", "a", "c"), run]])).toEqual([still, still])
      expect(yield* bowed([[line("1", "a", "a"), run], [line("2", "a", "a"), run]])).toEqual([still, still])
    }))

  it.effect("have their labels each on its own line", () =>
    Effect.gen(function*() {
      const labelled = (id: string) => edge("a", "b", { id, label: "one" })
      const scene = yield* draw([[labelled("1"), run], [labelled("2"), run]], { 1: [130, 50], 2: [130, 50] })
      // The first where the engine has it; the second half way along a curve whose handles are 14 off, so 3/4 of that.
      expect(Array.map(["1", "2"], (id) => middleOf(boxOf(scene, `edges/${id}`, "label")))).toEqual([
        [130, 50],
        [200, 50 + 10.5]
      ])
    }))
})
