/**
 * A board reads its inputs in order, one at a time, and holds 256 it has not read: one more waits for room, and is
 * forgotten where it is interrupted as it waits. What the board itself puts there never waits: an input its page sends as it
 * answers a drop, a drag in hand taken on to a change. A store may be 256 changes behind in the same way.
 *
 * The board is held here in the page's answer to a drop, or in the page's announcer as a drag says its first words. On the
 * small kanban's example (`kanban.ts`) the card docs is at (128, 104) in Todo, and Done is 204 px to its right.
 */
import * as A11y from "@effect-diagram/board/A11y"
import * as Board from "@effect-diagram/board/Board"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { measured } from "./fixtures.ts"
import { handOn } from "./hand.ts"
import { Kanban } from "./kanban.ts"
import { until } from "./logs.ts"

const ROOM = 256
const docs: Scene.Point = { x: 128, y: 104 }
const inDone: Scene.Point = { x: 332, y: 104 }
const ground: Scene.Point = { x: 500, y: 300 }

const kanban = (options?: Board.Options<Kanban>) => handOn(Kanban, Kanban.guide.example, options)
type Kept = Board.Board<Kanban>

/** Turns enough for a fiber that can go on to end. */
const turns = Effect.repeat(Effect.yieldNow, { times: 200 })
const waits = <A, E>(fiber: Fiber.Fiber<A, E>) => Effect.map(turns, () => fiber.pollUnsafe() === undefined)

/** Another pointer's move, over nothing unless it says where: it holds nothing. */
const hovering = (seq: number, at = ground): Board.Input => ({
  _tag: "Move",
  sample: Drag.sample(at, seq, 0),
  pointer: 9
})
/** As many such moves as the board holds unread. */
const filling = (board: Kept, n = ROOM) =>
  Effect.forEach(Array.range(1, n), (i) => board.input(hovering(i)), { concurrency: 1, discard: true })

const gate = Effect.gen(function*() {
  const reached = yield* Deferred.make<void>()
  const opened = yield* Deferred.make<void>()
  return {
    hold: Effect.andThen(Deferred.succeed(reached, undefined), Deferred.await(opened)),
    reached: Deferred.await(reached),
    open: Deferred.succeed(opened, undefined)
  }
})

describe("a board busy with a drop", () => {
  /** The docs dropped in Done, the page not yet answering, and as many inputs in as the board holds. */
  const busy = Effect.gen(function*() {
    const answer = yield* gate
    const s = yield* kanban({ accept: () => Effect.as(answer.hold, Board.accepted) })
    yield* s.carry(docs, inDone)
    yield* s.board.input({ _tag: "Up", sample: Drag.sample(inDone, 100, 0), pointer: 1 })
    yield* answer.reached
    yield* filling(s.board)
    return { ...s, answer }
  })
  const column = (s: Board.State<Kanban>) => s.model.cards[0]?.column

  it.effect("keeps one input more waiting, and reads it in its turn", () =>
    Effect.gen(function*() {
      const { answer, board, settle, state } = yield* busy
      const last = yield* Effect.forkChild(board.input(hovering(ROOM + 1, inDone)))
      const settling = yield* Effect.forkChild(settle)
      expect([yield* waits(last), yield* waits(settling)]).toEqual([true, true])
      expect([column(yield* state), (yield* state).version]).toEqual(["todo", 0])
      yield* answer.open
      yield* Fiber.join(last)
      yield* Fiber.join(settling)
      const s = yield* state
      expect([column(s), s.version, s.interaction._tag]).toEqual(["done", 1, "Hover"])
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("forgets one interrupted as it waits, and still comes to rest", () =>
    Effect.gen(function*() {
      const { answer, board, settle, state } = yield* busy
      const last = yield* Effect.forkChild(board.input(hovering(ROOM + 1, inDone)))
      expect(yield* waits(last)).toBe(true)
      yield* Fiber.interrupt(last)
      yield* answer.open
      yield* settle
      const s = yield* state
      expect([column(s), s.version, s.interaction._tag]).toEqual(["done", 1, "Idle"])
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("takes all its page sends as it answers, past its room", () =>
    Effect.gen(function*() {
      const made = yield* Deferred.make<Kept>()
      const accept = () =>
        Deferred.await(made).pipe(
          Effect.flatMap((board) => Effect.andThen(filling(board, ROOM + 50), board.input(hovering(1_000, inDone)))),
          Effect.as(Board.accepted)
        )
      const s = yield* kanban({ accept })
      yield* Deferred.succeed(made, s.board)
      yield* s.carry(docs, inDone)
      yield* s.up(inDone)
      const { interaction, model } = yield* s.state
      expect([model.cards[0]?.column, interaction._tag]).toEqual(["done", "Hover"])
    }).pipe(Effect.scoped, Effect.provide(measured)))
})

describe("a change that lands under a drag", () => {
  it.effect("waits for no room, and the drag goes on from it", () =>
    Effect.gen(function*() {
      const words = yield* gate
      const announcer = A11y.Announcer.of({
        announce: (_, options) => (options?.key === "drag" ? words.hold : Effect.void)
      })
      const s = yield* Effect.provideService(kanban(), A11y.Announcer, announcer)
      const pointer = (_tag: "Down" | "Move" | "Up", at: Scene.Point, seq: number) =>
        s.board.input({ _tag, sample: Drag.sample(at, seq, 0), pointer: 1 })
      yield* pointer("Down", docs, 1)
      yield* pointer("Move", inDone, 2)
      yield* words.reached
      yield* filling(s.board)
      const past = yield* Effect.forkChild(s.board.input(hovering(ROOM + 1)))
      expect(yield* waits(past)).toBe(true)
      const patch: Patch.Patch = [{ op: "replace", path: "/cards/1/name", value: "Parse" }]
      const editing = yield* Effect.forkChild(s.board.edit(patch))
      expect(yield* waits(editing)).toBe(false)
      yield* words.open
      yield* s.settle
      expect([(yield* s.state).version, (yield* s.state).interaction._tag]).toEqual([1, "Dragging"])
      yield* pointer("Up", inDone, 3)
      yield* s.settle
      const { model, version } = yield* s.state
      expect([version, model.cards[0]?.column, model.cards[1]?.name]).toEqual([2, "done", "Parse"])
    }).pipe(Effect.scoped, Effect.provide(measured)))
})

describe("a store 256 changes behind", () => {
  it.effect("has every change once the board has closed, those that waited for room with them", () =>
    Effect.gen(function*() {
      const store = yield* gate
      const kept: Array<Patch.Patch> = []
      const service = Board.Persistence.of({
        append: (entry) => Effect.andThen(store.hold, Effect.sync(() => void kept.push(entry.patch))),
        entries: Stream.empty
      })
      const scope = yield* Scope.make()
      const { board, state } = yield* kanban().pipe(
        Effect.provideService(Board.Persistence, service),
        Scope.provide(scope)
      )
      const patches = Array.map(Array.range(1, ROOM + 3), (i): Patch.Patch => [
        { op: "add", path: "/title", value: `${i}` }
      ])
      const editing = yield* Effect.forkChild(
        Effect.forEach(patches, (patch) => board.edit(patch), { concurrency: 1, discard: true })
      )
      yield* until(Effect.map(state, (s) => s.version === ROOM), 50_000)
      expect([yield* waits(editing), (yield* state).version]).toEqual([true, ROOM])
      yield* store.open
      yield* Fiber.join(editing)
      yield* Scope.close(scope, Exit.void)
      expect(kept).toEqual(patches)
    }).pipe(Effect.provide(measured)))
})

describe("a board's readers", () => {
  it.effect("hear of what changes and nothing of a write that leaves all as it was", () =>
    Effect.gen(function*() {
      const { board, settle } = yield* kanban()
      const seen: Array<ReadonlyArray<string>> = []
      yield* Effect.forkScoped(
        Stream.runForEach(SubscriptionRef.changes(board.state), (s) => Effect.sync(() => void seen.push(s.selection))),
        { startImmediately: true }
      )
      for (const selection of [["cards/docs"], ["cards/docs"], ["cards/#1"], [], []]) {
        yield* board.select(selection)
        yield* settle
      }
      expect(seen).toEqual([[], ["cards/docs"], ["cards/#1"], []])
    }).pipe(Effect.scoped, Effect.provide(measured)))
})
