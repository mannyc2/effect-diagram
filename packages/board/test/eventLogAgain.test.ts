/**
 * A board that syncs a second time (`effect-diagram/Board/EventLog`, spec 07 §2.3) hears what others write, whatever
 * became of the edits it made under its first sync: one the log refused, and one that went to another document. No
 * event of the second sync's document tells of either, so a sync that waits for theirs never moves the board again.
 *
 * On the kanban of `two-boards.ts`: board a renames card a, and board b renames card c.
 */
import * as Board from "@effect-diagram/board/Board"
import * as BoardEventLog from "@effect-diagram/board/EventLog"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { measured } from "./fixtures.ts"
import * as Kanban from "./kanban.ts"
import { initial } from "./two-boards.ts"

const identity = Layer.succeed(
  EventLog.Identity,
  EventLog.Identity.of({ publicKey: "test", privateKey: Redacted.make(new Uint8Array(32)) })
)

/** A log whose journal refuses every write while `disk` is refusing, as a full disk does, and reads while `unread`. */
const logOn = (disk: { refusing: boolean; unread?: boolean }) => {
  const journal = Effect.map(EventJournal.makeMemory, (memory) =>
    EventJournal.EventJournal.of({
      ...memory,
      entries: Effect.suspend(() =>
        disk.unread === true
          ? Effect.fail(new EventJournal.EventJournalError({ method: "entries", cause: "unread" }))
          : memory.entries
      ),
      writeMany: (options) =>
        disk.refusing
          ? Effect.fail(new EventJournal.EventJournalError({ method: "writeMany", cause: "refused" }))
          : memory.writeMany(options)
    }))
  const log = BoardEventLog.layer.pipe(
    Layer.provideMerge(EventLog.layerEventLog),
    Layer.provide(Layer.effect(EventJournal.EventJournal, journal)),
    Layer.provide(identity)
  )
  return Layer.merge(log, measured)
}

const made = (replica: string) => Board.makeRecorded(Kanban.Kanban)(initial, { animate: false, replica })

const named = (id: string, name: string) => (model: Kanban.Kanban): Kanban.Kanban => ({
  ...model,
  cards: Array.map(model.cards, (c) => (c.id === id ? { ...c, name } : c))
})

const modelOf = (on: Board.Recorded<Kanban.Kanban>) => Effect.map(SubscriptionRef.get(on.board.state), (s) => s.model)

/** What a board shows once it shows `model`, or 2,000 turns on. */
const shown = (on: Board.Recorded<Kanban.Kanban>, model: Kanban.Kanban) =>
  Effect.gen(function*() {
    for (let turn = 0; turn < 2_000 && !Equal.equals(yield* modelOf(on), model); turn++) yield* Effect.yieldNow
    return yield* modelOf(on)
  })

/** `initial` once card c has b's name for it. */
const sea = named("c", "Sea")(initial)

describe("Board/EventLog, a board's second sync", () => {
  it.effect("after one in which the log refused an edit, it hears the others' edits", () => {
    const disk = { refusing: false }
    return Effect.gen(function*() {
      const a = yield* made("a")
      const b = yield* made("b")
      yield* Effect.scoped(Effect.gen(function*() {
        yield* BoardEventLog.sync(a.board, { documentId: "one" })
        disk.refusing = true
        yield* a.board.update(named("a", "Lost"))
        // The log refused it, so the board takes it back.
        expect(yield* shown(a, initial)).toEqual(initial)
      }))
      disk.refusing = false
      yield* BoardEventLog.sync(b.board, { documentId: "one" })
      yield* BoardEventLog.sync(a.board, { documentId: "one" })
      yield* b.board.update(named("c", "Sea"))
      expect(yield* shown(a, sea)).toEqual(sea)
    }).pipe(Effect.scoped, Effect.provide(logOn(disk)))
  })

  it.effect("of another document than its first, it shows that document and hears its edits", () =>
    Effect.gen(function*() {
      const a = yield* made("a")
      const b = yield* made("b")
      yield* Effect.scoped(Effect.gen(function*() {
        yield* BoardEventLog.sync(a.board, { documentId: "one" })
        yield* a.board.update(named("a", "One's"))
      }))
      yield* BoardEventLog.sync(b.board, { documentId: "two" })
      yield* BoardEventLog.sync(a.board, { documentId: "two" })
      yield* b.board.update(named("c", "Sea"))
      // The name a gave its card is the first document's, which keeps it.
      expect(yield* shown(a, sea)).toEqual(sea)
      expect((yield* BoardEventLog.events("one")).length).toBe(1)
    }).pipe(Effect.scoped, Effect.provide(logOn({ refusing: false }))))

  it.effect("of a log that can't be read as it starts, it keeps the edits the log has till it can", () => {
    const disk = { refusing: false, unread: false }
    return Effect.gen(function*() {
      const a = yield* made("a")
      const b = yield* made("b")
      yield* Effect.scoped(Effect.gen(function*() {
        yield* BoardEventLog.sync(a.board, { documentId: "one" })
        yield* a.board.update(named("a", "Kept"))
      }))
      yield* BoardEventLog.sync(b.board, { documentId: "one" })
      disk.unread = true
      yield* BoardEventLog.sync(a.board, { documentId: "one" })
      const kept = named("a", "Kept")(initial)
      expect(yield* modelOf(a)).toEqual(kept)
      disk.unread = false
      yield* b.board.update(named("c", "Sea"))
      expect(yield* shown(a, named("c", "Sea")(kept))).toEqual(named("c", "Sea")(kept))
    }).pipe(Effect.scoped, Effect.provide(logOn(disk)))
  })
})
