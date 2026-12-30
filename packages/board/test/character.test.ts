/**
 * A type whose drags move by its own hand (`Diagram.DragTarget.move`): a switch of the drag's state, a drop and the way home
 * play as that move, from the state on screen, and not as a cross-fade of two drawings.
 *
 * Worked on a knob, a 10 by 10 box about (value, 50) on a track of 300 by 100, that a hand puts at 50, 150 or 250. Its move
 * takes 160 ms at an even pace, so from 50 to 150 it stands 10 px further each frame of 16 ms: 50, 60, 70 …, 140, then 150.
 * `moves` keeps each move the board asked for.
 */
import * as Board from "@effect-diagram/board/Board"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Preferences from "@effect-diagram/motion/Preferences"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import { run } from "./changes.ts"
import { handOn } from "./hand.ts"

const Knob = Schema.Struct({ value: Schema.Finite, name: Schema.optional(Schema.String) })
type Knob = typeof Knob.Type
const at = (value: number): Scene.Point => ({ x: value, y: 50 })

const put = (value: number): Diagram.Choice => ({
  key: `at ${value}`,
  gesture: "custom",
  label: `at ${value}`,
  patch: [{ op: "replace", path: "/value", value }],
  layout: []
})
const KnobType = Knob.pipe(Diagram.make({
  name: "knob",
  drawing: ({ value }: Knob) =>
    Effect.succeed({
      ...Scene.empty(300, 100),
      marks: [{
        _tag: "Rect",
        id: "knobs/k",
        part: "knobs/k",
        role: "node",
        x: value - 5,
        y: 45,
        width: 10,
        height: 10
      }]
    }),
  guide: { use: "One value.", avoid: "Anything else.", example: { value: 50 } }
}))

const stops: Diagram.Override<Knob> = () =>
  Drag.closest(Array.map([50, 150, 250], (value) => Drag.fixed(put(value), { guess: at(value) })))
/** The value wherever the hand is. */
const slide: Diagram.Override<Knob> = () =>
  Drag.vary({ params: [50], action: ([value = 0]) => put(value), guess: ([value = 0]) => at(value) })

/** Where the knob is drawn, to a tenth of a px. */
const valueIn = (scene: Scene.Scene) => {
  const box = Scene.bounds(Scene.ofPart(scene, "knobs/k"))
  return Number.round(box.x + box.width / 2, 1)
}

interface Way {
  readonly drag?: Diagram.Override<Knob>
  readonly length?: Duration.Duration
  /** Broken: the type has no way from here to there after all. */
  readonly lost?: boolean
  readonly options?: Board.Options<Knob>
}

/** The knob's board, its changes played, and a hand on it; `since` is where the knob stood on each frame since last asked. */
const knob = ({ drag = stops, length = Duration.millis(160), lost = false, options }: Way = {}) =>
  Effect.gen(function*() {
    const moves: Array<readonly [number, number]> = []
    const target: Diagram.DragTarget<Knob> = {
      ...DragTarget.make(KnobType, { drag }),
      move: (from, to) =>
        Effect.suspend(() => {
          moves.push([Number.round(from.value, 1), to.value])
          if (lost) return Effect.die("no way there")
          return Effect.succeed({
            duration: length,
            at: (time) =>
              Effect.succeed({ value: from.value + ((to.value - from.value) * Duration.toMillis(time)) / 160 })
          })
        })
    }
    const hand = yield* handOn(KnobType, { value: 50 }, { animate: true, target, ...options })
    let seen = 0
    const since = Effect.map(hand.frames, (all) => {
      const fresh = Array.map(Array.drop(all, seen), valueIn)
      seen = all.length
      return fresh
    })
    /** So many frames of the clock. */
    const run = (n: number) => Effect.repeat(hand.after(16), { times: n - 1 })
    /** The knob taken where it stands, and carried to `value`. */
    const take = (value: number) =>
      Effect.gen(function*() {
        yield* hand.down(at(50))
        yield* hand.move(at(56))
        yield* since
        yield* hand.move(at(value))
      })
    return { ...hand, moves, since, run, take }
  })

describe("a character's drag", () => {
  it.effect("plays a switch as its move, from where it is to the place shown", () =>
    run(Effect.gen(function*() {
      const k = yield* knob()
      yield* k.take(150)
      yield* k.run(12)
      expect(yield* k.since).toEqual([50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150])
      expect(k.moves).toEqual([[50, 150]])
      // The same place under a hand that moves on is no switch.
      yield* k.move(at(152))
      expect([yield* k.since, k.moves.length]).toEqual([[150], 1])
    })))

  it.effect("switched half way goes on from where the knob is, not from a place it never reached", () =>
    run(Effect.gen(function*() {
      const k = yield* knob()
      yield* k.take(150)
      yield* k.run(3)
      // At 80 after 48 ms; a hand that moves on within the place leaves the move to play.
      yield* k.move(at(148))
      expect(yield* k.since).toEqual([50, 60, 70, 80])
      yield* k.move(at(250))
      expect(k.moves).toEqual([[50, 150], [80, 250]])
      yield* k.run(8)
      // 170 px in 160 ms: half way, at 80 ms, it stands at 165.
      expect((yield* k.since)[5]).toBe(165)
      yield* k.run(4)
      expect((yield* k.since).at(-1)).toBe(250)
    })))

  it.effect("dropped half way moves on from there to where it landed", () =>
    run(Effect.gen(function*() {
      const k = yield* knob()
      yield* k.take(150)
      yield* k.run(3)
      yield* k.since
      yield* k.up(at(150))
      expect((yield* k.state).model).toEqual({ value: 150 })
      expect(k.moves).toEqual([[50, 150], [80, 150]])
      yield* k.run(12)
      const seen = yield* k.since
      // 70 px in 160 ms: 7 px a frame.
      expect([Array.take(seen, 3), seen.at(-1), seen.length]).toEqual([[80, 87, 94], 150, 11])
    })))

  const homes: ReadonlyArray<
    readonly [string, Way, (k: Effect.Success<ReturnType<typeof knob>>) => Effect.Effect<void>]
  > = [
    ["let go of by Escape", {}, (k) => k.key("Escape")],
    ["taken from the hand by the browser", {}, (k) => k.cancel],
    ["refused by the page as it is dropped", {
      options: { accept: () => Effect.succeed(Board.rejected("stay")) }
    }, (k) => k.up(at(150))]
  ]
  for (const [says, way, ends] of homes) {
    it.effect(`${says}, moves home from where it is`, () =>
      run(Effect.gen(function*() {
        const k = yield* knob(way)
        yield* k.take(150)
        yield* k.run(12)
        yield* k.since
        yield* ends(k)
        expect(k.moves).toEqual([[50, 150], [150, 50]])
        yield* k.run(12)
        expect(yield* k.since).toEqual([150, 140, 130, 120, 110, 100, 90, 80, 70, 60, 50])
        expect((yield* k.state).version).toBe(0)
      })))
  }

  it.effect("that follows the hand shows each place at once, with no move", () =>
    run(Effect.gen(function*() {
      const k = yield* knob({ drag: slide })
      yield* k.take(120)
      yield* k.move(at(90))
      // Each place is drawn as guessed, then as the type draws it.
      expect([Array.dedupeAdjacent(yield* k.since), k.moves]).toEqual([[120, 90], []])
      yield* k.up(at(90))
      expect((yield* k.state).model.value).toBeCloseTo(90, 6)
      yield* k.run(14)
      expect(Array.dedupe(yield* k.since)).toEqual([90])
      expect(k.moves).toEqual([])
    })))

  // A plain type's part is at the hand's place from the first frame of a switch: that is how the two are told apart.
  const plain: ReadonlyArray<readonly [string, Way, number]> = [
    ["its move takes no time", { length: Duration.zero }, 1],
    ["its move never ends", { length: Duration.infinity }, 1],
    ["it has no way there", { lost: true }, 1],
    ["the board plays nothing", { options: { animate: false } }, 0]
  ]
  for (const [says, way, asked] of plain) {
    it.effect(`where ${says}, is shown as a plain type is`, () =>
      run(Effect.gen(function*() {
        const k = yield* knob(way)
        yield* k.take(150)
        yield* k.run(12)
        expect(Array.dedupe(yield* k.since)).toEqual([150])
        expect(k.moves.length).toBe(asked)
        yield* k.up(at(150))
        expect((yield* k.state).model).toEqual({ value: 150 })
      })))
  }

  it.effect("for a reader who asks for less motion makes no move", () =>
    run(Effect.gen(function*() {
      const k = yield* knob().pipe(Effect.provide(Preferences.layerStatic(true)))
      yield* k.take(150)
      yield* k.run(12)
      expect((yield* k.since).at(-1)).toBe(150)
      yield* k.key("Escape")
      yield* k.run(16)
      expect([(yield* k.since).at(-1), k.moves]).toEqual([50, []])
    })))

  it.effect("begun while a change plays goes on from the picture on screen to its own", () =>
    run(Effect.gen(function*() {
      const k = yield* knob()
      yield* k.board.edit([{ op: "replace", path: "/value", value: 150 }])
      yield* k.run(6)
      const before = (yield* k.since).at(-1) ?? 0
      expect(before > 50 && before < 150).toBe(true)
      yield* k.down(at(150))
      yield* k.move(at(156))
      // The change under way ended there: the hand holds the knob where its place is, and no move was asked.
      yield* k.run(12)
      expect([Array.dedupe(yield* k.since), k.moves]).toEqual([[150], []])
    })))
})
