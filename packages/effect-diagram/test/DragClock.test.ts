/**
 * The drag engine run on a clock instead of under a pointer (DESIGN-3 §8, §11, §17), through `effect-diagram/Drag`
 * alone: a `vary` solved to the end so its point reaches a target (`solve`), where a held part's grabbed point goes in
 * the state it drops on (`targetOf`), a drop on a character's `between` (§10), and a drag replayed along a path from
 * its press the same however long its renders take (`play`). Then the feel laws (`DragTesting.feel`) on a character's
 * `between`, law by law: each holds, having checked something, where it reaches; a law that finds a bug in the engine is
 * `it.fails` on the starts that show it, under the name m2-drag gave it, or a new one.
 */
import { describe, expect, it, layer } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTesting from "effect-diagram/DragTesting"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as Model } from "effect-diagram/types/flowchart"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ as KanbanModel } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { laws } from "../../drag/src/internal/drag/feel/types.ts"
import { type Hand, MovingHand, tipAt } from "./dial.ts"
import { nested } from "./drag-models.ts"

const centre = (scene: Scene.Scene, part: string): Scene.Point => {
  const mark = Drag.mainMarks(scene).get(part)
  expect(mark).toBeDefined()
  const b = Scene.bounds(mark === undefined ? [] : [mark])
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
const gap = (a: Scene.Point, b: Scene.Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** An arm 80 px long about a pivot, its one number its angle, held within a quarter turn either side of level. */
const PIVOT = { x: 100, y: 100 }
const LENGTH = 80
const tip = ([t = 0]: ReadonlyArray<number>): Scene.Point => ({
  x: PIVOT.x + LENGTH * Math.cos(t),
  y: PIVOT.y + LENGTH * Math.sin(t)
})
const onArm = (t: number, r = LENGTH): Scene.Point => ({ x: PIVOT.x + r * Math.cos(t), y: PIVOT.y + r * Math.sin(t) })
const arm = Drag.vary<unknown, string>({
  params: [0],
  action: ([t = 0]) => `arm:${t}`,
  guess: tip,
  constraints: [([t = 0]) => t - Math.PI / 2, ([t = 0]) => -Math.PI / 2 - t]
})
/** A point moved across, within a box 200 px a side. */
const slide = Drag.vary<unknown, string>({
  params: [50, 50],
  action: ([x = 0, y = 0]) => `at:${x},${y}`,
  guess: ([x = 0, y = 0]) => ({ x, y }),
  constraints: [([x = 0]) => -x, ([x = 0]) => x - 200, ([, y = 0]) => -y, ([, y = 0]) => y - 200]
})

const DOCS = "cards/docs"
const docs = { collection: "cards", id: "docs" }
const intoDone = (kb: KanbanModel, scene: Scene.Scene): Diagram.Choice => {
  const found = Array.findFirst(Diagram.moves(Kanban, kb, scene, docs), (c) => c.key === "into:column:columns/done")
  expect(Option.isSome(found)).toBe(true)
  return Option.getOrThrow(found)
}
/** A path from `a` to `b` in steps of at most `step` px, both ends on it. */
const walk = (a: Scene.Point, b: Scene.Point, step = 6): ReadonlyArray<Scene.Point> => {
  const n = Math.max(1, Math.ceil(gap(a, b) / step))
  return Array.makeBy(n + 1, (i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }))
}

layer(Testing.TestTextMetrics.layer())("Drag on a clock", (it) => {
  it.effect("solve: an arm's angle put so its tip lands on a point it reaches, within half a pixel", () =>
    Effect.gen(function*() {
      for (const t of Array.map(Array.range(-14, 14), (i) => i / 10)) {
        const [angle = NaN] = yield* Drag.solve(arm, onArm(t))
        expect(gap(tip([angle]), onArm(t))).toBeLessThanOrEqual(0.5)
        expect(Number.between(angle, { minimum: -Math.PI / 2, maximum: Math.PI / 2 })).toBe(true)
      }
      // Two numbers at once, and data-last as data-first.
      expect(yield* Drag.solve(slide, { x: 180, y: 12 })).toEqual(yield* pipe(slide, Drag.solve({ x: 180, y: 12 })))
      const [x = NaN, y = NaN] = yield* Drag.solve(slide, { x: 180, y: 12 })
      expect(gap({ x, y }, { x: 180, y: 12 })).toBeLessThanOrEqual(0.5)
      // A vary under the modifiers that keep its states is solved as the vary.
      const kept = arm.pipe(Drag.withFloating, Drag.onDrop((c) => c), Drag.withDropTransition({ duration: 80 }))
      expect(yield* Drag.solve(kept, onArm(0.7))).toEqual(yield* Drag.solve(arm, onArm(0.7)))
    }))

  it.effect("solve fails with Unreachable where the point can't be reached, and says how near it came", () =>
    Effect.gen(function*() {
      // Past the constraint: the arm stops at its edge, far from the point.
      for (const t of [1.8, 2.4, 3, -2.2]) {
        const e = yield* Effect.flip(Drag.solve(arm, onArm(t)))
        expect(e._tag).toBe("Unreachable")
        expect(e.reason).toMatch(/no nearer than [\d.]+ px/)
      }
      // Off the arm's circle: 80 px away at best, unless the tolerance takes it, and then on the nearest point.
      yield* Effect.flip(Drag.solve(arm, onArm(0.5, 2 * LENGTH)))
      const [angle = NaN] = yield* Drag.solve(arm, onArm(0.5, 2 * LENGTH), { tolerance: LENGTH + 0.5 })
      expect(Math.abs(angle - 0.5)).toBeLessThan(1e-3)
      // Outside the box.
      yield* Effect.flip(Drag.solve(slide, { x: 260, y: 20 }))
      // No vary; a vary with no guess; a vary that starts outside its constraint.
      const reasons = yield* Effect.forEach(
        [
          Drag.fixed<unknown, string>("still"),
          Drag.vary<unknown, string>({ params: [0], action: () => "x" }),
          Drag.vary<unknown, string>({ params: [9], action: () => "x", guess: tip, constraints: [([t = 0]) => t - 1] })
        ],
        (spec) => Effect.map(Effect.flip(Drag.solve(spec, { x: 0, y: 0 })), (e) => e.reason),
        { concurrency: 1 }
      )
      expect(reasons).toEqual([
        "Only a vary's numbers are solved, and this spec is none.",
        "The vary has no guess: where its point sits is known only by drawing it.",
        "The vary's numbers start outside its constraint."
      ])
    }))

  it.effect("targetOf: where the grabbed point sits once the state is drawn, as a drag reads it", () =>
    Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Diagram.draw(Kanban, kb)
      const target = Diagram.dragTarget(Kanban)
      // Grabbed a little up and left of its middle: the same point of the card, in the done column.
      const card = Scene.bounds([Drag.mainMarks(scene).get(DOCS)!])
      const at = { x: card.x + card.width * 0.3, y: card.y + card.height * 0.4 }
      const done = intoDone(kb, scene)
      const there = yield* Drag.targetOf(target, kb, scene, DOCS, at, done)
      const next = Option.getOrThrow(target.apply(kb, done))
      const drawn = yield* target.render(next, scene)
      const moved = Scene.bounds([Drag.mainMarks(drawn).get(DOCS)!])
      expect(there.x).toBeCloseTo(moved.x + moved.width * 0.3, 9)
      expect(there.y).toBeCloseTo(moved.y + moved.height * 0.4, 9)
      // The card stands under the Done column's heading.
      const heading = Scene.bounds([Drag.mainMarks(drawn).get("columns/done")!])
      expect(moved.x).toBeCloseTo(heading.x, 9)
      expect(moved.y).toBeGreaterThan(heading.y)
      // A state that changes nothing leaves the point where it was grabbed.
      const stay: Diagram.Choice = { key: "stay", gesture: "custom", label: "Stay", patch: [], layout: [] }
      expect(yield* Drag.targetOf(target, kb, scene, DOCS, at, stay)).toEqual(at)
      // A pointer brought there, every render landed after each move, lands the drag on that state.
      const dropped = yield* Effect.scoped(Effect.gen(function*() {
        const session = yield* Drag.start(target, { state: kb, scene, part: DOCS, pointer: Drag.sample(at, 0, 0) })
        for (const [i, p] of walk(at, there).entries()) {
          yield* session.move(Drag.sample(p, i + 1, 16 * (i + 1)))
          yield* session.awaitSettled
        }
        return yield* session.drop
      }))
      expect(Option.map(dropped, (c) => c.key)).toEqual(Option.some(done.key))
    }))

  it.effect("between on a character: a drop lands on the blend at the pointer, one key a state, the start at the press", () =>
    Effect.gen(function*() {
      /** What a drop lands on at the end of a path from the press, on the hand at `turn`, by `target`. */
      const dropOn = (path: ReadonlyArray<Scene.Point>, turn = 0, target = Diagram.dragTarget(MovingHand)) =>
        Effect.gen(function*() {
          const start: Hand = { turn }
          const { scene } = yield* Diagram.draw(MovingHand, start)
          const previews = yield* Stream.runCollect(Drag.play(target, start, scene, "hands/tip", path))
          const choice = Option.flatMap(Array.last(Array.fromIterable(previews)), (p) => p.choice)
          return { choice, turn: Option.map(Option.flatMap(choice, (c) => target.apply(start, c)), (h) => h.turn) }
        })
      // Pressed on the hand turned back a quarter, then 5 px past half way toward the unturned hand's tip: a blend
      // weighted toward it, so a turn between none and half way, and not the heaviest state's, none.
      const halfWay = { x: (tipAt(0).x + tipAt(90).x) / 2, y: (tipAt(0).y + tipAt(90).y) / 2 }
      const nearer = { x: halfWay.x + 5, y: halfWay.y - 5 }
      const toward = yield* dropOn(walk(tipAt(-90), nearer, 4), -90)
      expect(Option.map(toward.turn, (t) => t > 0 && t < 45)).toEqual(Option.some(true))
      // Two drops a hair apart, whose weights are the same to four places: one key, so one state.
      const near = tipAt(30)
      const one = yield* dropOn(walk(tipAt(0), near, 4))
      const other = yield* dropOn(walk(tipAt(0), { x: near.x + 1e-7, y: near.y }, 4))
      expect(Option.map(one.choice, (c) => c.key)).toEqual(Option.map(other.choice, (c) => c.key))
      expect(Option.map(one.choice, (c) => String.startsWith(c.key, "join:"))).toEqual(Option.some(true))
      expect(Option.map(other.choice, (c) => c.patch)).toEqual(Option.map(one.choice, (c) => c.patch))
      // Out and back to the press: the start at full weight, mixed by that weight, is the start; a drop changes nothing.
      const back = yield* dropOn([...walk(tipAt(0), tipAt(45), 4), ...walk(tipAt(45), tipAt(0), 4)])
      expect(Option.match(back.choice, { onNone: () => [], onSome: (c) => c.patch })).toEqual([])
    }))

  it.effect("play gives the same previews for a path however long each render takes", () =>
    Effect.gen(function*() {
      const model = nested(10) as Model
      const { scene } = yield* Diagram.draw(Flowchart, model)
      const base = Diagram.dragTarget(Flowchart)
      /** The target with each render held for a number of the kernel's slices, from a seed. */
      const slowed = (seed: number): Diagram.DragTarget<Model> => {
        let n = seed
        return {
          ...base,
          render: (m, from) =>
            Effect.suspend(() => {
              n = (n * 1103515245 + 12345) % 2147483648
              return Effect.andThen(
                Effect.forEach(Array.range(1, n % 40), () => Effect.yieldNow, { concurrency: 1, discard: true }),
                base.render(m, from)
              )
            })
        }
      }
      const at = centre(scene, "nodes/n4")
      const path = [...walk(at, { x: at.x + 160, y: at.y + 90 }, 8), ...walk({ x: at.x + 160, y: at.y + 90 }, at, 8)]
      const shown = (target: Diagram.DragTarget<Model>) =>
        Effect.map(
          Stream.runCollect(Drag.play(target, model, scene, "nodes/n4", path)),
          (previews) =>
            Array.map(Array.fromIterable(previews), (p) => ({
              choice: Option.getOrUndefined(Option.map(p.choice, (c) => c.key)),
              scene: p.scene.marks
            }))
        )
      const first = yield* shown(base)
      expect(new Set(Array.map(first, (f) => f.choice)).size).toBeGreaterThan(1)
      for (const seed of [1, 7, 42]) expect(yield* shown(slowed(seed))).toEqual(first)
    }))
})

// ── The feel laws on a character's between ─────────────────────────────────────

/**
 * The hand's starts its `between` reaches exactly: its two ends, and their middle, whose tip lies half way along the
 * line between the ends' tips, so the blend there is the start. A start the between cannot reach never comes back at
 * the press (`chainRoundTrip`), nor keeps the grab as near the pointer as its nearest state could (`follow`).
 */
const STARTS: ReadonlyArray<number> = [0, 45, 90]

/** Where a law has something to check: every start, but `zoomInvariance` reads the bands between stops, and a between has none. */
const reaches = (law: DragTesting.Law): ReadonlyArray<number> => (law === "zoomInvariance" ? [] : STARTS)

/** A bug in the engine that a law finds, on the starts that show it. */
interface Known {
  readonly law: DragTesting.Law
  readonly on: ReadonlyArray<number>
  readonly bug: string
}

// `follow` came with m2-drag's follow-up (5334b58e): with the kernel's `fadeIn` off it holds here again. Its second
// round (36847ac6) fixed `still` (a between's first sample made its match), and brought `blend` on the middle start.
// Its fix for `rebase` on a blend (844d6e8b) keeps the scene on screen while the blend is not whole; this one is whole
// at once. Its ends are `fixed` choices with no guess, so the rebase matches it before the other end is placed: the
// blend is all the edit's state. Not the join's doing: the plain hand, mixed with no join, does the same; nor the
// fade's: cut down to the slider, with `fadeIn` off, the knob is still drawn at the edit's stop first (m2-diagnose).
const KNOWN: ReadonlyArray<Known> = [
  {
    law: "follow",
    on: STARTS,
    bug: "a between's render by its join fades in as a landed state's does (the kernel's `fadeIn`), so the blend " +
      "trails the pointer: its grab lags past the nearest listed state's distance (m2-drag, M2)"
  },
  {
    law: "blend",
    on: [45],
    bug: "a between's render by its join fades in as a landed state's does (the kernel's `fadeIn`): pressed at the " +
      "blend's middle, the tip jumps 2.89 px as the pointer moves 1.49 px at zoom 2, past glides' bound; it holds " +
      "with `fadeIn` off, and with the tremor guard planted away (m2-drag, M2)"
  },
  {
    law: "rebase",
    on: [0, 90],
    bug: "a between with no guesses, rebased, is matched before its other end is placed: all the edit's state, it " +
      "is whole, so the kept scene goes, and the tip is drawn at the edit's end, the chord (282.84 px at zoom 2) from " +
      "the pointer, easing back over admitMs (rebase.ts matchedHere, view.ts sceneOf; drag/diagnosed.test.ts " +
      "REBASED_BLEND; m2-drag, M2)"
  }
]

/** `law` on the hand pressed at each of `starts`: where it reaches them it holds, having checked something. */
const holdsOn = (law: DragTesting.Law, starts: ReadonlyArray<number>) =>
  Effect.gen(function*() {
    const cases = yield* Effect.forEach(
      starts,
      (turn) => Effect.map(Diagram.draw(MovingHand, { turn }), ({ scene }) => ({ state: { turn }, scene })),
      { concurrency: 1 }
    )
    const [result] = yield* DragTesting.feel(Diagram.dragTarget(MovingHand), cases, { laws: [law] })
    if (reaches(law).length === 0) return expect(result?.message).toBe(`${law} checked nothing: no case reached it`)
    expect(result?.message).toBeUndefined()
    expect(result?.ok).toBe(true)
    expect(result?.checked).toBeGreaterThan(0)
  }).pipe(Effect.provide(Testing.TestTextMetrics.layer()))

const turns = (starts: ReadonlyArray<number>) => Array.join(Array.map(starts, (t) => `${t}°`), ", ")

describe("the feel laws on a between on a character, whichever order its states' renders land in", () => {
  for (const law of laws) {
    const known = Array.filter(KNOWN, (k) => k.law === law)
    const clean = Array.filter(STARTS, (t) => !Array.some(known, (k) => k.on.includes(t)))
    if (reaches(law).length === 0) {
      it.effect(`${law} checks nothing on a between`, () => holdsOn(law, STARTS))
    } else if (clean.length > 0) {
      it.effect(`${law} holds on the hand turned ${turns(clean)}`, () => holdsOn(law, clean))
    }
    for (const k of known) {
      it.effect.fails(`${law} on the hand turned ${turns(k.on)} fails: ${k.bug}`, () => holdsOn(law, k.on))
    }
  }
})
