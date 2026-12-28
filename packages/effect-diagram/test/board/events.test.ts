/**
 * What a board tells of its commits (contract C4's `events` and `Persistence`): the events stream tells every commit
 * once, in version order, contention or not, and the host's store keeps each one, in the same order, with its clock.
 * Each is published or offered in the commit's own transaction. Checked against `v2/p4-board`, whose commits went to a
 * bus no one read (land.ts:90) while the page's events, and the store's entries, were told after the commit, outside
 * it: two contending commits were then told out of order, and an interrupt after a commit lost its entry.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import type * as Patch from "effect-diagram/Patch"
import * as Testing from "effect-diagram/testing/text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Stream from "effect/Stream"
import type * as Boards from "../../../board/src/internal/board/board.ts"
import type { Commit } from "../../../board/src/internal/board/live.ts"
import {
  appendedAfter,
  edits,
  gate,
  holding,
  justAfter,
  made,
  MOVE,
  move,
  once,
  RENAME,
  rename,
  RETITLE,
  retitle,
  split,
  within
} from "./kit.ts"

/** Whether an event tells an edit. */
const isEdited = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Edited")
const which = (path: string | undefined) => (path === RENAME ? "A" : path === MOVE ? "B" : "?")

/**
 * A (renames the column Todo) and B (moves the card docs), made against the document now, both in the page's
 * `accept` at once; A let go first, B once A has landed or could not. B, finding A's version, is made again. The
 * edits a reader of `events` hears, by version and change, and the versions told in all, from the board's log.
 */
const contended = (seams: (bTold: Deferred.Deferred<void>) => Boards.Seams) =>
  Effect.gen(function*() {
    const a = yield* gate
    const b = yield* gate
    const bTold = yield* Deferred.make<void>()
    const { board, told } = yield* made({ accept: holding({ [RENAME]: a, [MOVE]: b }) }, seams(bTold))
    const heard = yield* Effect.forkChild(
      board.events.pipe(
        Stream.filter(isEdited),
        Stream.tap((e) => (e.patch[0]?.path === MOVE ? Deferred.succeed(bTold, undefined) : Effect.void)),
        Stream.take(2),
        Stream.runCollect
      ),
      { startImmediately: true }
    )
    const fa = yield* Effect.forkChild(board.edit(rename("Doing")), { startImmediately: true })
    const fb = yield* Effect.forkChild(board.edit(move("done")), { startImmediately: true })
    yield* Deferred.await(a.entered)
    yield* Deferred.await(b.entered)
    yield* Deferred.succeed(a.release, undefined)
    yield* within(Fiber.join(fa))
    yield* Deferred.succeed(b.release, undefined)
    yield* Fiber.join(fb)
    yield* Fiber.join(fa)
    return {
      heard: Array.map(yield* Fiber.join(heard), (e) => `${e.version} ${which(e.patch[0]?.path)}`),
      told: edits(yield* told)
    }
  }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

/** p4's order: a commit's event told after its transaction; A's waits there until B's is told. */
const toldAfter = (bTold: Deferred.Deferred<void>): Boards.Seams => ({
  commit: split((patch) => (patch[0]?.path === RENAME ? Deferred.await(bTold) : Effect.void))
})

describe("a board's events", () => {
  it.effect("tell every commit once, in version order, as two contend; told after the commit, they come out of order", () =>
    Effect.gen(function*() {
      // A lands at 1 while B is asked; B, made again on A's document, lands at 2.
      expect(yield* contended(() => ({}))).toEqual({ heard: ["1 A", "2 B"], told: [1, 2] })
      expect(yield* contended(toldAfter)).toEqual({ heard: ["2 B", "1 A"], told: [2, 1] })
    }))
})

/**
 * The store's entries, to the last one, after A (renames the column Todo) is interrupted where `plant` makes its commit
 * wait, a change that does not apply is refused, B (moves the card docs) lands, and the last one (names the card) too.
 */
const stored = (plant: (wait: Effect.Effect<void>) => Commit) =>
  Effect.gen(function*() {
    const persistence = yield* Board.Persistence
    yield* Effect.scoped(Effect.gen(function*() {
      const reached = yield* Deferred.make<void>()
      const { board } = yield* made({ replica: "r1" }, { commit: plant(once(reached)) })
      const change = yield* Effect.forkChild(board.edit(rename("Doing")), { startImmediately: true })
      yield* Deferred.await(reached)
      yield* Fiber.interrupt(change)
      yield* Effect.flip(board.edit([{ op: "replace", path: "/cards/nobody/column", value: "done" }]))
      yield* board.edit(move("done"))
      yield* board.edit(retitle("last"))
    }))
    return yield* Stream.runCollect(
      Stream.takeUntil(persistence.entries, (e) => e.patch[0]?.path === RETITLE)
    )
  }).pipe(Effect.provide([Board.layerPersistenceMemory, Testing.fixedText()]))

const entry = (logical: number, patch: Patch.Patch): Board.Entry => ({
  hlc: { wallMs: 0, logical, replicaId: "r1" },
  patch,
  target: "model",
  // `board.edit`'s author where none is given (2b9cc53d: an entry carries it).
  by: "user"
})

describe("a board's store", () => {
  it.effect("keeps each landed commit with its clock, in version order, one interrupted just after included", () =>
    Effect.gen(function*() {
      // The clock stands at 0 (a TestClock): each commit ticks the counter on. The refused change keeps nothing.
      expect(yield* stored(justAfter)).toEqual([
        entry(1, rename("Doing")),
        entry(2, move("done")),
        entry(3, retitle("last"))
      ])
      // p4 appended after the commit: the interrupted one's entry is lost.
      expect(yield* stored(appendedAfter)).toEqual([entry(2, move("done")), entry(3, retitle("last"))])
    }))
})
