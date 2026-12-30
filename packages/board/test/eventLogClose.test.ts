/**
 * A synced board's edits made just before its scope closes (`effect-diagram/Board/EventLog`, spec 07 §2.3). A commit
 * reaches the log after the edit returns: the board offers its entry to an outbox, and a fiber of the board's appends
 * it to the store. A sync that ended let its replica go at once, so the board's close, which appends what is left,
 * found the replica bound to no document and held the entries for a sync that never came: the log had none of them.
 *
 * The kanban of `two-boards.ts`, renamed twice by board a: card a to "Draft the spec, twice", then card d to
 * "Ship v2". Under the TestClock every time is 0 ms, so the two commits are at counts 1 and 2 on replica a: the log
 * holds a1 then a2, each one `replace` of its card's name, the card named by its id; and a board made later from the
 * same start, on the same journal, replays both and shows both names.
 */
import * as Board from "@effect-diagram/board/Board"
import * as BoardEventLog from "@effect-diagram/board/EventLog"
import * as Ordered from "@effect-diagram/doc/Order"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { measured } from "./fixtures.ts"
import * as Kanban from "./kanban.ts"
import { initial } from "./two-boards.ts"

const DOCUMENT = "kanban"

const identity = Layer.succeed(
  EventLog.Identity,
  EventLog.Identity.of({ publicKey: "test", privateKey: Redacted.make(new Uint8Array(32)) })
)

/** The boards' store and its event log, over a journal. */
const logOver = (journal: EventJournal.EventJournal["Service"]) =>
  BoardEventLog.layer.pipe(
    Layer.provideMerge(EventLog.layerEventLog),
    Layer.provide(Layer.succeed(EventJournal.EventJournal, journal)),
    Layer.provide(identity)
  )

/** A log of its own for each test that provides it: a new journal in memory, with the text measure the boards ask for. */
const inMemory = Layer.merge(Layer.unwrap(Effect.map(EventJournal.makeMemory, logOver)), measured)

const made = (replica: string) => Board.makeRecorded(Kanban.Kanban)(initial, { animate: false, replica })

const named = (id: string, name: string) => (model: Kanban.Kanban): Kanban.Kanban => ({
  ...model,
  cards: Array.map(model.cards, (c) => (c.id === id ? { ...c, name } : c))
})

const EDITS = [named("a", "Draft the spec, twice"), named("d", "Ship v2")] as const

const key = (s: string): Ordered.OrderKey => Ordered.OrderKey.make(s)

/** `initial` with the two names, by hand: every other field as it was. */
const renamed: Kanban.Kanban = {
  columns: [{ id: "todo", name: "Todo" }, { id: "doing", name: "Doing" }, { id: "done", name: "Done" }],
  cards: [
    { id: "a", name: "Draft the spec, twice", column: "todo", order: key("V") },
    { id: "b", name: "Review the spec", column: "todo", order: key("k") },
    { id: "e", name: "Plan the release", column: "todo", order: key("t") },
    { id: "c", name: "Write the code", column: "doing", order: key("V") },
    { id: "d", name: "Ship v2", column: "done", order: key("V") }
  ]
}

/**
 * The two events, by hand: each at its count on replica a, 0 ms on the TestClock, by the user (an edit given no author
 * is the user's, `Board.Author`).
 */
const LOGGED = [
  { time: "a1@0", patch: [{ op: "replace", path: "/cards/a/name", value: "Draft the spec, twice" }], by: "user" },
  { time: "a2@0", patch: [{ op: "replace", path: "/cards/d/name", value: "Ship v2" }], by: "user" }
]

const logged = Effect.map(BoardEventLog.events(DOCUMENT), (events) =>
  Array.map(events, (e) => ({
    time: `${e.payload.hlc.replicaId}${e.payload.hlc.logical}@${e.payload.hlc.wallMs}`,
    patch: "patch" in e.payload ? e.payload.patch : undefined,
    by: "by" in e.payload ? e.payload.by : undefined
  })))

/** A session: board a made and synced, renamed twice, and its scope closed straight after the second edit returns. */
const session = Effect.gen(function*() {
  const a = yield* made("a")
  yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
  for (const edit of EDITS) yield* a.board.update(edit)
}).pipe(Effect.scoped)

/** A later session: board b made from the same start and synced, and what it shows once it has caught up. */
const reopened = Effect.gen(function*() {
  const b = yield* made("b")
  yield* BoardEventLog.sync(b.board, { documentId: DOCUMENT })
  yield* b.settle
  return (yield* SubscriptionRef.get(b.board.state)).model
}).pipe(Effect.scoped)

/** Yields till `done` holds, at most 1000 turns. */
const turnsTill = (done: () => boolean) =>
  Effect.gen(function*() {
    for (let turn = 0; turn < 1000 && !done(); turn++) yield* Effect.yieldNow
  })

describe("Board/EventLog, a scope closed straight after an edit", () => {
  it.effect("the log holds both edits, in order, and a board opened later on the same log shows them", () =>
    Effect.gen(function*() {
      yield* session
      expect(yield* logged).toEqual(LOGGED)
      expect(yield* reopened).toEqual(renamed)
    }).pipe(Effect.provide(inMemory)))

  it.effect("so does the journal: a log built again over it holds both, and its board shows them", () =>
    Effect.gen(function*() {
      const journal = yield* EventJournal.makeMemory
      yield* Effect.provide(session, logOver(journal))
      expect(yield* Effect.provide(logged, logOver(journal))).toEqual(LOGGED)
      expect(yield* Effect.provide(reopened, logOver(journal))).toEqual(renamed)
    }).pipe(Effect.provide(measured)))

  /**
   * The sync alone ended, its board living on: the edits are written as its scope closes, not held for the next sync.
   */
  it.effect("a sync that ends while its board lives on writes the board's edits first", () =>
    Effect.gen(function*() {
      const a = yield* made("a")
      yield* Effect.scoped(Effect.gen(function*() {
        yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
        for (const edit of EDITS) yield* a.board.update(edit)
      }))
      expect(yield* logged).toEqual(LOGGED)
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  /**
   * The close waits for the log's writes and no longer: a journal that holds each write till `gate` opens. The
   * session is interrupted once both edits are made: the interrupt has not ended 1000 turns on, the journal one write
   * in (the first edit's); the gate opened, it ends, and the log holds both. No clock bounds the wait, so one that
   * never returns holds the close for good, as a store's append in flight holds a board's own close.
   */
  it.effect("an interrupt during a long write ends when the write does, both edits in the log", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const edited = yield* Deferred.make<void>()
      let writes = 0
      const memory = yield* EventJournal.makeMemory
      const slow = EventJournal.EventJournal.of({
        ...memory,
        writeMany: (options) =>
          Effect.andThen(
            Effect.andThen(Effect.sync(() => void (writes += 1)), Deferred.await(gate)),
            memory.writeMany(options)
          )
      })
      yield* Effect.gen(function*() {
        const open = yield* Effect.forkChild(Effect.scoped(Effect.gen(function*() {
          const a = yield* made("a")
          yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
          for (const edit of EDITS) yield* a.board.update(edit)
          yield* Deferred.succeed(edited, undefined)
          return yield* Effect.never
        })))
        yield* Deferred.await(edited)
        const closing = yield* Effect.forkChild(Fiber.interrupt(open))
        yield* turnsTill(() => closing.pollUnsafe() !== undefined)
        expect({ closed: closing.pollUnsafe() !== undefined, writes }).toEqual({ closed: false, writes: 1 })
        yield* Deferred.succeed(gate, undefined)
        yield* Fiber.join(closing)
        expect(yield* logged).toEqual(LOGGED)
      }).pipe(Effect.provide(logOver(slow)))
    }).pipe(Effect.provide(measured)))

  /**
   * The start of a sync, as its end: one begun straight after the edits returns with both in the log, and its board
   * caught up with what the log had, b's new name for card c.
   */
  it.effect("a sync begun straight after the edits has both in the log, and the board caught up, as it returns", () =>
    Effect.gen(function*() {
      const a = yield* made("a")
      const b = yield* made("b")
      yield* Effect.scoped(Effect.gen(function*() {
        yield* BoardEventLog.sync(b.board, { documentId: DOCUMENT })
        yield* b.board.update(named("c", "Sea"))
      }))
      for (const edit of EDITS) yield* a.board.update(edit)
      yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
      // b's edit is the log's first.
      expect(Array.drop(yield* logged, 1)).toEqual(LOGGED)
      expect((yield* SubscriptionRef.get(a.board.state)).model).toEqual(named("c", "Sea")(renamed))
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  /**
   * An interrupt of a sync that writes edits made before it: the store has both, held for it, and the sync is
   * interrupted as its first write waits. The next sync is given nothing to write, so what the first leaves out is in
   * no log for good.
   */
  it.effect("a sync interrupted as it writes the edits held for it ends once both are in the log", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const writing = yield* Deferred.make<void>()
      const memory = yield* EventJournal.makeMemory
      const slow = EventJournal.EventJournal.of({
        ...memory,
        writeMany: (options) =>
          Effect.andThen(
            Effect.andThen(Deferred.succeed(writing, undefined), Deferred.await(gate)),
            memory.writeMany(options)
          )
      })
      yield* Effect.gen(function*() {
        const a = yield* made("a")
        for (const edit of EDITS) yield* a.board.update(edit)
        const store = yield* Board.Persistence
        yield* Stream.runDrain(Stream.take(store.entries, EDITS.length))
        const syncing = yield* Effect.forkChild(Effect.scoped(BoardEventLog.sync(a.board, { documentId: DOCUMENT })))
        yield* Deferred.await(writing)
        const closing = yield* Effect.forkChild(Fiber.interrupt(syncing))
        yield* turnsTill(() => closing.pollUnsafe() !== undefined)
        yield* Deferred.succeed(gate, undefined)
        yield* Fiber.join(closing)
        yield* Effect.scoped(BoardEventLog.sync(a.board, { documentId: DOCUMENT }))
        expect(yield* logged).toEqual(LOGGED)
      }).pipe(Effect.scoped, Effect.provide(logOver(slow)))
    }).pipe(Effect.provide(measured)))

  /**
   * The plain store never lost them: the board's close appends what its fiber has not. A store that takes a turn for
   * each append, the board closed straight after the second edit: both are in it, in commit order.
   */
  it.effect("a board with a plain store appends both as it closes", () =>
    Effect.gen(function*() {
      const appended: Array<string> = []
      const store = Board.Persistence.of({
        append: (e) =>
          Effect.andThen(Effect.yieldNow, Effect.sync(() => void appended.push(`${e.hlc.replicaId}${e.hlc.logical}`))),
        entries: Stream.empty
      })
      yield* Effect.gen(function*() {
        const a = yield* made("a")
        for (const edit of EDITS) yield* a.board.update(edit)
      }).pipe(Effect.scoped, Effect.provideService(Board.Persistence, store))
      expect(appended).toEqual(["a1", "a2"])
    }).pipe(Effect.provide(measured)))
})
