/**
 * Boards that edit one document together over an event log: apart and then in step, a log that can't take a write, and
 * the setups a sync refuses. The kanban and the edits of `two-boards.ts`, worked out there: the edits in time order are
 * a1, b1, a2, b2, and b's move comes after a's, so the page's rule refuses it on both boards.
 */
import * as Board from "@effect-diagram/board/Board"
import * as BoardEventLog from "@effect-diagram/board/EventLog"
import * as Ordered from "@effect-diagram/doc/Order"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { measured } from "./fixtures.ts"
import { handOn } from "./hand.ts"
import * as Kanban from "./kanban.ts"
import {
  boardOn,
  type Disk,
  DOCUMENT,
  inMemory,
  logOn,
  nameIn,
  put,
  rename,
  stored,
  sync,
  timeOf,
  times,
  until,
  wrote
} from "./logs.ts"
import { accept, editsOfA, editsOfB, expected, initial } from "./two-boards.ts"

const isRefused = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Refused")

type On = Effect.Success<ReturnType<typeof boardOn>>
const rule: Board.Options<Kanban.Kanban> = { accept: (c) => Effect.succeed(accept(c)) }

/** Waits till every one of `boards` shows `model`, then says what each shows. */
const shown = (boards: ReadonlyArray<On>, model: Kanban.Kanban) =>
  Effect.gen(function*() {
    const models = Effect.forEach(boards, (b) => Effect.map(b.state, (s) => s.model), { concurrency: 1 })
    yield* until(Effect.map(models, Array.every((m) => Equal.equals(m, model))))
    yield* Effect.forEach(boards, (b) => b.settle, { concurrency: 1, discard: true })
    return yield* models
  })
const logged = Effect.map(BoardEventLog.events(DOCUMENT), times)

/** `initial` with some fields of some cards written over. */
const withCards = (model: Kanban.Kanban, change: Record<string, Partial<Kanban.Kanban["cards"][number]>>) => ({
  ...model,
  cards: Array.map(model.cards, (c) => ({ ...c, ...change[c.id ?? ""] }))
})

describe("two boards of one document", () => {
  /** Each with its two edits made, and neither in step. */
  const edited = Effect.gen(function*() {
    const a = yield* boardOn("a", rule)
    const b = yield* boardOn("b", rule)
    for (const edit of editsOfA) yield* a.board.update(edit)
    for (const edit of editsOfB) yield* b.board.update(edit)
    yield* Effect.andThen(stored(a, 2), stored(b, 2))
    return { a, b }
  })

  it.effect("that edited apart end at the model of all four edits in time order, b's move refused", () =>
    Effect.gen(function*() {
      const { a, b } = yield* edited
      expect(yield* logged).toEqual([])
      yield* sync(b.board)
      // The log has what b's sync found held for it, and nothing of a's yet.
      expect(yield* logged).toEqual(["b1@0", "b2@0"])
      yield* a.board.pipe(BoardEventLog.sync({ documentId: DOCUMENT }))
      expect(yield* shown([a, b], expected)).toEqual([expected, expected])
      const events = yield* BoardEventLog.events(DOCUMENT)
      expect([times(events), times(BoardEventLog.compact(events))]).toEqual([
        ["b1@0", "b2@0", "a1@0", "a2@0"],
        ["a1@0", "b1@0", "a2@0", "b2@0"]
      ])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("in step hear each other's edits, and an undo takes back the board's own last one", () =>
    Effect.gen(function*() {
      const { a, b } = yield* edited
      yield* sync(b.board)
      yield* sync(a.board)
      yield* shown([a, b], expected)
      const e = Option.getOrElse(Array.findFirstIndex(expected.cards, (c) => c.id === "e"), () => -1)
      yield* a.board.update((m) => Kanban.move(m, e, { column: "done", index: 1 }))
      // e goes after d, whose key is V: its own is half way from there to the end, l.
      const shipped = withCards(expected, { e: { column: "done", order: Ordered.OrderKey.make("l") } })
      expect(yield* shown([a, b], shipped)).toEqual([shipped, shipped])
      // b's last edit is c's new name, though a's came after it.
      yield* b.board.undo
      const unnamed = withCards(shipped, { c: { name: "Write the code" } })
      expect(yield* shown([a, b], unnamed)).toEqual([unnamed, unnamed])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("keep both an edit that comes from the log and one made as it is replayed", () =>
    Effect.gen(function*() {
      const asked = yield* Deferred.make<void>()
      const go = yield* Deferred.make<void>()
      const held = { once: false }
      const a = yield* boardOn("a", {
        accept: (change) =>
          Effect.gen(function*() {
            if (change.by === "agent:bee" && !held.once) {
              held.once = true
              yield* Deferred.succeed(asked, undefined)
              yield* Deferred.await(go)
            }
            return Board.accepted
          })
      })
      const b = yield* boardOn("b")
      yield* sync(a.board)
      yield* sync(b.board)
      yield* b.board.edit(rename("c", "Sea"), { by: "agent:bee" })
      yield* Deferred.await(asked)
      yield* a.board.edit(rename("d", "Dee"))
      yield* Deferred.succeed(go, undefined)
      const both = withCards(initial, { c: { name: "Sea" }, d: { name: "Dee" } })
      expect(yield* shown([a, b], both)).toEqual([both, both])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("of two documents hear nothing of each other", () =>
    Effect.gen(function*() {
      const a = yield* boardOn("a")
      const b = yield* boardOn("b")
      yield* sync(a.board, "one")
      yield* sync(b.board, "two")
      yield* a.board.edit(rename("c", "Sea"))
      yield* until(Effect.map(BoardEventLog.events("one"), (all) => all.length === 1))
      // b hears its own document's next event: by then a's would have come too.
      yield* wrote({ wallMs: 9, logical: 0, replicaId: "z" }, rename("d", "Dee"), undefined, "two")
      const dee = withCards(initial, { d: { name: "Dee" } })
      expect(yield* shown([b], dee)).toEqual([dee])
      expect((yield* a.state).model).toEqual(withCards(initial, { c: { name: "Sea" } }))
      const kept = Effect.forEach(["one", "two", "three"], (id) => Effect.map(BoardEventLog.events(id), times), {
        concurrency: 1
      })
      expect(yield* kept).toEqual([["a1@0"], ["z0@9"], []])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))
})

describe("the edits a board makes while no sync runs", () => {
  it.effect("are held, and the next sync writes them first, in order", () =>
    Effect.gen(function*() {
      const a = yield* boardOn("a")
      yield* Effect.scoped(Effect.andThen(sync(a.board), a.board.edit(rename("a", "one"))))
      yield* a.board.edit(rename("a", "two"))
      yield* a.board.edit(put("d", "todo"))
      yield* stored(a, 3)
      expect(yield* logged).toEqual(["a1@0"])
      yield* sync(a.board)
      expect(yield* logged).toEqual(["a1@0", "a2@0", "a3@0"])
      const b = yield* boardOn("b")
      yield* sync(b.board)
      // Caught up before it returns.
      const { model } = yield* b.state
      expect(model).toEqual(withCards(initial, { a: { name: "two" }, d: { column: "todo" } }))
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("are kept in its store from the start, each once", () =>
    Effect.gen(function*() {
      const a = yield* boardOn("a")
      yield* a.board.edit(rename("a", "one"))
      yield* sync(a.board)
      yield* a.board.edit(rename("a", "two"), { by: "fix" })
      const kept = yield* Stream.runCollect(Stream.take(a.store.entries, 2))
      expect(Array.map(kept, (e) => [timeOf(e.hlc), e.target, e.patch, e.by])).toEqual([
        ["a1@0", "model", rename("a", "one"), "user"],
        ["a2@0", "model", rename("a", "two"), "fix"]
      ])
    }).pipe(Effect.scoped, Effect.provide(inMemory)))
})

describe("a write the log can't take", () => {
  const ways: ReadonlyArray<readonly [string, Disk["does"]]> = [
    ["refused before a handler runs", "refuse"],
    ["lost as the journal commits, its handler run", "lose"]
  ]
  for (const [says, does] of ways) {
    it.effect(`${says}, is told, taken back and heard by nobody, and the edits after it go on`, () => {
      const disk: Disk = { does: "take" }
      return Effect.gen(function*() {
        const a = yield* boardOn("a")
        const b = yield* boardOn("b")
        yield* sync(a.board)
        yield* sync(b.board)
        disk.does = does
        yield* a.board.edit(put("a", "doing"), { by: "agent:ada" })
        expect(yield* shown([a, b], initial)).toEqual([initial, initial])
        const told = Array.filter(yield* a.events, isRefused)
        expect(Array.map(told, (e) => [e.patch, e.by, Array.map(e.problems, (p) => p.message)])).toEqual([
          [put("a", "doing"), "agent:ada", ["the event log refused the edit"]]
        ])
        expect(Array.filter(yield* b.events, isRefused)).toEqual([])
        disk.does = "take"
        yield* b.board.edit(rename("c", "Sea"))
        const sea = withCards(initial, { c: { name: "Sea" } })
        expect(yield* shown([a, b], sea)).toEqual([sea, sea])
        // b's clock never heard of a's lost edit: this is its first time.
        expect(yield* logged).toEqual(["b1@0"])
        yield* a.board.edit(rename("d", "Dee"))
        yield* until(Effect.map(logged, (all) => all.length === 2))
        // a's store keeps what the log has: not the lost edit, nor what it pulled.
        const [first] = yield* Stream.runCollect(Stream.take(a.store.entries, 1))
        expect(first?.patch).toEqual(rename("d", "Dee"))
      }).pipe(Effect.scoped, Effect.provide(Layer.unwrap(Effect.sync(() => logOn(disk)))))
    })
  }
})

describe("a sync dies saying what is wrong", () => {
  const why = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.map(Effect.exit(effect), (exit) => Exit.isFailure(exit) ? Cause.squash(exit.cause) : "nothing")

  const renamed = withCards(initial, { d: { name: "Ship v2" } })
  const starts: ReadonlyArray<readonly [string, string, Kanban.Kanban, Look.Look | undefined, string, string]> = [
    [
      "a replica id another board took",
      "a",
      initial,
      undefined,
      DOCUMENT,
      "replica a is another board's: each board on one event log needs its own replica id"
    ],
    [
      "a start from another model",
      "c",
      renamed,
      undefined,
      DOCUMENT,
      "board c starts from another model or look than the document's other boards"
    ],
    [
      "a start from another look",
      "c",
      initial,
      Look.print,
      DOCUMENT,
      "board c starts from another model or look than the document's other boards"
    ],
    ["another start of another document, which is fine", "c", renamed, Look.print, "another", "nothing"],
    [
      "an equal start made apart, which is fine",
      "c",
      { ...initial, cards: [...initial.cards] },
      undefined,
      DOCUMENT,
      "nothing"
    ]
  ]
  for (const [says, id, model, look, documentId, reason] of starts) {
    it.effect(`where a board of the document has synced before it: ${says}`, () =>
      Effect.gen(function*() {
        const a = yield* boardOn("a")
        yield* Effect.scoped(sync(a.board))
        const next = yield* boardOn(id, { look }, model)
        expect(yield* why(Effect.scoped(sync(next.board, documentId)))).toBe(reason)
      }).pipe(Effect.scoped, Effect.provide(inMemory)))
  }

  it.effect("where one sync of the board runs already; once it has ended, the board may sync again", () =>
    Effect.gen(function*() {
      const a = yield* boardOn("a")
      const both = Effect.andThen(sync(a.board), sync(a.board, "another"))
      expect(yield* why(Effect.scoped(both))).toBe("board a already syncs document kanban: one sync at a time")
      expect(yield* why(Effect.scoped(sync(a.board)))).toBe("nothing")
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("where the board keeps no store", () =>
    Effect.gen(function*() {
      const { board } = yield* handOn(Kanban.Kanban, initial)
      yield* boardOn("a")
      expect(yield* why(sync(board))).toBe(
        "BoardEventLog.sync's board keeps no store: make it under BoardEventLog.layer"
      )
    }).pipe(Effect.scoped, Effect.provide(inMemory)))

  it.effect("where the log has no registry, or another handler has the board's events", () =>
    Effect.gen(function*() {
      const context = yield* Layer.build(inMemory)
      const alone = Context.make(EventLog.EventLog, Context.get(context, EventLog.EventLog))
      expect(yield* why(boardOn("a").pipe(Effect.provide(alone)))).toBe(
        "BoardEventLog reads the event log's Registry, which EventLog.layerEventLog provides"
      )
      const event = yield* Effect.fromNullishOr(BoardEventLog.DiagramEvents.events["ModelPatched"])
      Context.get(context, EventLog.Registry).registerHandlerUnsafe({
        event: "ModelPatched",
        handler: { event, context, handler: () => Effect.void }
      })
      expect(yield* why(boardOn("a").pipe(Effect.provide(context)))).toBe(
        "another handler takes the board's events (DiagramEvents) on this event log"
      )
    }).pipe(Effect.scoped, Effect.provide(measured)))
})

/** What `nameIn` and the patches here name is `initial`'s: a slip in either would pass for a lost edit. */
it("the cards edited are there to edit", () => {
  const patches: ReadonlyArray<Patch.Patch> = [rename("c", "Sea"), rename("d", "Dee"), put("a", "doing")]
  expect(Array.map(patches, (p) => p[0]?.path)).toEqual(["/cards/c/name", "/cards/d/name", "/cards/a/column"])
  expect(Array.map(["a", "c", "d"], (id) => nameIn(initial, id))).toEqual([
    "Draft the spec",
    "Write the code",
    "Ship v1"
  ])
})
