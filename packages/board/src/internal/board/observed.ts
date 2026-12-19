/**
 * What the board says of its changes when a sink takes it (`Observe.INTERACTIVE`, `Observe.WIDE`): a change's tally,
 * made only then and kept as its attempts go (`commit.ts`), and the two events it ends in, a `BoardCommit` and a wide
 * event (`board/commit`). With no sink no tally is made: each site in the commit core pays one comparison, `tally !==
 * undefined`, and the commit runs as it would.
 *
 * A change is prepared outside any transaction and committed in one (`commit.ts`): its tally counts the attempts (each
 * a prepare and a commit: the document moving under it makes it again), the runs of its commit transaction past the
 * first (`Effect.Transaction`'s `attempt`: a `TxRef` another commit wrote between its reads and its commit, or a full
 * bus it waited on with `Effect.txRetry`), the changes it met (a document moved under it at its commit, or a change
 * since its base it cannot be moved past), and the rounds its bindings reacted in.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Match from "effect/Match"
import * as Option from "effect/Option"
import type { Author } from "./boardTypes.ts"

/** The categories a change's events go to: one of them taken, its tally is kept. */
export const SAYS = Observe.INTERACTIVE | Observe.WIDE

/** What a change went through, counted while a sink takes it. */
export interface Tally {
  /** Its attempts: each a prepare and a commit, so 1 unless the document moved under it. */
  attempt: number
  /** Its commit transaction's runs past the first, over every attempt (STM retries). */
  retries: number
  /** Changes it met: the document moved under it at a commit, or a change since its base it cannot be moved past. */
  conflicts: number
  /** The rounds its bindings reacted in, at its last attempt. */
  rounds: number
  /** Moved onto a newer document than it was made on: a patch made against an older version, moved past the rest. */
  rebased: boolean
  /** Refused for another change: made against a base that moved, or removed by a change since. */
  conflicted: boolean
  /** At its last attempt: the operations it lands (its patch, the bindings' reactions with it), its target, its author. */
  ops: number | undefined
  target: "model" | "look" | undefined
  by: Author | undefined
  /** The version it landed at; none until it lands. */
  version: number | undefined
}

/** A change's tally before its first attempt. */
const fresh = (): Tally => ({
  attempt: 0,
  retries: 0,
  conflicts: 0,
  rounds: 0,
  rebased: false,
  conflicted: false,
  ops: undefined,
  target: undefined,
  by: undefined,
  version: undefined
})

/**
 * Another attempt begun: its bindings' rounds counted afresh, and its size, target and author forgotten till it is
 * ready (`prepared`), so an attempt that finds nothing to change or is refused before it is ready says none of an
 * earlier attempt's.
 */
export const begun = (tally: Tally): void => {
  tally.attempt += 1
  tally.rounds = 0
  tally.ops = undefined
  tally.target = undefined
  tally.by = undefined
}

/** The change as an attempt made it ready: its size, target and author. */
export const prepared = (tally: Tally, ops: number, target: "model" | "look", by: Author): void => {
  tally.ops = ops
  tally.target = target
  tally.by = by
}

/** A commit's answer: the version it landed at, or one more change met (the document moved under it). */
export const answered = (tally: Tally, landed: number | undefined): void => {
  if (landed === undefined) tally.conflicts += 1
  else tally.version = landed
}

/** Refused for a change met: counted, and the refusal said to be a conflict. */
export const conflicted = (tally: Tally): void => {
  tally.conflicts += 1
  tally.conflicted = true
}

/**
 * One run of a commit's transaction body: past its transaction's first, a retry counted. The body runs again from
 * the top on every retry, so each run past the first counts once.
 */
export const ran = (tally: Tally): Effect.Effect<void> =>
  Effect.map(Effect.serviceOption(Effect.Transaction), (meta) => {
    if (Option.isSome(meta) && meta.value.attempt > 1) tally.retries += 1
  })

/** A stopwatch on the fiber's clock (a `TestClock` in tests): the ms since it was read. */
export const stopwatch: Effect.Effect<() => number> = /*#__PURE__*/ Effect.map(Clock.Clock, (clock) => {
  const start = clock.currentTimeNanosUnsafe()
  return () => Number(clock.currentTimeNanosUnsafe() - start) / 1_000_000
})

/** How a change came out, as its events say it. */
type Came = "committed" | "rebased" | "refused" | "conflict" | "unchanged" | "interrupted" | "died"

const cameOf = (tally: Tally, exit: Exit.Exit<number, Problem.DiagramError>): Came => {
  if (tally.version !== undefined) return tally.rebased || tally.attempt > 1 ? "rebased" : "committed"
  if (Exit.isSuccess(exit)) return "unchanged"
  if (Cause.hasFails(exit.cause)) return tally.conflicted ? "conflict" : "refused"
  return Cause.hasInterruptsOnly(exit.cause) ? "interrupted" : "died"
}

/** A refusal's reason in one line: the limit it went past, or its first problem's message. */
const saidOf = /*#__PURE__*/ Match.type<Problem.DiagramError["reason"]>().pipe(
  /*#__PURE__*/ Match.tag("TooLarge", (reason) => `${reason.actual} ${reason.limit}, past ${reason.max}`),
  /*#__PURE__*/ Match.tag("Invalid", "Unreadable", (reason) => reason.problems[0].message),
  Match.exhaustive
)

/** Why a change was refused, in one line: its first problem's message, or the limit it went past. */
const reasonOf = (exit: Exit.Exit<number, Problem.DiagramError>): string | undefined => {
  if (Exit.isSuccess(exit)) return undefined
  return Option.match(Cause.findErrorOption(exit.cause), {
    onNone: () => undefined,
    onSome: (error) => saidOf(error.reason)
  })
}

/**
 * A change's events: a `BoardCommit` where it committed or was refused, and its wide event (`board/commit`), ok where
 * the change itself succeeded: one that landed and then failed or was interrupted before it returned is committed,
 * and not ok.
 */
const said = (
  sink: Observe.Sink,
  request: string,
  tally: Tally,
  exit: Exit.Exit<number, Problem.DiagramError>,
  ms: number
): void => {
  const came = cameOf(tally, exit)
  const reason = reasonOf(exit)
  const why = reason === undefined ? {} : { reason }
  if (
    (sink.mask & Observe.INTERACTIVE) !== 0 &&
    (came === "committed" || came === "rebased" || came === "refused" || came === "conflict")
  ) {
    const { attempt, conflicts, retries, rounds } = tally
    sink.emit({ _tag: "BoardCommit", attempt, retries, outcome: came, conflicts, rounds, ms, ...why })
  }
  if ((sink.mask & Observe.WIDE) !== 0) {
    sink.emit({
      _tag: "WideEvent",
      unit: "board/commit",
      ms,
      ok: Exit.isSuccess(exit),
      fields: {
        request,
        outcome: came,
        attempt: tally.attempt,
        retries: tally.retries,
        conflicts: tally.conflicts,
        rounds: tally.rounds,
        ...(tally.ops === undefined ? {} : { ops: tally.ops }),
        ...(tally.target === undefined ? {} : { target: tally.target }),
        ...(tally.by === undefined ? {} : { by: tally.by }),
        ...(tally.version === undefined ? {} : { version: tally.version }),
        ...why
      }
    })
  }
}

/**
 * A change run with a tally (`run`), timed by the fiber's clock, its events handed to `sink` once it ends, however
 * it ends: what `commit.ts`'s `change` runs in place of the plain change while a sink takes `SAYS`.
 */
export const observed = (
  sink: Observe.Sink,
  request: string,
  run: (tally: Tally) => Effect.Effect<number, Problem.DiagramError>
): Effect.Effect<number, Problem.DiagramError> =>
  Effect.flatMap(stopwatch, (lap) => {
    const tally = fresh()
    return Effect.onExit(run(tally), (exit) => Effect.sync(() => said(sink, request, tally, exit, lap())))
  })
