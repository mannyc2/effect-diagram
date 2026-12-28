/**
 * `DragTarget.valueSpec`, as the charts write their own value drags on it: on a single-series XY chart a pointer at a
 * hand-computed height gives the value the axis says there, dropped to the chart's hundredths; the keyboard's step and
 * the axis's bounds hold; a quadrant chart's point stays in `[0, 1]`, a twentieth a key; and a key's move is the edit
 * its drop lands, `DragTarget.moves` offering it so and the keys landing it, on a point and a bar off the grid a drop
 * rounds to.
 *
 * Each is checked on the type's own drag (`Options.drag`) and shown failing on a stand-in broken just so, given as a
 * page's drag: ones that round a drop to whole numbers or as good as not at all, and ones that drop the bounds.
 */
import { expect, layer } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { QuadrantChart } from "effect-diagram/types/quadrant"
import type * as Quadrant from "effect-diagram/types/quadrant"
import { XyChart } from "effect-diagram/types/xychart"
import type * as Xy from "effect-diagram/types/xychart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"

/** One bar series on a value axis from 0 to 100: Q1 at 20, Q2 at 50. */
const chart: Xy.XyChart = {
  series: [{ kind: "bar" }],
  rows: [{ label: "Q1", values: [20] }, { label: "Q2", values: [50] }],
  y: { min: 0, max: 100 }
}
const q1 = { collection: "rows", id: "Q1" }

const boxOf = (scene: Scene.Scene, part: string): Scene.Box => {
  const mark = Drag.mainMarks(scene).get(part)
  return Scene.bounds(mark === undefined ? [] : [mark])
}

/** A path from `from` to `to` in 40 steps, both ends on it. */
const walk = (from: Scene.Point, to: Scene.Point): ReadonlyArray<Scene.Point> =>
  Array.makeBy(41, (i) => ({ x: from.x + ((to.x - from.x) * i) / 40, y: from.y + ((to.y - from.y) * i) / 40 }))

/** What a drag of `part` along `path` lands on: the numbers its patch writes. */
const landedValues = <M>(
  target: Diagram.DragTarget<M>,
  model: M,
  scene: Scene.Scene,
  part: string,
  path: ReadonlyArray<Scene.Point>
) =>
  Effect.map(Stream.runCollect(Drag.play(target, model, scene, part, path)), (previews) =>
    Option.map(
      Option.flatMap(Array.last(Array.fromIterable(previews)), (p) => p.choice),
      (choice) => Array.map(choice.patch, (op) => ("value" in op ? op.value : undefined))
    ))

/** A stand-in for the chart's own drag of Q1, from 20 a step of 5, broken as `broken` says. */
const brokenQ1 =
  (broken: { readonly precision?: number; readonly bounds: boolean }): Diagram.Override<Xy.XyChart> => () =>
    DragTarget.valueSpec(
      [{ path: "/rows/Q1/values/0", value: 20, step: 5, ...(broken.bounds ? { min: 0, max: 100 } : {}) }],
      ([v = 20]) => `Set Q1 to ${v}`,
      { precision: broken.precision }
    )

layer(Testing.TestTextMetrics.layer())("DragTarget.valueSpec", (it) => {
  it.effect("on a single-series XY chart, a pointer at a hand-computed height gives the value the axis says", () =>
    Effect.gen(function*() {
      // The axis as drawn: Q2's bar stands 50 tall from the base, so a unit is its height over 50, and Q1's top is
      // 20 units up. Pressed at Q1's top, the pointer 33.333 units up from the base asks for 33.333, which the chart
      // drops to its hundredths: 33.33.
      const { scene } = yield* Diagram.draw(XyChart, chart, { width: 480 })
      const bar = boxOf(scene, "rows/Q1")
      const tall = boxOf(scene, "rows/Q2")
      const base = tall.y + tall.height
      const unit = tall.height / 50
      expect(bar.y).toBeCloseTo(base - 20 * unit, 9)
      const top = { x: bar.x + bar.width / 2, y: bar.y }
      const path = walk(top, { x: top.x, y: base - 33.333 * unit })
      const value = (target: Diagram.DragTarget<Xy.XyChart>) =>
        Effect.map(landedValues(target, chart, scene, "rows/Q1", path), Option.map(([v]) => v))
      const ANSWER = Option.some(33.33)
      expect(yield* value(DragTarget.make(XyChart))).toEqual(ANSWER)
      // Broken: a drop rounded to whole numbers, and one as good as unrounded (to billionths), not to hundredths.
      for (const precision of [1, 1e9]) {
        expect(yield* value(DragTarget.make(XyChart, { drag: brokenQ1({ precision, bounds: true }) })))
          .not.toEqual(ANSWER)
      }
    }))

  it.effect("the keyboard's step and the axis's bounds hold", () =>
    Effect.gen(function*() {
      // The chart's step is a twentieth of its axis, 5: the keyboard offers 15 and 25. Past either end of the axis a
      // drag stops at it: 100 above, 0 below.
      const { scene } = yield* Diagram.draw(XyChart, chart, { width: 480 })
      const bar = boxOf(scene, "rows/Q1")
      const tall = boxOf(scene, "rows/Q2")
      const base = tall.y + tall.height
      const unit = tall.height / 50
      const top = { x: bar.x + bar.width / 2, y: bar.y }
      const held = (drag?: Diagram.Override<Xy.XyChart>) =>
        Effect.gen(function*() {
          const target = DragTarget.make(XyChart, { drag })
          return {
            keys: Array.map(DragTarget.moves(XyChart, chart, scene, q1, { drag }), (c) => c.key),
            above: yield* landedValues(target, chart, scene, "rows/Q1", walk(top, { x: top.x, y: base - 130 * unit })),
            below: yield* landedValues(target, chart, scene, "rows/Q1", walk(top, { x: top.x, y: base + 20 * unit }))
          }
        })
      const ANSWER = { keys: ["value:15", "value:25"], above: Option.some([100]), below: Option.some([0]) }
      expect(yield* held()).toEqual(ANSWER)
      expect(yield* held(brokenQ1({ bounds: false }))).not.toEqual(ANSWER)
      // A spec on its own: from 98 a step of 5 up leaves the axis, so the keyboard offers only 93.
      const nudges = (spec: Drag.Spec<unknown, Diagram.Choice>) => Array.map(Drag.reach(spec), (c) => c.key)
      const axis = { path: "/v", value: 98, step: 5 }
      expect(nudges(DragTarget.valueSpec([{ ...axis, min: 0, max: 100 }], String))).toEqual(["value:93"])
      expect(nudges(DragTarget.valueSpec([axis], String))).toEqual(["value:93", "value:103"])
    }))

  it.effect("a quadrant chart's point stays in [0, 1], a twentieth a key", () =>
    Effect.gen(function*() {
      const points: Quadrant.QuadrantChart = {
        points: [{ label: "Docs", x: 0.2, y: 0.8 }, { label: "Corner", x: 1, y: 0 }]
      }
      const { scene } = yield* Diagram.draw(QuadrantChart, points, { width: 480 })
      const docs = boxOf(scene, "points/Docs")
      const from = { x: docs.x + docs.width / 2, y: docs.y + docs.height / 2 }
      const held = (drag?: Diagram.Override<Quadrant.QuadrantChart>) =>
        Effect.gen(function*() {
          const keysOf = (id: string) =>
            Array.map(DragTarget.moves(QuadrantChart, points, scene, { collection: "points", id }, { drag }), (c) =>
              c.key)
          return {
            docs: keysOf("Docs"),
            corner: keysOf("Corner"),
            // Far past the plot's right and bottom: as far right and as low as a point goes.
            far: yield* landedValues(
              DragTarget.make(QuadrantChart, { drag }),
              points,
              scene,
              "points/Docs",
              walk(from, { x: from.x + 4 * scene.width, y: from.y + 4 * scene.height })
            )
          }
        })
      const ANSWER = {
        docs: ["value:0.15,0.8", "value:0.25,0.8", "value:0.2,0.75", "value:0.2,0.85"],
        corner: ["value:0.95,0", "value:1,0.05"],
        far: Option.some([1, 0])
      }
      expect(yield* held()).toEqual(ANSWER)
      // Broken: the point's drag with no bounds, which steps past the corner and leaves the plot.
      const unbounded: Diagram.Override<Quadrant.QuadrantChart> = (_, model, part) => {
        const p = Option.getOrElse(
          Array.findFirst(model.points, (q) =>
            q.label === part.id),
          () => ({ label: part.id, x: 0, y: 0 })
        )
        return DragTarget.valueSpec(
          [
            { path: `/points/${p.label}/x`, value: p.x, step: 0.05 },
            { path: `/points/${p.label}/y`, value: p.y, step: 0.05 }
          ],
          ([x = p.x, y = p.y]) => `Set ${p.label} to ${x} across and ${y} up`,
          { precision: 1000, fine: 1e9 }
        )
      }
      expect(yield* held(unbounded)).not.toEqual(ANSWER)
    }))

  it.effect("a key's move is the edit its drop lands, on a point and a bar off the grid a drop rounds to (M2)", () =>
    Effect.gen(function*() {
      // A drop puts Docs, at 0.31234 across and 0.1234 up, on the quadrant's thousandths: 0.312 and 0.123. A key moves
      // it a twentieth from there: 0.262 or 0.362 across, 0.073 or 0.173 up, each offered as its drop lands it.
      const points: Quadrant.QuadrantChart = { points: [{ label: "Docs", x: 0.31234, y: 0.1234 }] }
      const quadrant = yield* Diagram.draw(QuadrantChart, points, { width: 480 })
      const docs = { collection: "points", id: "Docs" }
      const valued = (c: Diagram.Choice) => [c.key, ...Array.map(c.patch, (op) => ("value" in op ? op.value : op.op))]
      expect(Array.map(DragTarget.moves(QuadrantChart, points, quadrant.scene, docs), valued)).toEqual([
        ["value:0.262,0.123", 0.262, 0.123],
        ["value:0.362,0.123", 0.362, 0.123],
        ["value:0.312,0.073", 0.312, 0.073],
        ["value:0.312,0.173", 0.312, 0.173]
      ])
      // The keys land the one offered: Space, Up, Enter on a board leave Docs at 0.312 across and 0.173 up.
      const landed = yield* Effect.scoped(Effect.gen(function*() {
        const made = yield* Board.makeRecorded(QuadrantChart)(points, { animate: false })
        const key = (k: "Space" | "ArrowUp" | "Enter") =>
          Effect.andThen(made.board.input({ _tag: "Key", key: k, shift: false }), made.settle)
        yield* made.board.select(["points/Docs"])
        for (const k of ["Space", "ArrowUp", "Enter"] as const) yield* key(k)
        return Array.map((yield* SubscriptionRef.get(made.board.state)).model.points, (p) => [p.x, p.y])
      }))
      expect(landed).toEqual([[0.312, 0.173]])
      // Q1 at 20.123 drops to the chart's hundredths, 20.12; a key moves it a step of 5: 15.12 or 25.12.
      const bar: Xy.XyChart = { ...chart, rows: [{ label: "Q1", values: [20.123] }, { label: "Q2", values: [50] }] }
      const xy = yield* Diagram.draw(XyChart, bar, { width: 480 })
      expect(Array.map(DragTarget.moves(XyChart, bar, xy.scene, q1), valued)).toEqual([
        ["value:15.12", 15.12],
        ["value:25.12", 25.12]
      ])
    }))

  it.effect("a value off the grid a drop rounds to starts where it is: a press does not snap it (M5)", () =>
    Effect.sync(() => {
      // Docs at 0.31234 across, a drop rounding to thousandths. The vary starts at 0.31234, so the first render a
      // press asks draws Docs where it was; its nudges, a twentieth each way, are 0.26234 and 0.36234 before a drop
      // rounds them (to 0.262 and 0.362, as `DragTarget.moves` offers them above). Started on the grid, 0.312, as before
      // M5, the press drew Docs 0.00034 to the left, and its nudges were 0.262 and 0.362 already.
      const spec = DragTarget.valueSpec<unknown>(
        [{ path: "/points/Docs/x", value: 0.31234, step: 0.05, min: 0, max: 1 }],
        ([x]) => `Set Docs to ${x}`,
        { precision: 1000, fine: 1e9 }
      )
      const raw = Array.flatMap(
        Drag.reach(spec),
        (c) =>
          Array.map(c.patch, (op) => ("value" in op && typeof op.value === "number" ? Number.round(op.value, 6) : NaN))
      )
      expect(raw).toEqual([0.26234, 0.36234])
    }))

  it.effect("keys and words a value by the numbers shown, to the precision", () =>
    Effect.sync(() => {
      const spec = DragTarget.valueSpec<unknown>(
        [{ path: "/x", value: 0.5, step: 0.125 }, { path: "/y", value: 2, step: 1, min: 2 }],
        ([x, y]) => `${x} by ${y}`,
        { precision: 10 }
      )
      // x nudged a step of 0.125 on the tenths a drop rounds to, a tenth: to 0.4 and 0.6; y only up, its floor at 2.
      expect(Array.map(Drag.reach(spec), (c) => [c.key, c.label])).toEqual([
        ["value:0.4,2", "0.4 by 2"],
        ["value:0.6,2", "0.6 by 2"],
        ["value:0.5,3", "0.5 by 3"]
      ])
    }))
})
