/**
 * The drag engine run on a clock instead of under a pointer (DESIGN-3 §8, §11, §17), through `effect-diagram/Drag`
 * alone: a `vary` solved to the end so its point reaches a target (`solve`), where a held part's grabbed point goes in
 * the state it drops on (`targetOf`), and a drag replayed along a path from its press, every render landed (`play`);
 * and a `between` on a character, which blends its states by its join where a plain diagram mixes marks (§10).
 */
import { expect, layer } from "@effect/vitest"
import * as Draw from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTesting from "effect-diagram/DragTesting"
import * as Kernel from "effect-diagram/Kernel"
import * as Manner from "effect-diagram/Manner"
import * as Mix from "effect-diagram/Mix"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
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
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { nested } from "./drag-models.ts"

const centre = (scene: Scene.Scene, part: string): Scene.Point => {
  const mark = Drag.mainMarks(scene).get(part)
  expect(mark).toBeDefined()
  const b = Scene.bounds(mark === undefined ? [] : [mark])
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
const gap = (a: Scene.Point, b: Scene.Point) => Math.hypot(a.x - b.x, a.y - b.y)
const custom = (key: string): Drag.Choice => ({ key, gesture: "custom", label: key, patch: [], layout: [] })

/** An arm 80 px long about a pivot, its one number its angle, held within a half turn either side of level. */
const PIVOT = { x: 100, y: 100 }
const LENGTH = 80
const tip = ([t = 0]: ReadonlyArray<number>): Scene.Point => ({
  x: PIVOT.x + LENGTH * Math.cos(t),
  y: PIVOT.y + LENGTH * Math.sin(t)
})
const onArm = (t: number, r = LENGTH): Scene.Point => ({ x: PIVOT.x + r * Math.cos(t), y: PIVOT.y + r * Math.sin(t) })
const arm = Drag.vary<unknown>({
  params: [0],
  state: ([t = 0]) => custom(`arm:${t}`),
  guess: tip,
  constraint: ([t = 0]) => [t - Math.PI / 2, -Math.PI / 2 - t]
})
/** A point moved across, within a box 200 px a side. */
const slide = Drag.vary<unknown>({
  params: [50, 50],
  state: ([x = 0, y = 0]) => custom(`at:${x},${y}`),
  guess: ([x = 0, y = 0]) => ({ x, y }),
  constraint: ([x = 0, y = 0]) => [-x, x - 200, -y, y - 200]
})

const docs = { collection: "cards", id: "docs" }
const intoDone = (kb: KanbanModel, scene: Scene.Scene): Drag.Choice => {
  const found = Array.findFirst(Drag.moves(Kanban)(kb, scene, docs), (c) => c.key === "into:column:columns/done")
  expect(Option.isSome(found)).toBe(true)
  return Option.getOrElse(found, () => custom("none"))
}
/** A path from `a` to `b` in steps of at most `step` px, both ends on it. */
const walk = (a: Scene.Point, b: Scene.Point, step = 6): ReadonlyArray<Scene.Point> => {
  const n = Math.max(1, Math.ceil(gap(a, b) / step))
  return Array.makeBy(n + 1, (i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }))
}

/** A dial's hand, its one number its turn in degrees, drawn as its tip 100 px out from the middle. */
const Hand = Schema.Struct({ turn: Schema.Finite.annotate(Mix.angle) })
type Hand = typeof Hand.Type
const tipAt = (turn: number): Scene.Point => ({
  x: 200 + 100 * Math.cos((turn * Math.PI) / 180),
  y: 200 + 100 * Math.sin((turn * Math.PI) / 180)
})
const turned = (turn: number): Drag.Choice => ({
  key: `turn:${turn}`,
  gesture: "custom",
  label: `${turn}°`,
  patch: [{ op: "replace", path: "/turn", value: turn }],
  layout: []
})
/** The hand as a plain type, whose own drag goes between a quarter turn and none. */
const PlainHand = Hand.pipe(Draw.make({
  name: "hand",
  drawing: (hand: Hand) =>
    Kernel.done({
      ...Scene.empty(400, 400),
      marks: [{ _tag: "Ellipse", id: "hands/tip", part: "hands/tip", role: "node", ...tipOf(hand), rx: 4, ry: 4 }]
    }),
  guide: { use: "A dial's hand.", avoid: "Anything else.", example: { turn: 0 } },
  drag: () => Drag.between([Drag.fixed(turned(0)), Drag.fixed(turned(90))])
}))
/** The same hand as a character: it moves by a manner, so its states blend by its join. */
const MovingHand = PlainHand.pipe(Draw.moving({ facts: Script.Fact, manner: Manner.blend<Hand>() }))
function tipOf(hand: Hand): { readonly cx: number; readonly cy: number } {
  const at = tipAt(hand.turn)
  return { cx: at.x, cy: at.y }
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
          Drag.fixed<unknown>(custom("still")),
          Drag.vary<unknown>({ params: [0], state: () => custom("x") }),
          Drag.vary<unknown>({ params: [9], state: () => custom("x"), guess: tip, constraint: ([t = 0]) => [t - 1] })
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
    Effect.scoped(Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Draw.draw(Kanban)(kb)
      const target = Draw.draggable(Kanban)
      // Grabbed a little up and left of its middle: the same point of the card, in the done column.
      const card = Scene.bounds([Drag.mainMarks(scene).get("cards/docs")!])
      const at = { x: card.x + card.width * 0.3, y: card.y + card.height * 0.4 }
      const done = intoDone(kb, scene)
      const there = yield* Drag.targetOf(target)(kb, scene, docs, at, done)
      const next = Option.getOrThrow(target.apply(kb, done.patch))
      const drawn = yield* target.render(next, scene)
      const moved = Scene.bounds([Drag.mainMarks(drawn).get("cards/docs")!])
      expect(there.x).toBeCloseTo(moved.x + moved.width * 0.3, 9)
      expect(there.y).toBeCloseTo(moved.y + moved.height * 0.4, 9)
      // The card stands under the Done column's heading.
      const heading = Scene.bounds([Drag.mainMarks(drawn).get("columns/done")!])
      expect(moved.x).toBeCloseTo(heading.x, 9)
      expect(moved.y).toBeGreaterThan(heading.y)
      // A state that changes nothing leaves the point where it was grabbed.
      expect(yield* Drag.targetOf(target)(kb, scene, docs, at, custom("stay"))).toEqual(at)
      // A pointer brought there lands the drag on that state.
      const session = yield* Drag.start(target)(kb, scene, docs, at)
      for (const p of walk(at, there)) yield* session.move(p)
      expect((yield* session.drop)?.key).toBe(done.key)
    })))

  it.effect("targetOf fails with Unreachable where the model refuses the state", () =>
    Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Draw.draw(Kanban)(kb)
      const nowhere: Drag.Choice = {
        key: "into:nowhere",
        gesture: "into",
        label: "Move Docs into Nowhere",
        patch: [{ op: "replace", path: "/cards/docs/column", value: "nowhere" }],
        layout: []
      }
      const e = yield* Effect.flip(
        Drag.targetOf(Draw.draggable(Kanban))(kb, scene, docs, centre(scene, "cards/docs"), nowhere)
      )
      expect(e).toMatchObject({
        _tag: "Unreachable",
        reason: "The model refuses the state \"Move Docs into Nowhere\"."
      })
    }))

  it.effect("play: a frame for each point of the path, from its press, landing where a drop would", () =>
    Effect.gen(function*() {
      const kb = Kanban.guide.example as KanbanModel
      const { scene } = yield* Draw.draw(Kanban)(kb)
      const target = Draw.draggable(Kanban)
      const at = centre(scene, "cards/docs")
      const there = yield* Drag.targetOf(target)(kb, scene, docs, at, intoDone(kb, scene))
      const path = walk(at, there)
      const frames = Array.fromIterable(yield* Stream.runCollect(Drag.play(target)(kb, scene, docs, path)))
      expect(frames.length).toBe(path.length)
      expect(Array.map(frames, (f) => f.pointer)).toEqual(path)
      expect(frames[0]?.choice).toBeUndefined()
      expect(Array.last(frames).pipe(Option.map((f) => f.choice?.key))).toEqual(Option.some("into:column:columns/done"))
      // Every render behind each frame has landed.
      expect(Array.every(frames, (f) => f.drawn === f.states)).toBe(true)
      // No path, no frames.
      expect(yield* Stream.runCollect(Drag.play(target)(kb, scene, docs, []))).toHaveLength(0)
    }))

  it.effect("between on a character: half way between two poses, the join's state is drawn and a drop lands on it", () =>
    Effect.gen(function*() {
      const start: Hand = { turn: -90 }
      const tip = { collection: "hands", id: "tip" }
      const halfWay = { x: (tipAt(0).x + tipAt(90).x) / 2, y: (tipAt(0).y + tipAt(90).y) / 2 }
      const nearer = { x: halfWay.x + 5, y: halfWay.y - 5 }
      const dragged = (type: typeof PlainHand, to: Scene.Point) =>
        Effect.gen(function*() {
          const { scene } = yield* Draw.draw(type)(start)
          const target = Draw.draggable(type)
          const frames = yield* Stream.runCollect(Drag.play(target)(start, scene, tip, walk(tipAt(-90), to, 4)))
          const last = Option.getOrThrow(Array.last(Array.fromIterable(frames)))
          const shown = Drag.mainMarks(last.scene).get("hands/tip")
          const landed = Option.flatMap(Option.fromNullishOr(last.choice), (c) => target.apply(start, c.patch))
          return {
            at: shown?._tag === "Ellipse" ? { x: shown.cx, y: shown.cy } : undefined,
            turn: Option.map(landed, (hand) => hand.turn)
          }
        })
      // The character: the state half way, drawn, so its tip is on the dial at 45°, and a drop lands there.
      const joined = yield* dragged(MovingHand, halfWay)
      expect(joined.at?.x).toBeCloseTo(tipAt(45).x, 9)
      expect(joined.at?.y).toBeCloseTo(tipAt(45).y, 9)
      expect(Option.map(joined.turn, (t) => Number.round(t, 9))).toEqual(Option.some(45))
      // Nearer the unturned hand's tip: a blend weighted toward it, not the heaviest state.
      const toward = yield* dragged(MovingHand, nearer)
      expect(Option.map(toward.turn, (t) => t > 0 && t < 45)).toEqual(Option.some(true))
      // The plain type: the marks mixed, so the tip is half way along the chord, and a drop lands on the heaviest.
      const mixed = yield* dragged(PlainHand, halfWay)
      expect(mixed.at?.x).toBeCloseTo(halfWay.x, 9)
      expect(mixed.at?.y).toBeCloseTo(halfWay.y, 9)
      expect((yield* dragged(PlainHand, nearer)).turn).toEqual(Option.some(0))
    }))

  it.effect("between on a character: a key is one state, and a drop where the pointer pressed changes nothing", () =>
    Effect.gen(function*() {
      const start: Hand = { turn: 0 }
      const { scene } = yield* Draw.draw(MovingHand)(start)
      const tip = { collection: "hands", id: "tip" }
      /** What a drop lands on at the end of a path from the press. */
      const dropOn = (path: ReadonlyArray<Scene.Point>) =>
        Effect.map(
          Stream.runCollect(Drag.play(Draw.draggable(MovingHand))(start, scene, tip, path)),
          (frames) => Option.getOrThrow(Array.last(Array.fromIterable(frames))).choice
        )
      // Two drops a hair apart, whose weights are the same to four places: one key, so one state.
      const near = tipAt(30)
      const one = yield* dropOn(walk(tipAt(0), near, 4))
      const other = yield* dropOn(walk(tipAt(0), { x: near.x + 1e-7, y: near.y }, 4))
      expect(one?.key).toMatch(/^between:/)
      expect(other?.key).toBe(one?.key)
      expect(other?.patch).toEqual(one?.patch)
      // Out and back to the press: the start at full weight, mixed by that weight, is the start; a drop changes nothing.
      const back = yield* dropOn([...walk(tipAt(0), tipAt(45), 4), ...walk(tipAt(45), tipAt(0), 4)])
      expect(back?.patch ?? []).toEqual([])
    }))

  it.effect("the feel laws hold on a between on a character, whichever order its states' renders land in", () =>
    Effect.gen(function*() {
      const cases = yield* Effect.forEach(
        Array.map(Array.range(0, 7), (i): Hand => ({ turn: -90 + 30 * i })),
        (hand) => Effect.map(Draw.draw(MovingHand)(hand), ({ scene }) => ({ model: hand, scene })),
        { concurrency: 1 }
      )
      const results = yield* DragTesting.feel(Draw.draggable(MovingHand), cases)
      expect(Array.filter(results, (r) => !r.ok)).toEqual([])
      // The blends were met and their order checked: a drop on each is the same state however the renders landed.
      const checked = (law: DragTesting.Law) =>
        Array.findFirst(results, (r) => r.law === law).pipe(Option.map((r) => r.checked))
      expect(Option.getOrElse(checked("order"), () => 0)).toBeGreaterThan(0)
      expect(Option.getOrElse(checked("blend"), () => 0)).toBeGreaterThan(0)
    }))

  it.effect("play gives the same frames for a path however long each render takes", () =>
    Effect.gen(function*() {
      const model = nested(10) as Model
      const { scene } = yield* Draw.draw(Flowchart)(model)
      const base = Draw.draggable(Flowchart)
      /** The target with each render held for a number of the kernel's slices, from a seed. */
      const slowed = (seed: number): Drag.Target<Model> => {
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
      const shown = (target: Drag.Target<Model>) =>
        Effect.map(
          Stream.runCollect(Drag.play(target)(model, scene, { collection: "nodes", id: "n4" }, path)),
          (frames) => Array.map(Array.fromIterable(frames), (f) => ({ choice: f.choice?.key, scene: f.scene.marks }))
        )
      const first = yield* shown(base)
      expect(new Set(Array.map(first, (f) => f.choice)).size).toBeGreaterThan(1)
      for (const seed of [1, 7, 42]) expect(yield* shown(slowed(seed))).toEqual(first)
    }))
})
