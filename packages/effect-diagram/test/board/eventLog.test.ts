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
import * as Testing from "effect-diagram/testing/text"
import * as Kanban from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Hlc from "../../../board/src/internal/board/hlc.ts"
import { accept, expected, initial, scenario } from "../laws/kanbanSync.ts"

/** Whether an event tells a refused change. */
const isRefused = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Refused")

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

const isHlc = Schema.is(BoardEventLog.HlcSchema)

/** Waits, at most 200 turns, till `done`. */
const until = <E, R>(done: Effect.Effect<boolean, E, R>) =>
  Effect.gen(function*() {
    for (let turn = 0; turn < 200 && !(yield* Effect.orDie(done)); turn++) yield* Effect.yieldNow
  })

/** The two boards of the scenario, each with its edits made, neither synced. */
const edited = Effect.gen(function*() {
  const a = yield* made("a")
  const b = yield* made("b")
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
      const sa = yield* SubscriptionRef.get(a.board.state)
      const sb = yield* SubscriptionRef.get(b.board.state)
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
      const a = yield* made("a")
      const b = yield* made("b")
      yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
      yield* BoardEventLog.sync(b.board, { documentId: DOCUMENT })
      const move = scenario.edits[0][0]
      const rename = scenario.edits[1][1]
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
      const told = Array.filter(yield* a.events, isRefused)
      expect(Array.map(told, (e) => e.by)).toEqual(["user"])
      expect(times(yield* BoardEventLog.events(DOCUMENT))).toEqual(["b1"])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(refusable, Testing.fixedText()))))
  /**
   * The log runs an event's handler before its journal commits (B18a): a local write is told to the syncs only once
   * it commits. As above, but the journal fails once the handlers ran: a's move is in no log, so a is told once, both
   * boards stay at `initial` (b never hears a move the log lacks), and b's rename then reaches both; the log holds b's
   * event alone, at b's first time, as b's clock never heard a's lost move. (Before, the handler told every sync of
   * the move before the commit failed: b's clock moved past it, and the rename was b3.)
   */
  it.effect("a write that fails at the journal's commit, after its handler ran, is taken back on every board", () =>
    Effect.gen(function*() {
      const a = yield* made("a")
      const b = yield* made("b")
      yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
      yield* BoardEventLog.sync(b.board, { documentId: DOCUMENT })
      const move = scenario.edits[0][0]
      const rename = scenario.edits[1][1]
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
      const told = Array.filter(yield* a.events, isRefused)
      expect(Array.map(told, (e) => e.by)).toEqual(["user"])
      // b's clock never heard a's lost move (a1): the rename is b's first time.
      expect(times(yield* BoardEventLog.events(DOCUMENT))).toEqual(["b1"])
    }).pipe(
      Effect.ensuring(Effect.sync(() => void (disk.losing = false))),
      Effect.scoped,
      Effect.provide(Layer.merge(refusable, Testing.fixedText()))
    ))

  /**
   * The store keeps an entry once the log took it (B18a): a's move, lost at the journal's commit, is kept nowhere, so
   * the first entry a's store reads back is the move made again once the journal commits: a3, after the lost a1 and
   * the pull at a2 that took it back.
   */
  it.effect("a store keeps no entry the log lost at its commit", () =>
    Effect.gen(function*() {
      const context = yield* Layer.build(BoardEventLog.layer)
      const a = yield* Board.makeRecorded(Kanban.Kanban)(initial, {
        accept: (c) => Effect.succeed(accept(c)),
        animate: false,
        replica: "a"
      }).pipe(Effect.provide(context))
      yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
      const [move] = scenario.edits[0]
      if (move === undefined) return expect.fail("the scenario has no move")
      disk.losing = true
      yield* a.board.update(move)
      yield* both(a, a, initial)
      disk.losing = false
      yield* a.board.update(move)
      yield* until(Effect.map(BoardEventLog.events(DOCUMENT), (events) => events.length === 1))
      const kept = yield* Stream.runCollect(Stream.take(Context.get(context, Board.Persistence).entries, 1))
      expect(Array.map(kept, (entry) => `${entry.hlc.replicaId}${entry.hlc.logical}`)).toEqual(["a3"])
      expect(times(yield* BoardEventLog.events(DOCUMENT))).toEqual(["a3"])
    }).pipe(
      Effect.ensuring(Effect.sync(() => void (disk.losing = false))),
      Effect.scoped,
      Effect.provide(Layer.merge(refusable, Testing.fixedText()))
    ))

  /**
   * Another replica's time moves the board's clock only within bounds: one a minute or more ahead of the wall clock,
   * or with a counter at 2^53 less one, is replayed but leaves the clock alone, so a's next edit is at 0 ms, count 1;
   * one 30 s ahead moves it, so a's next edit is at 30 s. Under the TestClock the wall clock is 0.
   */
  it.effect("another replica's time moves the clock only within the skew and counter bounds", () =>
    Effect.gen(function*() {
      const a = yield* made("a")
      yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
      const log = yield* EventLog.EventLog
      const remote = (wallMs: number, logical: number) =>
        log.write({
          schema: EventLog.schema(BoardEventLog.DiagramEvents),
          event: "ModelPatched",
          payload: { documentId: DOCUMENT, hlc: { wallMs, logical, replicaId: "z" }, patch: [] }
        })
      const ownTimes = Effect.map(
        BoardEventLog.events(DOCUMENT),
        Array.flatMap((e) => (e.payload.hlc.replicaId === "a" ? [[e.payload.hlc.wallMs, e.payload.hlc.logical]] : []))
      )
      const [first, second] = scenario.edits[0]
      if (first === undefined || second === undefined) return expect.fail("the scenario has no two edits of a's")
      yield* remote(1e300, 0)
      yield* remote(0, Number.MAX_SAFE_INTEGER)
      yield* a.settle
      yield* a.board.update(first)
      yield* until(Effect.map(ownTimes, (own) => own.length === 1))
      expect(yield* ownTimes).toEqual([[0, 1]])
      yield* remote(30_000, 4)
      yield* a.settle
      yield* a.board.update(second)
      yield* until(Effect.map(ownTimes, (own) => own.length === 2))
      expect(Array.map(yield* ownTimes, ([wallMs]) => wallMs)).toEqual([0, 30_000])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(inMemory, Testing.fixedText()))))

  it("a time's wall clock is no earlier than the epoch, its counter a safe integer", () => {
    expect(isHlc({ wallMs: 0, logical: Number.MAX_SAFE_INTEGER, replicaId: "a" })).toBe(true)
    expect(isHlc({ wallMs: -1, logical: 0, replicaId: "a" })).toBe(false)
    expect(isHlc({ wallMs: 0, logical: 2 ** 53, replicaId: "a" })).toBe(false)
  })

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
      const first = yield* made("a")
      const second = yield* made("a")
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

describe("Board/EventLog clock bounds and optimistic pulls", () => {
  it.effect("rejects remote counters near MAX_SAFE_INTEGER and carries Hlc counters safely without breaking monotonicity", () =>
    Effect.gen(function*() {
      const a = yield* made("a")
      yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
      const log = yield* EventLog.EventLog
      const nearCap = globalThis.Number.MAX_SAFE_INTEGER - 2
      yield* log.write({
        schema: EventLog.schema(BoardEventLog.DiagramEvents),
        event: "ModelPatched",
        payload: { documentId: DOCUMENT, hlc: { wallMs: 0, logical: nearCap, replicaId: "z" }, patch: [] }
      })
      yield* a.settle
      const [first, second] = scenario.edits[0]
      if (first === undefined || second === undefined) return expect.fail("the scenario has no two edits")
      yield* a.board.update(first)
      yield* a.board.update(second)
      const own = Effect.map(
        BoardEventLog.events(DOCUMENT),
        Array.filter((e) => e.payload.hlc.replicaId === "a")
      )
      yield* until(Effect.map(own, (es) => es.length === 2))
      const logged = yield* own
      // Remote near-cap logical did not pull local clock near 2^53: local ticks stay small safe integers & monotonic.
      expect(Array.map(logged, (e) => e.payload.hlc.logical)).toEqual([1, 2])
      expect(Array.every(logged, (e) => isHlc(e.payload.hlc))).toBe(true)
      // Direct Hlc.tick and Hlc.receive at MAX_SAFE_INTEGER carry into wallMs + 1 without exceeding safe integers.
      const atMax: Board.Hlc = { wallMs: 10, logical: globalThis.Number.MAX_SAFE_INTEGER, replicaId: "a" }
      const ticked = Hlc.tick(atMax, 10)
      expect(isHlc(ticked)).toBe(true)
      expect(Hlc.Order(ticked, atMax)).toBe(1)
      expect(ticked).toEqual({ wallMs: 11, logical: 0, replicaId: "a" })
      const received = Hlc.receive(
        atMax,
        { wallMs: 10, logical: globalThis.Number.MAX_SAFE_INTEGER, replicaId: "b" },
        10
      )
      expect(isHlc(received)).toBe(true)
      expect(Hlc.Order(received, atMax)).toBe(1)
      expect(received).toEqual({ wallMs: 11, logical: 0, replicaId: "a" })
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(inMemory, Testing.fixedText()))))

  it.effect("uses the captured snapshot version in step so a concurrent local edit during replay is never overwritten", () =>
    Effect.gen(function*() {
      const replayStarted = yield* Deferred.make<void>()
      const allowReplay = yield* Deferred.make<void>()
      let paused = false
      const a = yield* Board.makeRecorded(Kanban.Kanban)(initial, {
        accept: (c) =>
          Effect.gen(function*() {
            // Pause on the first replay of remote replica b's edit (`agent:remote`) while a concurrent local edit lands.
            if (!paused && c.by === "agent:remote") {
              paused = true
              yield* Deferred.succeed(replayStarted, undefined)
              yield* Deferred.await(allowReplay)
            }
            return accept(c)
          }),
        animate: false,
        replica: "a"
      }).pipe(Effect.provide(BoardEventLog.layer))
      const b = yield* made("b")
      yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
      yield* BoardEventLog.sync(b.board, { documentId: DOCUMENT })
      const renameC = scenario.edits[1][1]
      const moveA = scenario.edits[0][0]
      if (renameC === undefined || moveA === undefined) return expect.fail("missing scenario edits")
      // Replica b writes a remote edit; a's sync begins replaying it and pauses inside `accept`.
      yield* b.board.update(renameC, { by: "agent:remote" })
      yield* Deferred.await(replayStarted)
      // While a's replay is paused on snapshot v0, a commits a concurrent local edit (moving card a into Doing).
      yield* a.board.update(moveA)
      // Resume a's replay: its stale diff against v0 must fail CAS and retry, preserving both edits!
      yield* Deferred.succeed(allowReplay, undefined)
      const merged: Kanban.Model_ = {
        ...initial,
        cards: Array.map(initial.cards, (c) =>
          c.id === "c"
            ? { ...c, name: "Write the code, again" }
            : c.id === "a"
            ? { ...c, column: "doing", order: Ordered.OrderKey.make("l") }
            : c)
      }
      yield* both(a, b, merged)
      expect((yield* SubscriptionRef.get(a.board.state)).model).toEqual(merged)
      expect((yield* SubscriptionRef.get(b.board.state)).model).toEqual(merged)
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(inMemory, Testing.fixedText()))))
})
