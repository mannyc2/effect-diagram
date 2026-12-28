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
import * as Testing from "effect-diagram/testing/text"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Kanban from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as EventLogRemote from "effect/eventlog/EventLogRemote"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Redacted from "effect/Redacted"
import * as References from "effect/References"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Tracer from "effect/Tracer"
import * as TxPubSub from "effect/TxPubSub"
import * as TxQueue from "effect/TxQueue"
import * as Commits from "../../board/src/internal/board/commit.ts"
import * as Conflict from "../../board/src/internal/board/conflict.ts"
import { crowd, gate, holding, made, type Model, MOVE, move, named, RENAME, rename, retitle } from "./board/kit.ts"
import { model as flow } from "./catalog/flow.ts"
import { accept, expected, initial, scenario } from "./laws/kanbanSync.ts"

/** The library's events this file tells apart. */
const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isBoardCommit = /*#__PURE__*/ eventIs("BoardCommit")
const isEventLogSync = /*#__PURE__*/ eventIs("EventLogSync")
const isWideEvent = /*#__PURE__*/ eventIs("WideEvent")

/** An edit the board refused, told with its problems. */
const isRefused = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Refused")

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
  Array.flatMap(entries, (e) => (isBoardCommit(e.event) ? [e.event] : []))

const wides = (entries: ReadonlyArray<Observe.Entry>, unit: string) =>
  Array.flatMap(entries, (e) => (isWideEvent(e.event) && e.event.unit === unit ? [e.event] : []))

const syncs = (entries: ReadonlyArray<Observe.Entry>, op: string) =>
  Array.flatMap(
    entries,
    (e) => (isEventLogSync(e.event) && e.event.op === op ? [{ entry: e, ...e.event }] : [])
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
  return {
    versions,
    same,
    refused: [nobody._tag, ahead._tag],
    model: live.committed.value.doc.model,
    told: yield* told
  }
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
      const refusals = Array.flatMap(value.told, (e) => (isRefused(e) ? [e.problems[0]?.message] : []))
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
          yield* Fiber.join(fb)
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
          // A reader that has no room left holds the next commit's transaction. Each commit says as it begins, so the
          // test takes from the reader only once the second's transaction ran and waits.
          const committing = yield* Queue.unbounded<void>()
          const { board, live } = yield* made({ replica: "r1" }, {
            commit: (l, p) => Effect.andThen(Queue.offer(committing, undefined), Commits.commit(l, p))
          })
          const reader = yield* TxPubSub.subscribe(live.bus)
          yield* board.edit(rename("Doing"))
          yield* Queue.take(committing)
          // The first's Edited and Drawn, and as many more as fill the reader.
          yield* crowd(live, live.bus.capacity - 2)
          const second = yield* Effect.forkChild(board.edit(move("done")), { startImmediately: true })
          // The second's transaction finds the reader full and waits: it has not ended.
          yield* Queue.take(committing)
          const ended = second.pollUnsafe() !== undefined
          const heard: Array<Board.Event> = []
          for (let n = 0; n <= live.bus.capacity; n++) heard.push(yield* TxQueue.take(reader))
          const own = Array.filter(heard, (e) => !("version" in e && e.version === -1))
          return { ended, version: yield* Fiber.join(second), heard: Array.map(own, (e) => e._tag) }
        }).pipe(
          Effect.scoped,
          Effect.provide(Testing.fixedText()),
          // No fiber gives way but where it waits: the second runs from its commit's start to its wait in one go.
          Effect.provideService(References.PreventSchedulerYield, true)
        )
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
          return named(live.committed.value.doc.model)
        }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))
      )
      expect(Array.map(commits(entries), (c) => c.rounds)).toEqual([1])
      expect(Array.map(wides(entries, "board/commit"), (w) => w.fields["ops"])).toEqual([2])
    }))
})

describe("a board's changes at their edges, observed", () => {
  it.effect("an attempt that finds nothing left to change says nothing of an earlier attempt's size", () =>
    Effect.gen(function*() {
      const { entries, value } = yield* recorded(
        Effect.gen(function*() {
          // A (the agent's) moves the card docs into Done, unless it is there; held in accept while B, the user's,
          // retitles docs and moves it there itself. A's commit finds B's version: made again, it has nothing to do.
          const held = yield* gate
          const { board } = yield* made({
            replica: "r1",
            accept: (change) =>
              change.by === "agent:a"
                ? Effect.as(
                  Effect.andThen(Deferred.succeed(held.entered, undefined), Deferred.await(held.release)),
                  Board.accepted
                )
                : Effect.succeed(Board.accepted)
          })
          const toDone = (m: Model) => Result.getOrThrow(Patch.apply(Kanban.Kanban)(m, move("done")))
          const a = yield* Effect.forkChild(
            board.update((m) => (named(m).column === "done" ? m : toDone(m)), { by: "agent:a" }),
            { startImmediately: true }
          )
          yield* Deferred.await(held.entered)
          yield* board.edit([...retitle("Docs"), ...move("done")])
          yield* Deferred.succeed(held.release, undefined)
          return yield* Fiber.join(a)
        }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))
      )
      expect(value).toBe(1)
      // B's commit, then A's: two attempts, one change met at its first commit, and no size, target or author, as its
      // last attempt made nothing ready.
      const [, unchanged] = wides(entries, "board/commit")
      expect(unchanged).toEqual({
        _tag: "WideEvent",
        unit: "board/commit",
        ms: 0,
        ok: true,
        fields: { request: "Do", outcome: "unchanged", attempt: 2, retries: 0, conflicts: 1, rounds: 0 }
      })
    }))

  it.effect("a change that landed and was then interrupted is committed, and not ok", () =>
    Effect.gen(function*() {
      const { entries, value } = yield* recorded(
        Effect.gen(function*() {
          // Two readers, one nobody reads, with room for one more: the edit's Edited fills it, so its Drawn, told once it
          // has landed, waits there. Once the other reader has the Edited, the edit waits: interrupted.
          const { board, live } = yield* made({ replica: "r1" })
          yield* TxPubSub.subscribe(live.bus)
          yield* crowd(live, live.bus.capacity - 1)
          const first = yield* TxPubSub.subscribe(live.bus)
          const edit = yield* Effect.forkChild(board.edit(rename("Doing")), { startImmediately: true })
          const heard = yield* TxQueue.take(first)
          yield* Fiber.interrupt(edit)
          return { heard: heard._tag, version: live.committed.value.doc.version }
        }).pipe(
          Effect.scoped,
          Effect.provide(Testing.fixedText()),
          // No fiber gives way but where it waits: the edit runs from its commit to its Drawn in one go.
          Effect.provideService(References.PreventSchedulerYield, true)
        )
      )
      expect(value).toEqual({ heard: "Edited", version: 1 })
      expect(Array.map(commits(entries), (c) => c.outcome)).toEqual(["committed"])
      expect(Array.map(wides(entries, "board/commit"), (w) => [w.fields["outcome"], w.fields["version"], w.ok]))
        .toEqual([["committed", 1, false]])
    }))

  it.effect("a change made inside the board's own accept is refused, and told", () =>
    Effect.gen(function*() {
      const { entries, value } = yield* recorded(
        Effect.gen(function*() {
          // The page's accept of A edits the board again: that edit is refused before any attempt.
          const inside: { board?: Board.Board<Model>; refused?: string } = {}
          const { board } = yield* made({
            replica: "r1",
            accept: (change) =>
              Effect.gen(function*() {
                if (change.patch[0]?.path === RENAME && inside.board !== undefined) {
                  inside.refused = yield* Effect.match(inside.board.edit(retitle("x")), {
                    onFailure: (e) => e.reason._tag,
                    onSuccess: () => "landed"
                  })
                }
                return Board.accepted
              })
          })
          inside.board = board
          return { version: yield* board.edit(rename("Doing")), refused: inside.refused }
        }).pipe(Effect.scoped, Effect.provide(Testing.fixedText()))
      )
      expect(value).toEqual({ version: 1, refused: "Invalid" })
      const reason = "cannot edit or restyle re-entrantly inside accept"
      expect(commits(entries)).toEqual([
        { _tag: "BoardCommit", attempt: 0, retries: 0, outcome: "refused", conflicts: 0, rounds: 0, ms: 0, reason },
        { _tag: "BoardCommit", attempt: 1, retries: 0, outcome: "committed", conflicts: 0, rounds: 0, ms: 0 }
      ])
      expect(Array.map(wides(entries, "board/commit"), (w) => [w.fields["outcome"], w.ok])).toEqual([
        ["refused", false],
        ["committed", true]
      ])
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

/** A board on the log, and a wait till its store (`Board.Persistence`) keeps `n` of its edits, as no sync took them yet. */
const replica = (id: string) =>
  Effect.gen(function*() {
    const store = yield* Layer.build(BoardEventLog.layer)
    const made = yield* Board.makeRecorded(Kanban.Kanban)(initial, {
      accept: (c) => Effect.succeed(accept(c)),
      animate: false,
      replica: id
    }).pipe(Effect.provide(store))
    const kept = (n: number) =>
      Effect.asVoid(Stream.runCollect(Stream.take(Context.get(store, Board.Persistence).entries, n)))
    return { ...made, kept }
  })

/** Waits till a board's model is `model`, as its state tells each change. */
const reaches = (r: Board.Recorded<Kanban.Kanban>, model: Kanban.Kanban) =>
  Effect.asVoid(
    Stream.runHead(Stream.filter(SubscriptionRef.changes(r.board.state), (s) => Equal.equals(s.model, model)))
  )

/** Waits till both boards' models are `model`, then till both are idle. */
const both = (a: Board.Recorded<Kanban.Kanban>, b: Board.Recorded<Kanban.Kanban>, model: Kanban.Kanban) =>
  Effect.andThen(Effect.andThen(reaches(a, model), reaches(b, model)), Effect.andThen(a.settle, b.settle))

/**
 * A recorder that takes every category in effect for `effect`, and handed to it a wait till what the recorder kept
 * holds `done`, checked as each event comes: a test waits on what the work says, never on the scheduler's turns. The
 * effect's value, and what the recorder kept.
 */
const watched = <A, E, R>(
  effect: (until: (done: (entries: ReadonlyArray<Observe.Entry>) => boolean) => Effect.Effect<void>) => Effect.Effect<
    A,
    E,
    R
  >
) =>
  Effect.gen(function*() {
    const recorder = yield* Observe.make({ mask: Observe.ALL, capacity: 100_000 })
    const waits: Array<readonly [(entries: ReadonlyArray<Observe.Entry>) => boolean, Deferred.Deferred<void>]> = []
    const told: Observe.Sink = {
      mask: Observe.ALL,
      emit: () => {
        for (const [done, latch] of waits) if (done(recorder.snapshot())) Deferred.doneUnsafe(latch, Exit.void)
      }
    }
    const until = (done: (entries: ReadonlyArray<Observe.Entry>) => boolean) =>
      Effect.suspend(() => {
        if (done(recorder.snapshot())) return Effect.void
        const latch = Deferred.makeUnsafe<void>()
        waits.push([done, latch])
        return Deferred.await(latch)
      })
    const value = yield* Observe.withSink(effect(until), Observe.tee([recorder, told]))
    return { value, entries: recorder.snapshot() }
  })

/**
 * The scenario of `board/eventLog.test.ts`: a and b each make two edits before either syncs, then b syncs and a, and
 * both end at the model replayed in time order (b's move refused); then the log replays, compacting the document. The
 * boards' models, and the log's entries before the replay. b's sync starts in a span of the test's.
 */
const synced = Effect.gen(function*() {
  const a = yield* replica("a")
  const b = yield* replica("b")
  for (const edit of scenario.edits[0]) yield* a.board.update(edit)
  for (const edit of scenario.edits[1]) yield* b.board.update(edit)
  yield* Effect.andThen(a.kept(2), b.kept(2))
  yield* Effect.withSpan(BoardEventLog.sync(b.board, { documentId: DOCUMENT }), "test/sync-b")
  yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
  yield* both(a, b, expected)
  const log = yield* EventLog.EventLog
  const journal = yield* log.entries
  yield* log.replay()
  const models = [(yield* SubscriptionRef.get(a.board.state)).model, (yield* SubscriptionRef.get(b.board.state)).model]
  return { models, journal }
}).pipe(Effect.scoped, Effect.provide(Layer.merge(logOn({ refusing: false }), Testing.fixedText())))

/** Every pull told so far, its entries summed. */
const pulledOf = (entries: ReadonlyArray<Observe.Entry>) => total(syncs(entries, "pull"))

/** The board's events schema, as the log writes them. */
const SCHEMA = EventLog.schema(BoardEventLog.DiagramEvents)

/** A write of replica z's at its time on its clock (`wallMs`, `logical`): a patch that changes nothing. */
const written = (wallMs: number, logical: number) =>
  Effect.flatMap(EventLog.EventLog, (log) =>
    log.write({
      schema: SCHEMA,
      event: "ModelPatched",
      payload: { documentId: DOCUMENT, hlc: { wallMs, logical, replicaId: "z" }, patch: [] }
    }))

/**
 * A remote replica of the log, fed by the test (`EventLogRemote`): an entry put on it comes into the log as a remote's
 * does, its id as the remote's journal made it, its handler run as the journal takes it in.
 */
const remoteOf = Effect.gen(function*() {
  const changes = yield* Queue.unbounded<EventJournal.RemoteEntry, EventLogRemote.EventLogRemoteError>()
  const registry = yield* EventLog.Registry
  yield* registry.registerRemote(EventLogRemote.EventLogRemote.of({
    id: EventJournal.makeRemoteIdUnsafe(),
    changes: () => Effect.succeed(changes),
    write: () => Effect.void,
    whenAuthenticated: (effect) => effect
  }))
  return changes
})

/** Replica z's patch at `wallMs` on its clock (count `logical`), in an entry its journal made at `wallMs` too. */
const remoteEntry = (sequence: number, wallMs: number, logical: number) =>
  Effect.gen(function*() {
    const event = BoardEventLog.DiagramEvents.events["ModelPatched"]
    if (event === undefined) return yield* Effect.die("no ModelPatched event")
    const payload = yield* Effect.orDie(
      Schema.encodeUnknownEffect(event.payloadSchemaBinary)({
        documentId: DOCUMENT,
        hlc: { wallMs, logical, replicaId: "z" },
        patch: []
      })
    )
    const id = EventJournal.makeEntryIdUnsafe({ msecs: wallMs })
    const entry = new EventJournal.Entry({ id, event: "ModelPatched", primaryKey: DOCUMENT, payload })
    return new EventJournal.RemoteEntry({ remoteSequence: sequence, entry })
  })

describe("an event log's syncs, observed", () => {
  it.effect("say each push, write, pull, replay and compaction, each round a span; with no sink, the same end", () =>
    Effect.gen(function*() {
      const { entries, value: { spans, value } } = yield* recorded(traced(synced))
      expect(value.models).toEqual([expected, expected])
      expect(value.journal.length).toBe(4)
      // The edits each board held, written as its sync starts: two each, one write an entry, every entry in the log.
      const pushes = syncs(entries, "push")
      expect(Array.map(pushes, (p) => p.entries)).toEqual([2, 2])
      expect(Array.map(syncs(entries, "write"), (w) => w.entries)).toEqual([1, 1, 1, 1])
      expect(total(syncs(entries, "write"))).toBe(value.journal.length)
      // A push is filed under the span its sync started in: b's, the test's own.
      const started = Array.findFirst(spans, (s) => s.name === "test/sync-b")
      expect(Option.map(started, (s) => s.spanId)).toEqual(Option.some(pushes[0]?.entry.span))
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
      // Each replay is a span inside a round, what it says filed under its own.
      const replaySpans = Array.filter(spans, (s) => s.name === "effect-diagram/eventlog/replay")
      const roundOf = (span: string | undefined) =>
        Option.getOrUndefined(
          Option.flatMap(Array.findFirst(replaySpans, (s) => s.spanId === span), (s) =>
            Option.map(s.parent, (p) => p.spanId))
        )
      const replays = syncs(entries, "replay")
      expect(replaySpans.length).toBe(replays.length)
      expect(Array.every(replays, (r) => replicaOf(roundOf(r.entry.span)) !== undefined)).toBe(true)
      // Each board's last replay replays all four edits, b's move skipped (Doing holds two cards at most).
      const whole = Array.filter(replays, (r) => r.entries === value.journal.length)
      expect(
        Array.sort(Array.map(whole, (r) => `${replicaOf(roundOf(r.entry.span))}:${r.conflicts}`), Order.String)
      ).toEqual(["a:1", "b:1"])
      expect(Array.every(replays, (r) => r.entries <= value.journal.length)).toBe(true)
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

  it.effect("a time past the clock's bounds is rejected, for its wall clock with its skew; a write the log refuses too", () =>
    Effect.gen(function*() {
      const disk = { refusing: false }
      const { entries } = yield* watched((until) =>
        Effect.gen(function*() {
          const a = yield* replica("a")
          yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
          // A minute or more ahead, and a counter at 2^53 less one: both left out of the clock; 30 s ahead moves it.
          // Each read by the sync before the next is written.
          yield* written(1e300, 0)
          yield* until((all) => pulledOf(all) === 1)
          yield* written(0, Number.MAX_SAFE_INTEGER)
          yield* until((all) => pulledOf(all) === 2)
          yield* written(30_000, 4)
          yield* until((all) => pulledOf(all) === 3)
          const [move] = scenario.edits[0]
          if (move === undefined) return
          disk.refusing = true
          yield* a.board.update(move)
          yield* until((all) => Array.some(syncs(all, "reject"), (r) => r.ms !== undefined))
          disk.refusing = false
        }).pipe(Effect.scoped, Effect.provide(Layer.merge(logOn(disk), Testing.fixedText())))
      )
      expect(Array.map(syncs(entries, "pull"), (p) => p.entries)).toEqual([1, 1, 1])
      // The two times out of bounds, read once each: the first 1e300 ms past the wall clock (0 ms); the second out
      // for its counter alone, with no skew to say. Then the write the log refused, one entry, timed.
      expect(Array.map(syncs(entries, "reject"), ({ entry: _, ...r }) => r)).toEqual([
        { _tag: "EventLogSync", op: "reject", entries: 1, skewMs: 1e300 },
        { _tag: "EventLogSync", op: "reject", entries: 1 },
        { _tag: "EventLogSync", op: "reject", entries: 1, ms: 0 }
      ])
      expect(syncs(entries, "write")).toEqual([])
    }))

  it.effect("a live remote's entry is as far ahead as its journal's clock was of the board's, before it moved the clock", () =>
    Effect.gen(function*() {
      const { entries } = yield* watched((until) =>
        Effect.gen(function*() {
          const a = yield* replica("a")
          yield* BoardEventLog.sync(a.board, { documentId: DOCUMENT })
          // Replica z, its clock 30 s ahead of the board's wall clock (0 ms): within the bound, so its time moves the
          // board's clock to 30 s once heard. The sync hears it as the log takes it in, before it reads the log.
          const remote = yield* remoteOf
          yield* Queue.offer(remote, yield* remoteEntry(1, 30_000, 4))
          yield* until((all) => pulledOf(all) === 1)
          return yield* SubscriptionRef.get(a.board.state)
        }).pipe(
          Effect.scoped,
          Effect.provide(Layer.merge(logOn({ refusing: false }), Testing.fixedText())),
          // No fiber gives way but where it waits: the log takes the batch in whole before the sync runs.
          Effect.provideService(References.PreventSchedulerYield, true)
        )
      )
      // 30 s ahead of the board's clock as it stood (0 ms), and its newest edit 30 s in the board's future. The clock
      // the entry moved stands at 30 s, which would say none.
      expect(Array.map(syncs(entries, "pull"), ({ entry: _, ...p }) => p)).toEqual([
        { _tag: "EventLogSync", op: "pull", entries: 1, lagMs: -30_000, skewMs: 30_000 }
      ])
      expect(syncs(entries, "reject")).toEqual([])
    }))
})
