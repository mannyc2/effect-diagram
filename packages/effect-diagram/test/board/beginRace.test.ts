/**
 * A change that lands while a drag starts (`internal/board/input.ts`'s `begin`): `begin` reads the board's state,
 * starts the drag on it, and only then marks the hold dragging, made against that state's version. A change that lands
 * in between finds the hold not yet dragging, so its publish asks no rebase; once `begin` has marked the drag, its first
 * publish asks one (`due`), and the drag goes on from the document with the change in it: its preview shows the change
 * once the fresh render lands. A drag left on the document before the change shows the old.
 *
 * A change that lands earlier, while the part is pressed and before the move past the slop, is in the state `begin`
 * reads: the drag starts on it, made against its version, so no rebase is asked of it (the board's `decide` seam
 * counts the decisions asked). A drag stamped with the version of the press instead is rebased over a change its state
 * already holds: listed again where the change left the held part alone, and ended where a choice was shown, as every
 * choice reads the held part.
 *
 * The race needs the change to land while `begin` is mid-start, which no input can time. A clock gated as the kit's
 * `gate` is holds it there: the drag engine reads the clock once as it starts (`Drag.start`'s sample clock, before
 * `begin` marks the drag), and the clock the board is made with, once armed, holds the first read on the gate until the
 * test lets it go. The test arms it between the press and the move past the slop, lands the change while the gate
 * holds, and lets it go. It rejects a `begin` that stamps the drag with the document's version as it ends, not the
 * version of the state it started on: that drag is never rebased, and its preview keeps the column's old name.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing/text"
import { Kanban } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import * as Boards from "../../../board/src/internal/board/board.ts"
import * as Conflict from "../../../board/src/internal/board/conflict.ts"
import { isText } from "../tags.ts"
import { type Gate, gate, type Model, rename, retitle, within } from "./kit.ts"

/** Whether the board's pointer drags a part. */
const isDragging = /*#__PURE__*/ Data.taggedEnum<Board.Interaction>().$is("Dragging")

/** A clock that, once armed, holds the first read of its time on `held` until let go; every other read passes. */
const gatedClock = (base: Clock.Clock, held: Gate, armed: { on: boolean }): Clock.Clock => ({
  currentTimeMillisUnsafe: () => base.currentTimeMillisUnsafe(),
  currentTimeMillis: Effect.suspend(() => {
    if (!armed.on) return base.currentTimeMillis
    armed.on = false
    held.asked += 1
    return Effect.andThen(Deferred.succeed(held.entered, undefined), Deferred.await(held.release)).pipe(
      Effect.andThen(base.currentTimeMillis)
    )
  }),
  currentTimeNanosUnsafe: () => base.currentTimeNanosUnsafe(),
  currentTimeNanos: base.currentTimeNanos,
  monotonicTimeNanosUnsafe: () => base.monotonicTimeNanosUnsafe(),
  monotonicTimeNanos: base.monotonicTimeNanos,
  sleep: (duration) => base.sleep(duration)
})

/** The lines a scene draws for a mark. */
const linesOf = (scene: Scene.Scene, id: string): ReadonlyArray<string> =>
  Option.getOrElse(
    Option.map(Array.findFirst(scene.marks, (m) => m.id === id), (m) => (isText(m) ? m.lines : [])),
    () => []
  )

/** The middle of a part's main mark, where the hand presses it. */
const middleOf = (scene: Scene.Scene, part: string): Scene.Point => {
  const b = Scene.boundsOf(
    scene,
    Option.match(Option.fromUndefinedOr(Drag.mainMarks(scene).get(part)), {
      onNone: () => [],
      onSome: (m) => [m.id]
    })
  )
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

describe("a change that lands while a drag starts", () => {
  it.effect("is rebased onto the drag once it has started: the drag's preview shows it", () =>
    Effect.gen(function*() {
      const base = yield* Clock.clockWith(Effect.succeed)
      const held = yield* gate
      const armed = { on: false }
      const tested = yield* Board.makeRecorded(Kanban)(Kanban.guide.example, { animate: false }).pipe(
        Effect.provideService(Clock.Clock, gatedClock(base, held, armed))
      )
      const state = SubscriptionRef.get(tested.board.state)
      const s = yield* state
      // The card docs, in the column Todo: the drag holds it while the column is renamed.
      const at = Board.toScreen(s, middleOf(s.scene, "cards/docs"))
      const pointer = (tag: "Down" | "Move", dx: number, seq: number) =>
        tested.board.input({ _tag: tag, sample: Drag.sample({ x: at.x + dx, y: at.y + dx }, seq, 0), pointer: 1 })
      yield* pointer("Down", 0, 1)
      yield* tested.settle
      armed.on = true
      yield* pointer("Move", 24, 2)
      // The engine reads the clock as the drag starts, before `begin` marks it dragging.
      expect(yield* within(Deferred.await(held.entered))).toBe(true)
      expect((yield* state).interaction._tag).toBe("Idle")
      expect(yield* within(tested.board.edit(rename("Backlog")))).toBe(true)
      yield* Deferred.succeed(held.release, undefined)
      yield* tested.settle
      // The rebase keeps the shown preview until the fresh render lands, reflowing over 150 ms at least (spec 04 §3.2).
      yield* TestClock.adjust(1000)
      yield* tested.settle
      const after = yield* state
      expect([held.asked, after.version, linesOf(after.scene, "columns/todo")]).toEqual([1, 1, ["Backlog"]])
      if (!isDragging(after.interaction)) return expect.fail(`the drag is ${after.interaction._tag}`)
      expect(linesOf(after.interaction.preview.scene, "columns/todo")).toEqual(["Backlog"])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("is in the drag when it lands while the part is pressed: the drag starts on it and asks no rebase", () =>
    Effect.gen(function*() {
      const asked: Array<string> = []
      const counted: Conflict.Rule = (seen) => {
        const decision = Conflict.decide(seen)
        asked.push(decision._tag)
        return decision
      }
      const options: Board.Options<Model> = { animate: false }
      const tested = yield* Boards.makeRecorded(Kanban, Kanban.guide.example, options, { decide: counted })
      const state = SubscriptionRef.get(tested.board.state)
      const s = yield* state
      const at = Board.toScreen(s, middleOf(s.scene, "cards/docs"))
      const pointer = (tag: "Down" | "Move", dx: number, seq: number) =>
        tested.board.input({ _tag: tag, sample: Drag.sample({ x: at.x + dx, y: at.y + dx }, seq, 0), pointer: 1 })
      yield* pointer("Down", 0, 1)
      yield* tested.settle
      // The held card retitled while it is pressed, before the move past the slop starts its drag.
      expect(yield* within(tested.board.edit(retitle("Write the docs again")))).toBe(true)
      yield* tested.settle
      yield* pointer("Move", 24, 2)
      yield* tested.settle
      yield* TestClock.adjust(1000)
      yield* tested.settle
      const after = yield* state
      expect([after.version, after.interaction._tag, asked]).toEqual([1, "Dragging", []])
    }).pipe(Effect.provide(Testing.fixedText())))
})
