/**
 * What a board and its event log say of their work, where a sink takes it: each change ends in one `BoardCommit`
 * (`INTERACTIVE`: its attempts, its commit transaction's retries, how it came out, the changes it met, its bindings'
 * rounds, why it was refused) and one wide event (`board/commit`); a drag's decision on changes landed under it is a
 * wide event (`board/conflict`); and an event log's sync says each write, push, pull (with its lag and skew), replay,
 * compaction and rejection (`EventLogSync`), each round of it a span. Every count is checked against what the board,
 * the log and the spans show apart from the sink; with no sink, the boards and the log end as they did.
 *
 * The kanban boards of `board/kit.ts` (the commit core's tests) and `board/eventLog.test.ts`'s scenario
 * (`laws/kanbanSync.ts`) are reused, and the flowchart of `board/conflict.test.ts`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardEventLog from "effect-diagram/Board/EventLog"
import type * as Diagram from "effect-diagram/Diagram"
import type * as Drag from "effect-diagram/Drag"
import * as Observe from "effect-diagram/Observe"
import * as Patch from "effect-diagram/Patch"
import * as Testing from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Kanban from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Tracer from "effect/Tracer"
import * as TxPubSub from "effect/TxPubSub"
import * as TxQueue from "effect/TxQueue"
import * as Conflict from "../../board/src/internal/board/conflict.ts"
import { gate, holding, made, type Model, MOVE, move, named, RENAME, rename, retitle, within } from "./board/kit.ts"
import { model as flow } from "./catalog/flow.ts"
import { accept, expected, initial, scenario } from "./laws/kanbanSync.ts"

/** `effect` with a flight recorder that takes every category in effect: its value, and what the recorder kept. */
const recorded = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function*() {
    const recorder = yield* Observe.make({ mask: Observe.ALL, capacity: 100_000 })
    const value = yield* Observe.withSink(effect, recorder)
    return { value, entries: recorder.snapshot() }
  })

/** `effect` under a tracer of the test's that keeps every span it makes (the native tracer's own). */
const traced = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.suspend(() => {
    const spans: Array<Tracer.Span> = []
    const tracer = Tracer.make({
      span: (o) => {
        const span = Tracer.nativeTracer.span(o)
        spans.push(span)
        return span
      }
    })
    return Effect.map(Effect.withTracer(effect, tracer), (value) => ({ value, spans }))
  })

const commits = (entries: ReadonlyArray<Observe.Entry>) =>
  Array.flatMap(entries, (e) => (e.event._tag === "BoardCommit" ? [e.event] : []))

const wides = (entries: ReadonlyArray<Observe.Entry>, unit: string) =>
  Array.flatMap(entries, (e) => (e.event._tag === "WideEvent" && e.event.unit === unit ? [e.event] : []))

const syncs = (entries: ReadonlyArray<Observe.Entry>, op: string) =>
  Array.flatMap(
    entries,
    (e) => (e.event._tag === "EventLogSync" && e.event.op === op ? [{ entry: e, ...e.event }] : [])
  )

const total = (all: ReadonlyArray<{ readonly entries: number }>): number =>
  Array.reduce(all, 0, (n, e) => n + e.entries)

/** The card docs, once in Done, is assigned to "shipped" (`board/bindings.test.ts`'s binding). */
const shipped: Board.Binding<Model> = {
  type: "shipped",
  from: { collection: "cards", id: "docs" },
  to: { collection: "columns", id: "done" },
  react: (model) => {
    const { assigned, column } = named(model)
    return column === "done" && assigned !== "shipped"
      ? Option.some([{ op: "replace", path: "/cards/docs/assigned", value: "shipped" }])
      : Option.none()
  }
}

/**
 * On one board: A renames the column Todo (lands at 1); B moves the card docs against version 0 (moved past A, lands
 * at 2); a move of a card that is not there and a retitle against version 9 are refused; an undo takes B back (3); an
 * update that changes nothing commits nothing. Each one's version or failure, the model, and what the board told.
 */
const changes = Effect.gen(function*() {
  const { board, live, told } = yield* made({ replica: "r1" })
  const versions = [yield* board.edit(rename("Doing")), yield* board.edit(move("done"), { base: 0 })]
  const nobody = yield* Effect.flip(board.edit([{ op: "replace", path: "/cards/nobody/column", value: "done" }]))
  const ahead = yield* Effect.flip(board.edit(retitle("x"), { base: 9 }))
  yield* board.undo
  const same = yield* board.update((m) => m)
  return { versions, same, refused: [nobody._tag, ahead._tag], model: live.doc.value.model, told: yield* told }
}).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))

describe("a board's changes, observed", () => {
  it.effect("each ends in one BoardCommit and one board/commit event, as it came out; with no sink, the same board", () =>
    Effect.gen(function*() {
      const { entries, value } = yield* recorded(changes)
      expect(value.versions).toEqual([1, 2])
      expect(value.same).toBe(3)
      const told = commits(entries)
      expect(Array.map(told, (c) => c.outcome)).toEqual(["committed", "rebased", "refused", "refused", "committed"])
      expect(told[0]).toEqual({
        _tag: "BoardCommit",
        attempt: 1,
        retries: 0,
        outcome: "committed",
        conflicts: 0,
        rounds: 0,
        ms: 0
      })
      // A refusal's reason is the problem the board told with its Refused event.
      const refusals = Array.flatMap(value.told, (e) => (e._tag === "Refused" ? [e.problems[0]?.message] : []))
      expect(Array.map(Array.filter(told, (c) => c.outcome === "refused"), (c) => c.reason)).toEqual(refusals)
      expect(told[3]?.reason).toBe("made against version 9, past the board's 2")
      const wide = wides(entries, "board/commit")
      expect(Array.map(wide, (w) => [w.fields["request"], w.fields["outcome"], w.fields["version"], w.ok])).toEqual([
        ["Do", "committed", 1, true],
        ["Do", "rebased", 2, true],
        ["Do", "refused", undefined, false],
        ["Do", "refused", undefined, false],
        ["Undo", "committed", 3, true],
        ["Do", "unchanged", undefined, true]
      ])
      // The edit's size: one operation each landed; the undo is B's inverse, its author "undo".
      expect(Array.map(wide, (w) => w.fields["ops"])).toEqual([1, 1, undefined, undefined, 1, undefined])
      expect(wide[4]?.fields["by"]).toBe("undo")
      // With no sink: the same versions, model and told events.
      const plain = yield* changes
      expect(plain).toEqual(value)
    }))

  it.effect("two changes contend: one made against a base that moved is a conflict, one made again is rebased", () =>
    Effect.gen(function*() {
      const contend = (base: number | undefined) =>
        Effect.gen(function*() {
          const a = yield* gate
          const b = yield* gate
          const { board } = yield* made({ accept: holding({ [RENAME]: a, [MOVE]: b }), replica: "r1" })
          const fa = yield* Effect.forkChild(Effect.exit(board.edit(rename("Doing"), { base })), {
            startImmediately: true
          })
          yield* Deferred.await(a.entered)
          const fb = yield* Effect.forkChild(Effect.exit(board.edit(move("done"), { base })), {
            startImmediately: true
          })
          yield* Deferred.await(b.entered)
          yield* Deferred.succeed(b.release, undefined)
          yield* within(Fiber.join(fb))
          yield* Deferred.succeed(a.release, undefined)
          yield* Fiber.join(fa)
          return a.asked
        }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))
      // Against version 0: B lands at 1 while A is asked; A finds version 1 at its commit and is refused.
      const refused = yield* recorded(contend(0))
      expect(commits(refused.entries)).toEqual([
        { _tag: "BoardCommit", attempt: 1, retries: 0, outcome: "committed", conflicts: 0, rounds: 0, ms: 0 },
        {
          _tag: "BoardCommit",
          attempt: 1,
          retries: 0,
          outcome: "conflict",
          conflicts: 1,
          rounds: 0,
          ms: 0,
          reason: "made against version 0; version 1 landed while it was checked"
        }
      ])
      // Against the document now: A is made again on B's document, asked again, and lands at 2.
      const again = yield* recorded(contend(undefined))
      expect(again.value).toBe(2)
      expect(Array.map(commits(again.entries), (c) => [c.outcome, c.attempt, c.conflicts])).toEqual([
        ["committed", 1, 0],
        ["rebased", 2, 1]
      ])
      expect(Array.map(wides(again.entries, "board/commit"), (w) => w.fields["version"])).toEqual([1, 2])
    }))

  it.effect("a commit whose transaction waits on a full bus and runs again counts one retry", () =>
    Effect.gen(function*() {
      const { entries, value } = yield* recorded(
        Effect.gen(function*() {
          // A bus of one: a reader that has not taken the last event holds the next commit's transaction.
          const { board, live } = yield* made({ replica: "r1" }, { capacity: 1 })
          const reader = yield* TxPubSub.subscribe(live.bus)
          const first = yield* Effect.forkChild(board.edit(rename("Doing")), { startImmediately: true })
          const heard = [yield* TxQueue.take(reader)]
          yield* Fiber.join(first)
          const second = yield* Effect.forkChild(board.edit(move("done")), { startImmediately: true })
          // The second's transaction finds the reader full (the first's Drawn) and waits: it cannot end.
          const ended = yield* within(Fiber.await(second))
          heard.push(yield* TxQueue.take(reader), yield* TxQueue.take(reader))
          return { ended, version: yield* Fiber.join(second), heard: Array.map(heard, (e) => e._tag) }
        }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))
      )
      expect(value).toEqual({ ended: false, version: 2, heard: ["Edited", "Drawn", "Edited"] })
      expect(Array.map(commits(entries), (c) => [c.outcome, c.attempt, c.retries])).toEqual([
        ["committed", 1, 0],
        ["committed", 1, 1]
      ])
    }))

  it.effect("a binding's reaction is a round, and lands in the edit's size", () =>
    Effect.gen(function*() {
      const { entries } = yield* recorded(
        Effect.gen(function*() {
          const { board, live } = yield* made({ bindings: [shipped], replica: "r1" })
          yield* board.edit(move("done"))
          return named(live.doc.value.model)
        }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))
      )
      expect(Array.map(commits(entries), (c) => c.rounds)).toEqual([1])
      expect(Array.map(wides(entries, "board/commit"), (w) => w.fields["ops"])).toEqual([2])
    }))
})

/** b's drag on the catalog's flowchart (`board/conflict.test.ts`): where it stands, b renamed, b and c swapping names. */
const choice = (key: string, patch: Patch.Patch): Diagram.Choice => ({
  key,
  gesture: "custom",
  label: key,
  patch,
  layout: []
})
const STAY = choice("stay", [])
const RENAMED = choice("rename", [{ op: "replace", path: "/nodes/b/label", value: "Bee" }])
const SWAP = choice("swap", [
  { op: "replace", path: "/nodes/b/label", value: "C" },
  { op: "replace", path: "/nodes/c/label", value: "B" }
])

/** The decision when `patch` lands under b's drag showing `shown`, told to `sink` where given. */
const decided = (patch: Patch.Patch, shown: Diagram.Choice | undefined, sink?: Observe.Sink) => {
  const after = Result.getOrThrow(Patch.apply(Flowchart)(flow, patch))
  const edits = [Conflict.edited(Flowchart, flow, patch)]
  const held: Drag.Held<Diagram.Choice> = { shown: Option.fromUndefinedOr(shown), choices: [STAY, RENAMED, SWAP] }
  return Conflict.decider({ diagram: Flowchart, part: "nodes/b", origin: flow, edits, after }, Conflict.decide, sink)(
    held
  )
}

describe("a drag's decision on changes landed under it, observed", () => {
  it("is one board/conflict event a decision, with what it read; with no sink, the same decisions", () => {
    const recorder = Observe.ringBuffer({ mask: Observe.ALL, now: () => 0 })
    const cases = [
      [[{ op: "remove", path: "/nodes/b" }], undefined],
      [[{ op: "replace", path: "/nodes/c/label", value: "Cee" }], SWAP],
      [[{ op: "replace", path: "/nodes/c/label", value: "Cee" }], undefined]
    ] as const
    const told = Array.map(cases, ([patch, shown]) => decided(patch, shown, recorder))
    const plain = Array.map(cases, ([patch, shown]) => decided(patch, shown))
    expect(told).toEqual(plain)
    expect(Array.map(plain, (d) => d._tag)).toEqual(["Abort", "Abort", "Rebase"])
    const wide = wides(recorder.snapshot(), "board/conflict")
    expect(Array.map(wide, (w) => [w.ok, w.fields["decision"], w.fields["reason"], w.fields["kept"]])).toEqual([
      [false, "Abort", "deleted", undefined],
      [false, "Abort", "conflict", undefined],
      [true, "Rebase", undefined, 2]
    ])
    // The footprints it read: b's three choices, one landed change, and the swap's two writes where it was shown.
    expect(Array.map(wide, (w) => [w.fields["choices"], w.fields["edits"], w.fields["part"]])).toEqual([
      [3, 1, "nodes/b"],
      [3, 1, "nodes/b"],
      [3, 1, "nodes/b"]
    ])
    expect(Array.map(wide, (w) => w.fields["shownWrites"])).toEqual([undefined, 2, undefined])
    expect(Array.map(wide, (w) => w.fields["deleted"])).toEqual([true, false, false])
    // A sink that takes no wide events is told nothing.
    const narrow = Observe.ringBuffer({ mask: Observe.INTERACTIVE, now: () => 0 })
    expect(Array.map(cases, ([patch, shown]) => decided(patch, shown, narrow))).toEqual(plain)
    expect(narrow.snapshot()).toEqual([])
  })
})

const DOCUMENT = "kanban"

const identity = Layer.succeed(
  EventLog.Identity,
  EventLog.Identity.of({ publicKey: "test", privateKey: Redacted.make(new Uint8Array(32)) })
)

/** An event log over a memory journal that refuses every write while `disk.refusing`, as a full disk would. */
const logOn = (disk: { refusing: boolean }) =>
  EventLog.layerEventLog.pipe(
    Layer.provide(Layer.effect(
      EventJournal.EventJournal,
      Effect.map(EventJournal.makeMemory, (journal) =>
        EventJournal.EventJournal.of({
          ...journal,
          writeMany: (options) =>
            disk.refusing
              ? Effect.fail(new EventJournal.EventJournalError({ method: "writeMany", cause: "refused" }))
              : journal.writeMany(options)
        }))
    )),
    Layer.provide(identity)
  )

const replica = (id: string) =>
  Board.makeRecorded(Kanban.Kanban)(initial, { accept: (c) => Effect.succeed(accept(c)), animate: false, replica: id })
    .pipe(Effect.provide(BoardEventLog.layer))

/** A hundred turns of the scheduler: time for a board's store, on a fiber of its own, to take its edits to the log. */
const kept = Effect.repeat(Effect.yieldNow, { times: 100 })

/** Waits, at most 200 turns, till both boards' models are `model`. */
const both = (a: Board.Recorded<Kanban.Model_>, b: Board.Recorded<Kanban.Model_>, model: Kanban.Model_) =>
  Effect.gen(function*() {
    for (let turn = 0; turn < 200; turn++) {
      yield* Effect.andThen(a.settle, b.settle)
      const sa = yield* SubscriptionRef.get(a.board.state)
      const sb = yield* SubscriptionRef.get(b.board.state)
      if (Equal.equals(sa.model, model) && Equal.equals(sb.model, model)) return
      yield* Effect.yieldNow
    }
  })

/**
 * The scenario of `board/eventLog.test.ts`: a and b each make two edits before either syncs, then b syncs and a, and
 * both end at the model replayed in time order (b's move refused); then the log replays, compacting the document. The
 * boards' models, and the log's entries before the replay.
 */
const synced = Effect.gen(function*() {
  const a = yield* replica("a")
  const b = yield* replica("b")
  for (const edit of scenario.edits[0]) yield* a.board.update(edit)
  for (const edit of scenario.edits[1]) yield* b.board.update(edit)
  yield* kept
  yield* BoardEventLog.sync(b.board, { documentId: DOCUMENT })
  yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
  yield* both(a, b, expected)
  const log = yield* EventLog.EventLog
  const journal = yield* log.entries
  yield* log.replay()
  const models = [(yield* SubscriptionRef.get(a.board.state)).model, (yield* SubscriptionRef.get(b.board.state)).model]
  return { models, journal }
}).pipe(Effect.scoped, Effect.provide(Layer.merge(logOn({ refusing: false }), Testing.fixedText())))

describe("an event log's syncs, observed", () => {
  it.effect("say each push, write, pull, replay and compaction, each round a span; with no sink, the same end", () =>
    Effect.gen(function*() {
      const { entries, value: { spans, value } } = yield* recorded(traced(synced))
      expect(value.models).toEqual([expected, expected])
      expect(value.journal.length).toBe(4)
      // The edits each board held, written as its sync starts: two each, one write an entry, every entry in the log.
      expect(Array.map(syncs(entries, "push"), (p) => p.entries)).toEqual([2, 2])
      expect(Array.map(syncs(entries, "write"), (w) => w.entries)).toEqual([1, 1, 1, 1])
      expect(total(syncs(entries, "write"))).toBe(value.journal.length)
      // Each round is a span naming its replica; what a round says is filed under it.
      const rounds = Array.filter(spans, (s) => s.name === "effect-diagram/eventlog/sync")
      const replicaOf = (span: string | undefined) =>
        Option.getOrUndefined(
          Option.filter(
            Option.map(Array.findFirst(rounds, (s) => s.spanId === span), (s) => s.attributes.get("replica")),
            Predicate.isString
          )
        )
      expect(Array.every(rounds, (s) => s.attributes.get("document") === DOCUMENT)).toBe(true)
      // Each board reads the other's two entries, each once.
      const pulls = syncs(entries, "pull")
      expect(total(Array.filter(pulls, (p) => replicaOf(p.entry.span) === "a"))).toBe(2)
      expect(total(Array.filter(pulls, (p) => replicaOf(p.entry.span) === "b"))).toBe(2)
      // Under the TestClock every time is 0 ms: a pull lags by none, and is as far ahead as its newest entry's id.
      const ids = Array.map(value.journal, (e) => EventJournal.entryIdMillis(e.id))
      expect(Array.every(pulls, (p) => p.lagMs === 0 && Array.contains(ids, p.skewMs))).toBe(true)
      // Each board's last replay replays all four edits, b's move skipped (Doing holds two cards at most).
      const replays = syncs(entries, "replay")
      const whole = Array.filter(replays, (r) => r.entries === value.journal.length)
      expect(Array.sort(Array.map(whole, (r) => `${replicaOf(r.entry.span)}:${r.conflicts}`), Order.String)).toEqual([
        "a:1",
        "b:1"
      ])
      expect(Array.every(replays, (r) => r.entries <= value.journal.length)).toBe(true)
      // Each replay is a span inside a round.
      const replaySpans = Array.filter(spans, (s) => s.name === "effect-diagram/eventlog/replay")
      expect(replaySpans.length).toBe(replays.length)
      expect(Array.every(replaySpans, (s) => Option.exists(s.parent, (p) => replicaOf(p.spanId) !== undefined))).toBe(
        true
      )
      // The log's replay compacts the document: its four events kept.
      expect(Array.map(syncs(entries, "compact"), (c) => c.entries)).toEqual([4])
      // The pulls are commits of their own, made by the sync.
      const pulled = Array.filter(wides(entries, "board/commit"), (w) => w.fields["request"] === "Pull")
      expect(pulled.length).toBeGreaterThan(0)
      expect(Array.every(pulled, (w) => w.fields["by"] === "agent:sync")).toBe(true)
      // With no sink: the same models and the same log.
      const plain = yield* synced
      expect(plain.models).toEqual(value.models)
      expect(Array.map(plain.journal, (e) => [e.event, e.primaryKey])).toEqual(
        Array.map(value.journal, (e) => [e.event, e.primaryKey])
      )
    }))

  it.effect("a time past the clock's bounds is rejected, a write the log refuses too", () =>
    Effect.gen(function*() {
      const disk = { refusing: false }
      const { entries } = yield* recorded(
        Effect.gen(function*() {
          const a = yield* replica("a")
          yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
          const log = yield* EventLog.EventLog
          const remote = (wallMs: number, logical: number) =>
            log.write({
              schema: EventLog.schema(BoardEventLog.DiagramEvents),
              event: "ModelPatched",
              payload: { documentId: DOCUMENT, hlc: { wallMs, logical, replicaId: "z" }, patch: [] }
            })
          // A minute or more ahead, and a counter at 2^53 less one: both left out of the clock; 30 s ahead moves it.
          yield* remote(1e300, 0)
          yield* remote(0, Number.MAX_SAFE_INTEGER)
          yield* remote(30_000, 4)
          yield* a.settle
          const [move] = scenario.edits[0]
          if (move === undefined) return
          disk.refusing = true
          yield* a.board.update(move)
          yield* kept
          disk.refusing = false
        }).pipe(Effect.scoped, Effect.provide(Layer.merge(logOn(disk), Testing.fixedText())))
      )
      expect(total(syncs(entries, "pull"))).toBe(3)
      const rejected = syncs(entries, "reject")
      // The two times out of bounds, read once each; and the write the log refused, one entry.
      const times = Array.filter(rejected, (r) => r.ms === undefined)
      expect(total(times)).toBe(2)
      expect(Array.some(times, (r) => r.skewMs === 1e300)).toBe(true)
      expect(Array.map(Array.filter(rejected, (r) => r.ms !== undefined), (r) => r.entries)).toEqual([1])
      expect(syncs(entries, "write")).toEqual([])
    }))
})
