/**
 * What a board says of a change that did not simply land (`Observe`): one interrupted, one that died, one held up by a
 * slow reader, one made again on a document that moved, one made from inside the page's own answer, one pulled from an
 * event log. Each is told by one wide event, `board/commit`, and one that landed or was refused by a `BoardCommit` too.
 */
import * as Board from "@effect-diagram/board/Board"
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { measured } from "./fixtures.ts"
import { handOn } from "./hand.ts"
import { Kanban } from "./kanban.ts"
import { at, boardOn, inMemory, put, rename, sync, until, wrote } from "./logs.ts"
import { initial } from "./two-boards.ts"

const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isCommit = /*#__PURE__*/ eventIs("BoardCommit")
const isWide = /*#__PURE__*/ eventIs("WideEvent")

/** A recorder of every event, and what it heard: the outcomes of the `BoardCommit`s, and each change's wide event. */
const recorder = Effect.map(Observe.make({ mask: Observe.ALL, capacity: 1000 }), (sink) => ({
  sink,
  said: () => {
    const events = Array.map(sink.snapshot(), (e) => e.event)
    return {
      commits: Array.filter(events, isCommit),
      wide: Array.map(
        Array.filter(Array.filter(events, isWide), (e) => e.unit === "board/commit"),
        ({ fields, ms, ok }) => ({ ms, ok, ...fields })
      )
    }
  }
}))

const kanban = (options?: Board.Options<Kanban>) => handOn(Kanban, initial, options)
/** What a change made once says of the way it went, having met nothing. */
const once = { ms: 0, request: "Do", attempt: 1, retries: 0, conflicts: 0, rounds: 0 }
/** What it changes, where one operation of the user's on the model. */
const one = { ops: 1, target: "model", by: "user" }

/** The page's answer to the user's changes, held till the test lets it go; to anyone else's, yes at once. */
const asking = Effect.gen(function*() {
  const asked = yield* Deferred.make<void>()
  const go = yield* Deferred.make<void>()
  const accept = (change: Board.Change<Kanban>) =>
    change.by === "user"
      ? Effect.as(Effect.andThen(Deferred.succeed(asked, undefined), Deferred.await(go)), Board.accepted)
      : Effect.succeed(Board.accepted)
  return { asked: Deferred.await(asked), go: Deferred.succeed(go, undefined), accept }
})

describe("a change that didn't land", () => {
  it.effect("is told by a wide event alone where it was interrupted", () =>
    Effect.gen(function*() {
      const { said, sink } = yield* recorder
      const { accept, asked } = yield* asking
      const { board } = yield* kanban({ accept })
      const editing = yield* Effect.forkChild(Observe.withSink(board.edit(rename("a", "A")), sink))
      yield* asked
      yield* TestClock.adjust(40)
      yield* Fiber.interrupt(editing)
      expect(said()).toEqual({ commits: [], wide: [{ ...once, ms: 40, ok: false, outcome: "interrupted" }] })
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("is told by a wide event alone where the page's answer died", () =>
    Effect.gen(function*() {
      const { said, sink } = yield* recorder
      const { board, state } = yield* kanban({ accept: () => Effect.die("no answer") })
      yield* Effect.exit(Observe.withSink(board.edit(rename("a", "A")), sink))
      expect(said()).toEqual({ commits: [], wide: [{ ...once, ok: false, outcome: "died" }] })
      expect((yield* state).version).toBe(0)
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("is refused before any attempt where the page made it from its own answer", () =>
    Effect.gen(function*() {
      const { said, sink } = yield* recorder
      const made = yield* Deferred.make<Board.Board<Kanban>>()
      const accept = () =>
        Deferred.await(made).pipe(
          Effect.flatMap((board) => Effect.exit(board.edit(rename("b", "B")))),
          Effect.as(Board.accepted)
        )
      const { board } = yield* kanban({ accept })
      yield* Deferred.succeed(made, board)
      yield* Observe.withSink(board.edit(rename("a", "A")), sink)
      const reason = "cannot edit or restyle re-entrantly inside accept"
      const { commits, wide } = said()
      expect(wide).toEqual([
        { ...once, ok: false, outcome: "refused", attempt: 0, reason },
        { ...once, ok: true, outcome: "committed", ...one, version: 1 }
      ])
      expect(commits).toEqual([
        {
          _tag: "BoardCommit",
          outcome: "refused",
          ms: 0,
          attempt: 0,
          retries: 0,
          conflicts: 0,
          rounds: 0,
          reason
        },
        { _tag: "BoardCommit", outcome: "committed", ms: 0, attempt: 1, retries: 0, conflicts: 0, rounds: 0 }
      ])
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("says why: the page's reason, or the change since its version that took its part", () =>
    Effect.gen(function*() {
      const { said, sink } = yield* recorder
      const { board } = yield* kanban({ accept: (c) => Effect.succeed(Board.acceptWhen(c.by !== "agent:x", "not x")) })
      yield* board.edit([{ op: "remove", path: "/cards/a" }])
      const stale: Patch.Patch = [{ op: "replace", path: "/cards/0/name", value: "A" }]
      yield* Effect.exit(Observe.withSink(board.edit(stale, { base: 0 }), sink))
      yield* Effect.exit(Observe.withSink(board.edit(rename("b", "B"), { by: "agent:x" }), sink))
      const { commits, wide } = said()
      expect(wide).toEqual([
        { ...once, ok: false, outcome: "conflict", conflicts: 1, reason: "removed by a change since its version" },
        { ...once, ok: false, outcome: "refused", reason: "the page refused the change: not x" }
      ])
      expect(Array.map(commits, (c) => c.outcome)).toEqual(["conflict", "refused"])
    }).pipe(Effect.scoped, Effect.provide(measured)))
})

describe("a change made again, as another landed while the page was asked of it", () => {
  /** A card moved to Done gets a ticket: one round of the page's rules, each time the move is made. */
  const ticketed: Board.Binding<Kanban> = (m) =>
    m.cards[0]?.column === "done" && m.cards[0].ticket === undefined
      ? Option.some([{ op: "add", path: "/cards/a/ticket", value: "T" }])
      : Option.none()
  const both = [...rename("a", "A"), ...put("a", "done")]

  it.effect("counts the rounds of its last attempt, and what it met", () =>
    Effect.gen(function*() {
      const { said, sink } = yield* recorder
      const { accept, asked, go } = yield* asking
      const { board } = yield* kanban({ accept, bindings: [ticketed] })
      const editing = yield* Effect.forkChild(Observe.withSink(board.edit(both), sink))
      yield* asked
      yield* board.edit(rename("b", "B"), { by: "agent:ada" })
      yield* go
      expect(yield* Fiber.join(editing)).toBe(2)
      expect(said().wide).toEqual([
        { ...once, ok: true, outcome: "rebased", attempt: 2, conflicts: 1, rounds: 1, ...one, ops: 3, version: 2 }
      ])
      expect(Array.map(said().commits, (c) => [c.outcome, c.attempt, c.conflicts, c.rounds])).toEqual([[
        "rebased",
        2,
        1,
        1
      ]])
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("is unchanged where the other left it nothing to change, and says no more of what it was", () =>
    Effect.gen(function*() {
      const { said, sink } = yield* recorder
      const { accept, asked, go } = yield* asking
      const { board } = yield* kanban({ accept })
      const named = (m: Kanban): Kanban => ({
        ...m,
        cards: Array.map(m.cards, (c) => (c.id === "a" ? { ...c, name: "A" } : c))
      })
      const updating = yield* Effect.forkChild(Observe.withSink(board.update(named), sink))
      yield* asked
      yield* board.edit(rename("a", "A"), { by: "agent:ada" })
      yield* go
      expect(yield* Fiber.join(updating)).toBe(1)
      expect(said()).toEqual({
        commits: [],
        wide: [{ ...once, ok: true, outcome: "unchanged", attempt: 2, conflicts: 1 }]
      })
    }).pipe(Effect.scoped, Effect.provide(measured)))
})

describe("a change held up by a reader 256 events behind", () => {
  const relook = (name: string): Patch.Patch => [{ op: "replace", path: "/name", value: name }]
  /** A board whose reader took the first event and reads no more: each change tells two, so 128 changes fill it but one. */
  const behind = Effect.gen(function*() {
    const { board } = yield* kanban()
    const reader = yield* Effect.forkChild(Stream.runForEach(board.events, () => Effect.never), {
      startImmediately: true
    })
    yield* Effect.yieldNow
    yield* Effect.forEach(Array.range(1, 128), (i) => board.restyle(relook(`${i}`)), { concurrency: 1, discard: true })
    return { board, reader }
  })
  const turns = Effect.repeat(Effect.yieldNow, { times: 100 })
  const look = { ops: 1, target: "look", by: "user" }

  it.effect("is committed and not ok where it landed, and was interrupted as it told of it", () =>
    Effect.gen(function*() {
      const { said, sink } = yield* recorder
      const { board } = yield* behind
      const held = yield* Effect.forkChild(Observe.withSink(board.restyle(relook("held")), sink))
      yield* turns
      expect(said().wide).toEqual([])
      yield* Fiber.interrupt(held)
      expect(said().wide).toEqual([{ ...once, ok: false, outcome: "committed", ...look, version: 129 }])
      expect(Array.map(said().commits, (c) => c.outcome)).toEqual(["committed"])
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("counts its commit run again once the reader goes", () =>
    Effect.gen(function*() {
      const { said, sink } = yield* recorder
      const { board, reader } = yield* behind
      const first = yield* Effect.forkChild(board.restyle(relook("first")))
      yield* turns
      const next = yield* Effect.forkChild(Observe.withSink(board.restyle(relook("next")), sink))
      yield* turns
      expect(said().wide).toEqual([])
      yield* Fiber.interrupt(reader)
      yield* Fiber.join(first)
      yield* Fiber.join(next)
      expect(said().wide).toEqual([{ ...once, ok: true, outcome: "committed", retries: 1, ...look, version: 130 }])
    }).pipe(Effect.scoped, Effect.provide(measured)))
})

describe("what an event log's sync lands on a board", () => {
  it.effect("is told as a pull of the sync's, one of the model and one of the look", () =>
    Effect.gen(function*() {
      const { said, sink } = yield* recorder
      const { board, state } = yield* boardOn("a")
      yield* wrote(at("z", 0, 5), [...rename("c", "Sea"), ...put("c", "done")])
      yield* Observe.withSink(sync(board), sink)
      expect(yield* until(Effect.map(state, (s) => s.version === 1))).toBe(true)
      expect(said().wide).toEqual([
        {
          ...once,
          request: "Pull",
          ok: true,
          outcome: "committed",
          ops: 2,
          target: "model",
          by: "agent:sync",
          version: 1
        }
      ])
      expect((yield* state).look).toBe(Look.standard)
    }).pipe(Effect.scoped, Effect.provide(inMemory)))
})
