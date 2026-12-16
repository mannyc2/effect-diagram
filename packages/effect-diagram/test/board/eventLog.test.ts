/**
 * `effect-diagram/Board/EventLog` (spec 07 §2.3) on the kanban scenario worked by hand (`../laws/kanbanSync.ts`): two
 * boards made under its store over one in-memory event log, each editing before either syncs, end at the hand-worked
 * model; the log holds nothing till a sync writes the edits held for it, then the four, in the order the boards' stores
 * wrote them, which its compaction puts in time order (a1, b1, a2, b2); and an edit and an undo made while both sync
 * reach the other board. Under the TestClock every time is 0 ms, so a time is its count and replica.
 */
import * as Ordered from "@effect-diagram/doc/Order"
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardEventLog from "effect-diagram/Board/EventLog"
import * as Testing from "effect-diagram/testing"
import * as Kanban from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { accept, expected, initial, scenario } from "../laws/kanbanSync.ts"

const DOCUMENT = "kanban"

const inMemory = EventLog.layerEventLog.pipe(
  Layer.provide(EventJournal.layerMemory),
  Layer.provide(
    Layer.succeed(
      EventLog.Identity,
      EventLog.Identity.of({ publicKey: "test", privateKey: Redacted.make(new Uint8Array(32)) })
    )
  )
)

/**
 * Whether the journal below refuses every write, as a full disk or a closed database would (`refusing`), or fails
 * each at its commit, once the log's handlers have run (`losing`), as a transaction that does not commit would.
 */
const disk = { refusing: false, losing: false }

const refusal = (cause: string) => new EventJournal.EventJournalError({ method: "writeMany", cause })

/**
 * `inMemory` over a journal that refuses every write while `refusing`, before any handler runs, and while `losing`
 * runs the handlers and then fails, keeping nothing (the memory journal keeps a write only when its effect succeeds).
 */
const refusable = EventLog.layerEventLog.pipe(
  Layer.provide(Layer.effect(
    EventJournal.EventJournal,
    Effect.map(EventJournal.makeMemory, (journal) =>
      EventJournal.EventJournal.of({
        ...journal,
        writeMany: (options) =>
          disk.refusing
            ? Effect.fail(refusal("refused"))
            : disk.losing
            ? journal.writeMany({
              entries: options.entries,
              effect: (written) => Effect.andThen(options.effect(written), Effect.fail(refusal("not committed")))
            })
            : journal.writeMany(options)
      }))
  )),
  Layer.provide(
    Layer.succeed(
      EventLog.Identity,
      EventLog.Identity.of({ publicKey: "test", privateKey: Redacted.make(new Uint8Array(32)) })
    )
  )
)

const made = (replica: string) =>
  Board.makeRecorded(Kanban.Kanban)(initial, { accept: (c) => Effect.succeed(accept(c)), animate: false, replica })
    .pipe(Effect.provide(BoardEventLog.layer))

/** Each event by its replica and count, as the log or a compaction holds them. */
const times = (events: ReadonlyArray<BoardEventLog.DiagramEvent>) =>
  Array.map(events, (e) => `${e.payload.hlc.replicaId}${e.payload.hlc.logical}`)

/** Waits, at most 200 turns, till both boards' models are `model`. */
const both = (a: Board.Recorded<Kanban.Model_>, b: Board.Recorded<Kanban.Model_>, model: Kanban.Model_) =>
  Effect.gen(function*() {
    const models = Effect.all([SubscriptionRef.get(a.board.state), SubscriptionRef.get(b.board.state)], {
      concurrency: 1
    })
    for (let turn = 0; turn < 200; turn++) {
      yield* Effect.andThen(a.settle, b.settle)
      const [sa, sb] = yield* models
      if (Equal.equals(sa.model, model) && Equal.equals(sb.model, model)) return
      yield* Effect.yieldNow
    }
  })

/** The two boards of the scenario, each with its edits made, neither synced. */
const edited = Effect.gen(function*() {
  const [a, b] = [yield* made("a"), yield* made("b")]
  for (const edit of scenario.edits[0]) yield* a.board.update(edit)
  for (const edit of scenario.edits[1]) yield* b.board.update(edit)
  return { a, b }
})

const indexOf = (model: Kanban.Model_, id: string): number =>
  Option.getOrElse(Array.findFirstIndex(model.cards, (c) => c.id === id), () => -1)

describe("Board/EventLog", () => {
  it.effect("two boards that edit at once end at the model replayed in time order, b's move refused", () =>
    Effect.gen(function*() {
      const { a, b } = yield* edited
      expect(yield* BoardEventLog.events(DOCUMENT)).toEqual([])
      yield* BoardEventLog.sync(b.board, { documentId: DOCUMENT })
      yield* a.board.pipe(BoardEventLog.sync({ documentId: DOCUMENT }))
      yield* both(a, b, expected)
      const [sa, sb] = [yield* SubscriptionRef.get(a.board.state), yield* SubscriptionRef.get(b.board.state)]
      expect(sa.model).toEqual(expected)
      expect(sb.model).toEqual(expected)
      const events = yield* BoardEventLog.events(DOCUMENT)
      expect(Array.sort(times(events), String.Order)).toEqual(["a1", "a2", "b1", "b2"])
      expect(times(BoardEventLog.compact(events))).toEqual(["a1", "b1", "a2", "b2"])
      // The pulls are no undo steps: each board's history holds its own two edits.
      expect([sa.canUndo, sb.canUndo]).toEqual([true, true])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(inMemory, Testing.fixedText()))))

  it.effect("an edit and an undo made while both sync reach the other board", () =>
    Effect.gen(function*() {
      const { a, b } = yield* edited
      yield* BoardEventLog.sync(b.board, { documentId: DOCUMENT })
      yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
      yield* both(a, b, expected)
      // e into Done after d (keys between V and the end: l).
      yield* a.board.update((m) => Kanban.move(m, indexOf(m, "e"), { column: "done", index: 1 }))
      const shipped: Kanban.Model_ = {
        ...expected,
        cards: Array.map(
          expected.cards,
          (c) => (c.id === "e" ? { ...c, column: "done", order: Ordered.OrderKey.make("l") } : c)
        )
      }
      yield* both(a, b, shipped)
      expect((yield* SubscriptionRef.get(b.board.state)).model).toEqual(shipped)
      // b's undo takes back its own last edit, the rename.
      yield* b.board.undo
      const unnamed: Kanban.Model_ = {
        ...shipped,
        cards: Array.map(shipped.cards, (c) => (c.id === "c" ? { ...c, name: "Write the code" } : c))
      }
      yield* both(a, b, unnamed)
      expect((yield* SubscriptionRef.get(a.board.state)).model).toEqual(unnamed)
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(inMemory, Testing.fixedText()))))

  /**
   * An agent's edit is asked of `accept` as the agent's on replay too: the event carries its author. Board a moves a
   * into Doing as `agent:bot`; then a syncs, and the replay asks its `accept` of that one event again. The authors a's
   * page is asked about, in order: the edit's, then the replay's, both `agent:bot` (the replay's was "user").
   */
  it.effect("a replay asks accept of an edit as its author", () =>
    Effect.gen(function*() {
      const asked: Array<Board.Author> = []
      const a = yield* Board.makeRecorded(Kanban.Kanban)(initial, {
        accept: (c) => Effect.sync(() => (asked.push(c.by), accept(c))),
        animate: false,
        replica: "a"
      }).pipe(Effect.provide(BoardEventLog.layer))
      const [first] = scenario.edits[0]
      if (first !== undefined) yield* a.board.update(first, { by: "agent:bot" })
      yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
      yield* a.settle
      expect(asked).toEqual(["agent:bot", "agent:bot"])
      expect(Array.map(yield* BoardEventLog.events(DOCUMENT), (e) => "by" in e.payload ? e.payload.by : undefined))
        .toEqual(["agent:bot"])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(inMemory, Testing.fixedText()))))

  /**
   * A write the log refuses reaches the board's sync: the board is told (`Refused`), and the edit is taken back, as
   * no replica has it; its pulls go on. a and b sync; the log refuses a's move of a into Doing, which a showed: a is
   * told it refused, and its pull takes the move back to `initial`. Then the log takes b's rename of c, which reaches
   * a: `initial` with c renamed. (Before, a's sync waited for the refused move's event forever: a kept the move and
   * never heard the rename.)
   */
  it.effect("a write the log refuses is told, taken back, and the pulls go on", () =>
    Effect.gen(function*() {
      const [a, b] = [yield* made("a"), yield* made("b")]
      yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
      yield* BoardEventLog.sync(b.board, { documentId: DOCUMENT })
      const [move, rename] = [scenario.edits[0][0], scenario.edits[1][1]]
      if (move === undefined || rename === undefined) return
      disk.refusing = true
      yield* a.board.update(move)
      yield* both(a, b, initial)
      disk.refusing = false
      yield* b.board.update(rename)
      const renamed: Kanban.Model_ = {
        ...initial,
        cards: Array.map(initial.cards, (c) => (c.id === "c" ? { ...c, name: "Write the code, again" } : c))
      }
      yield* both(a, b, renamed)
      expect((yield* SubscriptionRef.get(a.board.state)).model).toEqual(renamed)
      const told = Array.filter(yield* a.events, (e) => e._tag === "Refused")
      expect(Array.map(told, (e) => e._tag === "Refused" ? e.by : undefined)).toEqual(["user"])
      expect(times(yield* BoardEventLog.events(DOCUMENT))).toEqual(["b1"])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(refusable, Testing.fixedText()))))
  /**
   * The log runs an event's handler before its journal commits (m5-deferred): a write that fails at the commit was
   * heard by every sync on the log first. As above, but the journal fails once the handlers ran: a's move is in no
   * log, so a is told once, both boards are back at `initial` (b never keeps a move the log lacks), and b's rename
   * then reaches both; the log holds b's event alone, at the time b's clock reached hearing a's. (Before, both syncs kept the event they heard: a kept its move
   * and b pulled it in, with nothing in the log.)
   */
  it.effect("a write that fails at the journal's commit, after its handler ran, is taken back on every board", () =>
    Effect.gen(function*() {
      const [a, b] = [yield* made("a"), yield* made("b")]
      yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
      yield* BoardEventLog.sync(b.board, { documentId: DOCUMENT })
      const [move, rename] = [scenario.edits[0][0], scenario.edits[1][1]]
      if (move === undefined || rename === undefined) return expect.fail("the scenario has no move or rename")
      disk.losing = true
      yield* a.board.update(move)
      yield* both(a, b, initial)
      disk.losing = false
      const before = [yield* SubscriptionRef.get(a.board.state), yield* SubscriptionRef.get(b.board.state)]
      expect(Array.map(before, (s) => s.model)).toEqual([initial, initial])
      yield* b.board.update(rename)
      const renamed: Kanban.Model_ = {
        ...initial,
        cards: Array.map(initial.cards, (c) => (c.id === "c" ? { ...c, name: "Write the code, again" } : c))
      }
      yield* both(a, b, renamed)
      const after = [yield* SubscriptionRef.get(a.board.state), yield* SubscriptionRef.get(b.board.state)]
      expect(Array.map(after, (s) => s.model)).toEqual([renamed, renamed])
      const told = Array.filter(yield* a.events, (e) => e._tag === "Refused")
      expect(Array.map(told, (e) => e._tag === "Refused" ? e.by : undefined)).toEqual(["user"])
      // b's clock heard a's move (a1) before the write was lost: it stands at 2 (receive: max(0, 1) + 1), so the
      // rename is b3. A clock only moves forward; the lost event itself is in no log.
      expect(times(yield* BoardEventLog.events(DOCUMENT))).toEqual(["b3"])
    }).pipe(
      Effect.ensuring(Effect.sync(() => void (disk.losing = false))),
      Effect.scoped,
      Effect.provide(Layer.merge(refusable, Testing.fixedText()))
    ))

  /**
   * The setup's misuses on one log are defects of the sync that meets them: a board whose replica id another board's
   * sync took (here after that sync ended, as two boards both given replica a), and a board that starts from another
   * model than the document's first board (c, made with Ship v1 renamed). The first sync of each binds fine.
   */
  it.effect("a sync dies for a replica id another board took, and for a board that starts from another model", () =>
    Effect.gen(function*() {
      const defect = <A, E, R>(sync: Effect.Effect<A, E, R>) =>
        Effect.map(
          Effect.exit(Effect.scoped(sync)),
          (exit) => (Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "ok")
        )
      const [first, second] = [yield* made("a"), yield* made("a")]
      expect(yield* defect(BoardEventLog.sync(first.board, { documentId: DOCUMENT }))).toBe("ok")
      expect(yield* defect(BoardEventLog.sync(second.board, { documentId: DOCUMENT }))).toContain(
        "replica a is another board's: each board on one event log needs its own replica id"
      )
      const shipped: Kanban.Model_ = {
        ...initial,
        cards: Array.map(initial.cards, (c) => (c.id === "d" ? { ...c, name: "Ship v2" } : c))
      }
      const c = yield* Board.makeRecorded(Kanban.Kanban)(shipped, { animate: false, replica: "c" }).pipe(
        Effect.provide(BoardEventLog.layer)
      )
      expect(yield* defect(BoardEventLog.sync(c.board, { documentId: DOCUMENT }))).toContain(
        "board c starts from another model or look than the document's other boards"
      )
      expect(yield* defect(BoardEventLog.sync(c.board, { documentId: "another" }))).toBe("ok")
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(inMemory, Testing.fixedText()))))
})
