/**
 * A diagram as an actor moves on the new drag (DESIGN-3 §10, §11, §17): a type with a manner plays its own move
 * between two hand-chosen states, as `Actor.make` plays the same change, and its `between`s blend by its join; a
 * type without one has no move and its `between`s mix marks. And the drag's clock helpers an actor relies on, run on a
 * diagram target: `targetOf` reads a held line under the key its moved end gives it, `play` answers each point of a
 * path once its renders have landed, and `solve` puts a free engine's pin where the grabbed point should be.
 *
 * Each is checked on the real thing and shown failing on one broken just so: a move that cuts, a join that takes the
 * heaviest state, a target whose held line keeps its old key, a replay that reads each preview without waiting, and a
 * generate that drops the press.
 */
import { expect, layer } from "@effect/vitest"
import * as Actor from "effect-diagram/Actor"
import * as Diagram from "effect-diagram/Diagram"
import * as Drag from "effect-diagram/Drag"
import * as DragTarget from "effect-diagram/DragTarget"
import * as Manner from "effect-diagram/Manner"
import * as Mix from "effect-diagram/Mix"
import * as Page from "effect-diagram/Page"
import * as Patch from "effect-diagram/Patch"
import * as Scene from "effect-diagram/Scene"
import * as Script from "effect-diagram/Script"
import * as Testing from "effect-diagram/testing/text"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { isEllipse, isPath } from "../tags.ts"
import { a, type Model, model } from "./flow.ts"

/** A dial's hand: its one number its turn in degrees, drawn as its tip 100 px out from (200, 200). */
const Hand = Schema.Struct({ turn: Schema.Finite.annotate(Mix.angle) })
type Hand = typeof Hand.Type
const tipAt = (turn: number): Scene.Point => ({
  x: 200 + 100 * Math.cos((turn * Math.PI) / 180),
  y: 200 + 100 * Math.sin((turn * Math.PI) / 180)
})
const turned = (turn: number): Diagram.Choice => ({
  key: `turn:${turn}`,
  gesture: "custom",
  label: `${turn}°`,
  patch: [{ op: "replace", path: "/turn", value: turn }],
  layout: []
})
/** The hand's own drag: between no turn and a quarter turn, joined by the type's join where it has one. */
const quarter: Diagram.Override<Hand> = (generated) =>
  Drag.between([Drag.fixed(turned(0)), Drag.fixed(turned(90))], { join: generated.join })
const PlainHand = Hand.pipe(Diagram.make({
  name: "hand",
  drawing: (hand: Hand) =>
    Effect.succeed({
      ...Scene.empty(400, 400),
      marks: [{ _tag: "Ellipse", id: "hands/tip", part: "hands/tip", role: "node", rx: 4, ry: 4, ...centred(hand) }]
    }),
  guide: { use: "A dial's hand.", avoid: "Anything else.", example: { turn: 0 } },
  drag: quarter
}))
/** The same hand as a character: it moves by a manner, a 300 ms blend, so its states mix by its join. */
const MovingHand = PlainHand.pipe(
  Diagram.moving({ facts: Script.Fact, manner: Manner.blend<Hand>({ length: 300 }) })
)
function centred(hand: Hand): { readonly cx: number; readonly cy: number } {
  const at = tipAt(hand.turn)
  return { cx: at.x, cy: at.y }
}

const tipOf = (scene: Scene.Scene): Scene.Point | undefined => {
  const tip = Drag.mainMarks(scene).get("hands/tip")
  return isEllipse(tip) ? { x: tip.cx, y: tip.cy } : undefined
}
const near = (p: Scene.Point | undefined, q: Scene.Point) => p !== undefined && Math.hypot(p.x - q.x, p.y - q.y) < 1e-6

/** A path from `from` to `to` in steps of at most 4 px, both ends on it. */
const walk = (from: Scene.Point, to: Scene.Point): ReadonlyArray<Scene.Point> => {
  const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4))
  return Array.makeBy(n + 1, (i) => ({ x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n }))
}

/** An empty page to plan a script on, and the test metrics to draw by. */
const env = Layer.mergeAll(
  Testing.TestTextMetrics.layer(),
  Page.layerOf(Page.snapshotOf({}, { x: 0, y: 0, width: 400, height: 400 }))
)

const boxOf = (scene: Scene.Scene, part: string): Scene.Box => {
  const mark = Drag.mainMarks(scene).get(part)
  return Scene.bounds(mark === undefined ? [] : [mark])
}

layer(env)("a diagram as an actor, on the new drag", (it) => {
  it.effect("a type with a manner plays its own move between two hand-chosen states; one without has none", () =>
    Effect.gen(function*() {
      // A quarter turn by a 300 ms blend of the angle: half way through, half a quarter turn.
      const states = (target: Diagram.DragTarget<Hand>) =>
        Effect.gen(function*() {
          if (target.move === undefined) return undefined
          const played = yield* target.move({ turn: 0 }, { turn: 90 })
          const at = (ms: number) => Effect.map(played.at(ms), (hand) => Number.round(hand.turn, 6))
          return { ms: Duration.toMillis(played.duration), turns: [yield* at(0), yield* at(150), yield* at(300)] }
        })
      const ANSWER = { ms: 300, turns: [0, 45, 90] }
      const target = DragTarget.make(MovingHand)
      expect(yield* states(target)).toEqual(ANSWER)
      // The actor plays the same change the same way: half way through, the same half a quarter turn.
      const line = yield* Script.plan(
        Script.make([Script.at(300, Script.Patched.make({ patch: [{ op: "replace", path: "/turn", value: 90 }] }))]),
        Actor.make(MovingHand),
        { turn: 0 }
      )
      expect(Number.round((yield* line.at(150)).turn, 6)).toBe(45)
      // Broken: a move that cuts to the end at once.
      const cut: Diagram.DragTarget<Hand> = {
        ...target,
        move: (_, to) => Effect.succeed({ duration: Duration.millis(300), at: () => Effect.succeed(to) })
      }
      expect(yield* states(cut)).not.toEqual(ANSWER)
      // A type with no manner has no move of its own (a board cross-fades its drawings) and no join.
      expect(DragTarget.make(PlainHand).move).toBeUndefined()
      const { scene } = yield* Diagram.draw(PlainHand, { turn: 0 })
      const hand = { collection: "hands", id: "tip" }
      expect(DragTarget.generate(PlainHand, { turn: 0 }, scene, hand).join).toBeUndefined()
      expect(DragTarget.generate(MovingHand, { turn: 0 }, scene, hand).join).toBeDefined()
    }))

  it.effect("a between on a character blends by its join; on a plain type it mixes marks", () =>
    Effect.gen(function*() {
      // Pressed at the hand turned back a quarter, dragged half way between the tips at no turn and a quarter turn.
      const start: Hand = { turn: -90 }
      const halfWay = { x: (tipAt(0).x + tipAt(90).x) / 2, y: (tipAt(0).y + tipAt(90).y) / 2 }
      // The pointer rests at the end for 8 samples (128 ms, past `admitMs`), so a render landed there has faded in.
      const dragged = (target: Diagram.DragTarget<Hand>, to: Scene.Point) =>
        Effect.gen(function*() {
          const { scene } = yield* Diagram.draw(PlainHand, start)
          const path = [...walk(tipAt(-90), to), ...Array.replicate(to, 8)]
          const previews = yield* Stream.runCollect(Drag.play(target, start, scene, "hands/tip", path))
          const last = Option.getOrUndefined(Array.last(Array.fromIterable(previews)))
          const landed = Option.flatMap(
            Option.fromUndefinedOr(last?.choice),
            Option.flatMap((c) => target.apply(start, c))
          )
          return { tip: last === undefined ? undefined : tipOf(last.scene), turn: Option.map(landed, (h) => h.turn) }
        })
      // The character: the state half way is drawn, its tip on the dial at 45°, and a drop lands there.
      const joined = yield* dragged(DragTarget.make(MovingHand), halfWay)
      expect(near(joined.tip, tipAt(45))).toBe(true)
      expect(Option.map(joined.turn, Number.round(6))).toEqual(Option.some(45))
      // Broken: a join that takes the heaviest state instead of mixing them, so the tip is at no turn or a quarter.
      const diff = Patch.diff(MovingHand)
      const heaviest: Diagram.Join<Hand> = (from, weighted) => {
        const none: readonly [Hand, number] = [from, -Infinity]
        const [top] = Array.reduce(weighted, none, (best, next) => (next[1] > best[1] ? next : best))
        return { key: "heaviest", gesture: "custom", label: "Heaviest", patch: diff(from, top), layout: [] }
      }
      const bad = DragTarget.make(MovingHand, {
        drag: () => Drag.between([Drag.fixed(turned(0)), Drag.fixed(turned(90))], { join: heaviest })
      })
      expect(near((yield* dragged(bad, halfWay)).tip, tipAt(45))).toBe(false)
      // The plain type: the marks mixed, so the tip is half way along the chord; a drop nearer no turn lands there.
      const mixed = yield* dragged(DragTarget.make(PlainHand), halfWay)
      expect(near(mixed.tip, halfWay)).toBe(true)
      const nearer = yield* dragged(DragTarget.make(PlainHand), { x: halfWay.x + 5, y: halfWay.y - 5 })
      expect(nearer.turn).toEqual(Option.some(0))
    }))

  it.effect("targetOf reads a held line under the key its moved end gives it, and fails where the state refuses", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Flowchart, model, { width: 480 })
      const target = DragTarget.make(Flowchart)
      const toB: Diagram.Choice = {
        key: "end:from:nodes/b",
        gesture: "end",
        label: "Connect a->c from B",
        patch: [{ op: "replace", path: "/edges/a->c/from", value: "b" }],
        layout: []
      }
      // Pressed at the line's from end: once drawn from b, the line is `b->c`, and the grabbed end is its first point.
      const line = Drag.mainMarks(scene).get("edges/a->c")
      const from = isPath(line) ? line.outline.contours[0]?.points : undefined
      const at = { x: from?.[0] ?? 0, y: from?.[1] ?? 0 }
      const next = Option.getOrThrow(target.apply(model, toB))
      const drawn = Drag.mainMarks(yield* target.render(next, scene)).get("edges/b->c")
      const moved = isPath(drawn) ? drawn.outline.contours[0]?.points : undefined
      const ANSWER = Result.succeed({ x: moved?.[0] ?? NaN, y: moved?.[1] ?? NaN })
      const read = (on: Diagram.DragTarget<Model>) =>
        Effect.result(Drag.targetOf(on, model, scene, "edges/a->c", at, toB))
      expect(yield* read(target)).toEqual(ANSWER)
      // Broken: the held line keeps its old key, which the state no longer draws.
      expect(yield* read({ ...target, heldAfter: (part) => part })).not.toEqual(ANSWER)
      // A choice the model refuses (a line from a node there is none of) is unreachable, in the choice's words.
      const nowhere: Diagram.Choice = {
        ...toB,
        label: "Connect a->c from Nowhere",
        patch: [{ op: "replace", path: "/edges/x->y/from", value: "b" }]
      }
      const refused = yield* Effect.flip(Drag.targetOf(target, model, scene, "edges/a->c", at, nowhere))
      expect(refused.reason).toBe("The state refuses Connect a->c from Nowhere.")
    }))

  it.effect("play answers each point of a path once every render behind it has landed", () =>
    Effect.gen(function*() {
      const { scene } = yield* Diagram.draw(Flowchart, model, { width: 480 })
      const target = DragTarget.make(Flowchart)
      const c = boxOf(scene, "nodes/c")
      const b = boxOf(scene, "nodes/b")
      const path = walk({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, { x: c.x + c.width / 2, y: c.y + 4 })
      type Replay = (
        path: ReadonlyArray<Scene.Point>
      ) => Stream.Stream<Drag.Preview<Diagram.Choice>, never, Text.TextMetrics>
      const read = (replay: Replay) =>
        Effect.map(Stream.runCollect(replay(path)), (all) => {
          const previews = Array.fromIterable(all)
          return {
            count: previews.length,
            pointers: Array.map(previews, (p) => p.pointer),
            answered: Array.every(previews, (p, i) => p.pointerSeq === i && p.settled),
            first: Option.map(previews[0]?.choice ?? Option.none(), (choice) => choice.key),
            last: Option.map(Option.flatMap(Array.last(previews), (p) => p.choice), (choice) => choice.label)
          }
        })
      const ANSWER = {
        count: path.length,
        pointers: path,
        answered: true,
        first: Option.none(),
        last: Option.some("Move B to the rank of C, before C")
      }
      const real: Replay = (points) => Drag.play(target, model, scene, "nodes/b", points)
      expect(yield* read(real)).toEqual(ANSWER)
      // Broken: each preview read as soon as its move is offered, without waiting for the actor or its renders.
      const hasty: Replay = (points) =>
        Stream.unwrap(Effect.gen(function*() {
          const [first = { x: 0, y: 0 }] = points
          const session = yield* Drag.start(target, {
            state: model,
            scene,
            part: "nodes/b",
            pointer: Drag.sample(first, 0, 0)
          })
          const moved = (p: Scene.Point, i: number) => session.move(Drag.sample(p, i, i * 16))
          return Stream.mapEffect(
            Stream.fromIterable(points),
            (p, i) => (i === 0 ? session.latest : Effect.andThen(moved(p, i), session.latest))
          )
        }))
      expect(yield* read(hasty)).not.toEqual(ANSWER)
      // No path, no previews.
      expect(yield* Effect.map(Stream.runCollect(real([])), (all) => Array.fromIterable(all).length)).toBe(0)
    }))

  it.effect("solve puts a free engine's pin where the grabbed point should be", () =>
    Effect.gen(function*() {
      // Drawn by the manual engine, a node moves by a pin of its middle, in the engine's frame, whose 0, 0 the
      // drawing puts 16 px in (its margin; it has no title). Grabbed a quarter in from its top left corner, the grabbed
      // point is a quarter of its size up and left of its middle: to put it at (300, 200) on the scene, the pin's
      // numbers are (300, 200) plus a quarter of its width and height, less 16 each.
      const free: Model = { ...model, layout: { engine: "manual" } }
      const { scene } = yield* Diagram.draw(Flowchart, free, { width: 480 })
      expect(scene.engine).toBe("manual")
      const box = boxOf(scene, "nodes/a")
      const press: Drag.Press = {
        at: { x: box.x + box.width / 4, y: box.y + box.height / 4 },
        grab: { _tag: "Body", u: 0.25, v: 0.25 }
      }
      const ANSWER = Array.map([300 + box.width / 4 - 16, 200 + box.height / 4 - 16], Number.round(3))
      const numbers = (generate: (press: Drag.Press) => Diagram.Generated<Model>) =>
        Effect.gen(function*() {
          const pin = generate(press).move
          if (pin === undefined) return undefined
          return Array.map(yield* Drag.solve(pin, { x: 300, y: 200 }), Number.round(3))
        })
      const real = (p: Drag.Press) => DragTarget.generate(Flowchart, free, scene, a, p)
      expect(yield* numbers(real)).toEqual(ANSWER)
      // Broken: the press dropped, so the pin puts the middle where the grabbed point should be.
      const dropped = () => DragTarget.generate(Flowchart, free, scene, a)
      expect(yield* numbers(dropped)).not.toEqual(ANSWER)
    }))
})
