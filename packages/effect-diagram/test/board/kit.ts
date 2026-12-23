/**
 * A kanban board for the commit core's tests, made by the board's own `make` so a test can plant a mutant at its
 * seams (`Seams`): how a change commits, how a mark names the history, how a drag meets a change.
 * Its changes are named by what they touch: A renames the column Todo, B moves the card docs, and a retitle names the
 * card docs, so the model says which changes stand.
 */
import * as Board from "effect-diagram/Board"
import type * as Patch from "effect-diagram/Patch"
import type * as Text from "effect-diagram/Text"
import { Kanban } from "effect-diagram/types/kanban"
import type { Model_ } from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as TxPubSub from "effect/TxPubSub"
import * as TxQueue from "effect/TxQueue"
import * as Boards from "../../../board/src/internal/board/board.ts"
import * as Commits from "../../../board/src/internal/board/commit.ts"
import type { Commit, Live, Log, Outcome } from "../../../board/src/internal/board/live.ts"
import { publish } from "../../../board/src/internal/board/live.ts"

/** Whether an event tells an edit. */
const isEdited = /*#__PURE__*/ Data.taggedEnum<Board.Event>().$is("Edited")

/** A commit's outcome over any model, so its guard narrows one over the model at hand. */
interface OutcomeOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: Outcome<this["A"]>
}

/** Whether a commit landed. */
const isLanded = /*#__PURE__*/ Data.taggedEnum<OutcomeOf>().$is("Landed")

export type Model = Model_

/** The paths the named changes touch: the column Todo's name, the card docs's column and its name. */
export const RENAME = "/columns/todo/name"
export const MOVE = "/cards/docs/column"
export const RETITLE = "/cards/docs/name"

/** A: renames the column Todo. */
export const rename = (name: string): Patch.Patch => [{ op: "replace", path: RENAME, value: name }]
/** B: moves the card docs into a column. */
export const move = (column: string): Patch.Patch => [{ op: "replace", path: MOVE, value: column }]
/** Names the card docs. */
export const retitle = (name: string): Patch.Patch => [{ op: "replace", path: RETITLE, value: name }]

const docs = (m: Model) => Option.getOrUndefined(Array.findFirst(m.cards, (c) => c.id === "docs"))
/** What the named changes left: the column Todo's name, the card docs's column and its name. */
export const named = (m: Model) => ({
  todo: Option.getOrUndefined(Array.findFirst(m.columns, (c) => c.id === "todo"))?.name,
  column: docs(m)?.column,
  title: docs(m)?.name,
  assigned: docs(m)?.assigned
})

/** A board under test: the board, its live context, and every event it told so far, oldest first (its log). */
export interface Made {
  readonly board: Board.Board<Model>
  readonly live: Live<Model, unknown>
  readonly told: Effect.Effect<ReadonlyArray<Board.Event>>
}

/** The guide's kanban as a board that plays no transitions, with `options` and the mutants planted at `seams`. */
export const made = (
  options: Board.Options<Model> = {},
  seams: Boards.Seams = {}
): Effect.Effect<Made, never, Scope.Scope | Text.TextMetrics> =>
  Effect.gen(function*() {
    const log: Log = { events: yield* TxQueue.unbounded<Board.Event>(), told: [], frames: [] }
    const { board, live } = yield* Boards.make(Kanban, Kanban.guide.example, { animate: false, ...options }, log, seams)
    const told = Effect.map(TxQueue.clear(log.events), (fresh) => {
      log.told.push(...fresh)
      return [...log.told]
    })
    return { board, live, told }
  })

/** The versions of the edits told, in the order told. */
export const edits = (events: ReadonlyArray<Board.Event>): ReadonlyArray<number> =>
  Array.flatMap(events, (e) => (isEdited(e) ? [e.version] : []))

/** A change held in the page's `accept` until the test lets it go: `entered` once it is asked; how often it was. */
export interface Gate {
  readonly entered: Deferred.Deferred<void>
  readonly release: Deferred.Deferred<void>
  asked: number
}

export const gate: Effect.Effect<Gate> = Effect.gen(function*() {
  return { entered: yield* Deferred.make<void>(), release: yield* Deferred.make<void>(), asked: 0 }
})

/** The page's `accept`: a change whose first path names a gate waits in it until let go; every other one passes. */
export const holding =
  (gates: Readonly<Record<string, Gate>>) => (change: Board.Change<Model>): Effect.Effect<Board.AcceptResult> =>
    Effect.gen(function*() {
      const held = gates[change.patch[0]?.path ?? ""]
      if (held === undefined) return Board.accepted
      held.asked += 1
      yield* Deferred.succeed(held.entered, undefined)
      yield* Deferred.await(held.release)
      return Board.accepted
    })

/**
 * Whether `wait` ends (in any way) within `turns` turns of the scheduler: a bound, with no clock, on what fibers that
 * can run get done meanwhile. A fiber that cannot run, waiting on a lock, never does.
 */
export const within = <A, E>(wait: Effect.Effect<A, E>, turns = 10_000): Effect.Effect<boolean> =>
  Effect.raceFirst(
    Effect.as(Effect.exit(wait), true),
    Effect.as(Effect.repeat(Effect.yieldNow, { times: turns }), false)
  )

/**
 * `v2/p4-board`'s commit, split (the wedge the survey inferred at land.ts:183-189): the document in one transaction,
 * the event and the state after it, `between` run in the gap. An interrupt there leaves the document landed and the
 * event and the state behind.
 */
export const split = (between: (patch: Patch.Patch) => Effect.Effect<void>): Commit => (live, p) =>
  Effect.gen(function*() {
    const outcome = yield* Effect.tx(Commits.written(live, p))
    yield* between(p.patch)
    yield* Effect.tx(Commits.announced(live, p, outcome))
    const hoverGone = yield* publish(live)
    return isLanded(outcome) ? { ...outcome, hoverGone } : outcome
  })

/** `n` events no change made, told on a board's bus: a reader that does not read them has room for that many fewer. */
export const crowd = (live: Live<Model, unknown>, n: number): Effect.Effect<void> =>
  Effect.asVoid(
    Effect.repeat(TxPubSub.publish(live.bus, { _tag: "Drawn", version: -1, provisional: false }), { times: n - 1 })
  )

/** Waits, never to go on, the first time it runs, `reached` then; later it passes at once. */
export const once = (reached: Deferred.Deferred<void>): Effect.Effect<void> => {
  const state = { first: true }
  return Effect.suspend(() => {
    if (!state.first) return Effect.void
    state.first = false
    return Effect.andThen(Deferred.succeed(reached, undefined), Effect.never)
  })
}

/** The board's own commit, then `wait`: just after the commit. */
export const justAfter = (wait: Effect.Effect<void>): Commit => (live, p) =>
  Effect.tap(Commits.commit(live, p), () => wait)

/**
 * `v2/p4-board`'s append (land.ts:205-207): the store's entry offered after the commit, outside its transaction, `wait`
 * run before it. An interrupt there loses the entry.
 */
export const appendedAfter = (wait: Effect.Effect<void>): Commit => (live, p) =>
  Effect.gen(function*() {
    const outcome = yield* Commits.commit({ ...live, outbox: undefined }, p)
    yield* wait
    if (isLanded(outcome) && live.outbox !== undefined) {
      const entry = { hlc: outcome.doc.hlc, patch: p.patch, target: p.target, by: p.by }
      yield* TxQueue.offer(live.outbox, { entry, origin: undefined })
    }
    return outcome
  })
