/**
 * `eventLogHlcConvergenceLaw` (spec 07 §3, law 2; `EcosystemLaws`): two boards made under `BoardEventLog.layer` over
 * one in-memory event log edit the same document at once, each before either syncs, then sync while the first holds
 * a drag on a part no edit touches. The law replays the log itself, as spec 04 §3.2 and spec 07 §2.3 say every
 * replica must: in time order (wall time, then counter, then replica), each patch applied and asked of the page's
 * `accept`. It holds where both boards' models are `Equal` to that replay and to each other, at least one edit is
 * refused there (else the scenario checks nothing), the first board pulled the second's edits with its drag in hand
 * and still holds it, and the log's compaction (`BoardEventLog.compact`) keeps the events in time order and replays
 * to the same model.
 *
 * @stability unstable
 */
import * as Board from "@effect-diagram/board/Board"
import * as BoardEventLog from "@effect-diagram/board/EventLog"
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import type * as Scope from "effect/Scope"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { hands, pressOn } from "../internal/testing/interaction.ts"
import { guarded, outcome } from "../internal/testing/run.ts"
import { isDragging } from "../internal/testing/tags.ts"
import type { LawError } from "./models.ts"

const LAW = "eventLogHlcConvergenceLaw"

/** The document the law's boards edit. */
const DOCUMENT = "law-document"

/**
 * What the law's two boards do: the model both start from, each board's edits (each a change of the model as it
 * stands, `Board.update`), made before either syncs, the page's `accept` on both, and a part of the first board's no
 * edit touches, held in a drag while the boards sync. The edits must include one the page accepts on its own board
 * and refuses once it is replayed after the other board's.
 * @stability unstable
 */
export interface Convergence<M> {
  readonly model: M
  readonly edits: readonly [ReadonlyArray<(model: M) => M>, ReadonlyArray<(model: M) => M>]
  readonly accept: (change: Board.Change<M>) => Board.AcceptResult
  readonly held: string
}

/**
 * The event log the law checks: its store, its sync and its compaction, `BoardEventLog`'s own unless a test plants a
 * mutant.
 * @stability unstable
 */
export interface EventLogParts {
  readonly layer: Layer.Layer<Board.Persistence, never, EventLog.EventLog>
  readonly sync: <M>(
    board: Board.Board<M>,
    options: { readonly documentId: string }
  ) => Effect.Effect<void, never, Scope.Scope | EventLog.EventLog>
  readonly compact: (events: ReadonlyArray<BoardEventLog.DiagramEvent>) => ReadonlyArray<BoardEventLog.DiagramEvent>
}

const OWN: EventLogParts = {
  layer: BoardEventLog.layer,
  sync: BoardEventLog.sync,
  compact: BoardEventLog.compact
}

/** A logged event that patched the model, and the page's refusal, each told by tag; taken from the proxy once, here. */
const { $is: isLogged } = /*#__PURE__*/ Data.taggedEnum<BoardEventLog.DiagramEvent>()
const isModelPatched = /*#__PURE__*/ isLogged("ModelPatched")
const { $is: isAnswer } = /*#__PURE__*/ Data.taggedEnum<Board.AcceptResult>()
const isReject = /*#__PURE__*/ isAnswer("Reject")

/** Events in time order, as the law reads the specs: wall time, then counter, then replica. */
const byTime: Order.Order<BoardEventLog.DiagramEvent> = /*#__PURE__*/ Order.combineAll([
  /*#__PURE__*/ Order.mapInput(Order.Number, (e: BoardEventLog.DiagramEvent) => e.payload.hlc.wallMs),
  /*#__PURE__*/ Order.mapInput(Order.Number, (e: BoardEventLog.DiagramEvent) => e.payload.hlc.logical),
  /*#__PURE__*/ Order.mapInput(Order.String, (e: BoardEventLog.DiagramEvent) => e.payload.hlc.replicaId)
])

/** Whether events stand in time order. */
const inTimeOrder = (events: ReadonlyArray<BoardEventLog.DiagramEvent>): boolean =>
  Array.every(Array.zip(events, Array.drop(events, 1)), ([a, b]) => byTime(a, b) <= 0)

/**
 * The log's model edits replayed by the law: in time order from the scenario's model, each patch applied and asked of
 * `accept`, one that does not apply or that `accept` refuses skipped; and how many `accept` refused.
 */
const replayed = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  scenario: Convergence<M>,
  events: ReadonlyArray<BoardEventLog.DiagramEvent>
) =>
  Array.reduce(Array.sort(events, byTime), { model: scenario.model, refused: 0 }, (now, event) => {
    if (!isModelPatched(event)) return now
    const patch = event.payload.patch
    const next = Patch.apply(diagram)(now.model, patch)
    if (Result.isFailure(next)) return now
    const answer = scenario.accept({ target: "model", patch, by: "user", next: next.success })
    return isReject(answer) ? { ...now, refused: now.refused + 1 } : { ...now, model: next.success }
  })

/** One in-memory event log: a journal and an identity, under the log and its registry. */
const inMemory = (): Layer.Layer<EventLog.EventLog | EventLog.Registry> =>
  EventLog.layerEventLog.pipe(
    Layer.provide(EventJournal.layerMemory),
    Layer.provide(
      Layer.succeed(
        EventLog.Identity,
        EventLog.Identity.of({ publicKey: "eventLogHlcConvergenceLaw", privateKey: Redacted.make(new Uint8Array(32)) })
      )
    )
  )

/** Waits, a bounded number of turns, till `done` holds, each turn after both boards settle; whether it came to. */
const until = (settle: Effect.Effect<void>, done: Effect.Effect<boolean>, turns = 200): Effect.Effect<boolean> =>
  Effect.gen(function*() {
    for (let turn = 0; turn < turns; turn++) {
      yield* settle
      if (yield* done) return true
      yield* Effect.yieldNow
    }
    return false
  })

/** The law's run over one event log: the boards made, edited, a drag begun on the first, both synced, then judged. */
const checked = <M, E>(diagram: Diagram.Diagram<M, E>, scenario: Convergence<M>, parts: EventLogParts) =>
  Effect.gen(function*() {
    const accept = (change: Board.Change<M>) => Effect.succeed(scenario.accept(change))
    // Each board under a store of its own, as a page that provides the layer to each board.
    const made = (replica: string) =>
      Effect.flatMap(
        Layer.build(parts.layer),
        (store) =>
          Effect.provideContext(
            Board.makeRecorded(diagram)(scenario.model, { accept, animate: false, replica }),
            store
          )
      )
    const a = yield* made("a")
    const b = yield* made("b")
    for (const [tested, edits] of [[a, scenario.edits[0]], [b, scenario.edits[1]]] as const) {
      for (const edit of edits) yield* tested.board.update(edit)
      yield* tested.settle
    }
    const hand = hands(a)
    const at = pressOn((yield* hand.state).scene, scenario.held)
    if (Option.isNone(at)) return yield* outcome(LAW, `the first board draws no ${scenario.held} to press`)
    yield* hand.pointer("Down", at.value)
    yield* hand.pointer("Move", { x: at.value.x + 18, y: at.value.y + 18 })
    const dragging = Effect.map(
      hand.state,
      (s) => isDragging(s.interaction) && s.interaction.part === scenario.held
    )
    if (!(yield* dragging)) return yield* outcome(LAW, `a press and a move on ${scenario.held} did not start a drag`)
    const before = (yield* hand.state).model
    yield* parts.sync(b.board, { documentId: DOCUMENT })
    yield* parts.sync(a.board, { documentId: DOCUMENT })
    const events = yield* BoardEventLog.events(DOCUMENT)
    const expected = replayed(diagram, scenario, events)
    const models = Effect.all([SubscriptionRef.get(a.board.state), SubscriptionRef.get(b.board.state)], {
      concurrency: 1
    }).pipe(Effect.map(([sa, sb]) => [sa.model, sb.model] as const))
    const settle = Effect.andThen(a.settle, b.settle)
    yield* until(settle, Effect.map(models, ([ma, mb]) => Equal.equals(ma, expected.model) && Equal.equals(mb, ma)))
    const [ma, mb] = yield* models
    // The log's own order, and the reverse of time order, which a compaction that keeps its input's order keeps.
    const compacted = Array.map([events, Array.reverse(Array.sort(events, byTime))], parts.compact)
    const broke = expected.refused === 0
      ? "no edit is refused when the log is replayed: the scenario checks nothing"
      : !Equal.equals(ma, mb)
      ? "the two boards do not agree once both have synced"
      : !Equal.equals(ma, expected.model)
      ? "the boards agree, but not with the log replayed in time order with accept asked of each edit"
      : Equal.equals(before, ma)
      ? "the first board pulled nothing while its drag was in hand: the drag checks nothing"
      : !(yield* dragging)
      ? `the first board's drag on ${scenario.held}, a part no edit touches, ended when it pulled`
      : !Array.every(compacted, inTimeOrder)
      ? "the log's compaction does not keep the events in time order"
      : !Array.every(compacted, (kept) => Equal.equals(replayed(diagram, scenario, kept).model, expected.model))
      ? "the log's compaction replays to another model"
      : undefined
    yield* hand.key("Escape")
    return yield* outcome(LAW, broke, { a: ma, b: mb, expected: expected.model, events })
  })

/**
 * Checks `parts` (`BoardEventLog`'s own by default) on `diagram` as `scenario` says (see the module). Run it under a
 * `TestClock` or a live one: the boards play no motion, and every wait is bounded by turns, not by time.
 * @stability unstable
 */
export const eventLogHlcConvergenceLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  scenario: Convergence<M>,
  parts: EventLogParts = OWN
): Effect.Effect<void, LawError, Text.TextMetrics> =>
  guarded(
    LAW,
    Effect.scoped(Effect.gen(function*() {
      const log = yield* Layer.build(inMemory())
      return yield* Effect.provideContext(checked(diagram, scenario, parts), log)
    }))
  )
