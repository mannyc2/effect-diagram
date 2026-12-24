/**
 * A document's events replayed, as every replica replays them (spec 07 §2.3): from the newest snapshot, else the
 * document the board was made with, each patch after it in time order applied and asked of the page's `accept` again,
 * so an edit the page refuses once it comes after another replica's is skipped on every replica alike. And a
 * document's events compacted (`compact`): the newest snapshot and every event after it, in time order, which a log
 * replays as they come (`EventLog.groupCompaction` keeps the order it is written in).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import type * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import { type Change, isRejected } from "../board/boardTypes.ts"
import type { Live } from "../board/live.ts"
import type { On } from "../board/positions.ts"
import { apply } from "../board/rebase.ts"
import { authorOf, byTime, type DiagramEvent, isEvent, SnapshotBody } from "./events.ts"

/** Whether an event is a snapshot. */
const isSnapshot = /*#__PURE__*/ isEvent("SnapshotCompacted")
const isModelPatched = /*#__PURE__*/ isEvent("ModelPatched")
const isLookPatched = /*#__PURE__*/ isEvent("LookPatched")

/**
 * A document's events compacted: the newest snapshot and every event after it, in time order (`byTime`); every event,
 * in time order, where there is no snapshot. What a log keeps of a document when it compacts it.
 */
export const compact = (events: ReadonlyArray<DiagramEvent>): ReadonlyArray<DiagramEvent> => {
  const inOrder = Array.sort(events, byTime)
  return Option.match(Array.findLastIndex(inOrder, isSnapshot), {
    onNone: () => inOrder,
    onSome: (newest) => Array.drop(inOrder, newest)
  })
}

const decodeBody = /*#__PURE__*/ Schema.decodeUnknownOption(SnapshotBody)

/** What a snapshot holds, as the board's document: none where it does not decode as one of the board's type. */
const restored = <M, E>(live: Live<M, E>, event: DiagramEvent): Option.Option<On<M>> =>
  isSnapshot(event)
    ? Option.flatMap(
      decodeBody(event.payload.snapshot),
      (body) =>
        Option.map(Schema.decodeUnknownOption(live.diagram.schema)(body.model), (model) => ({ model, look: body.look }))
    )
    : Option.none()

/** Where a replay starts: past the newest snapshot that decodes, from what it holds; else from the board's first. */
const startOf = <M, E>(live: Live<M, E>, events: ReadonlyArray<DiagramEvent>) =>
  Option.getOrElse(
    Array.findLast(events, (event, i) => Option.map(restored(live, event), (on) => ({ on, from: i + 1 }))),
    () => ({ on: live.made, from: 0 })
  )

/** What a replay leaves: the model and the look, and whether the log said anything of the look. */
export interface Replayed<M> extends On<M> {
  readonly restyled: boolean
}

/**
 * A step of the log's work, told to `sink` as an `EventLogSync` of what `said` makes of its answer once it has one: one
 * that is stopped on the way is not told.
 */
export const synced = <A>(
  sink: Observe.Sink | undefined,
  said: (a: A) => Omit<Extract<Observe.Event, { readonly _tag: "EventLogSync" }>, "_tag" | "ms">
) =>
  Observe.told<A, never>(
    sink,
    (exit, ms) => Exit.isSuccess(exit) ? { _tag: "EventLogSync", ...said(exit.value), ms } : []
  )

/**
 * What a document's events leave, replayed in `order`: from where they start (`startOf`), each patch applied to what
 * the ones before it left and, where `accepts`, asked of the page's `accept` as its author's (`by`; absent, the
 * user's); one that does not apply or that the page refuses is skipped. The look counts as the log's (`restyled`) once
 * a snapshot or a look's patch says anything of it; else it is the host's, whose live theme the replay leaves alone.
 * Said to `sink`, where it takes `Observe.INTERACTIVE`, as an `EventLogSync` (`replay`): the patches replayed, those
 * skipped (`conflicts`), and its time.
 */
export const replay = <M, E>(
  live: Live<M, E>,
  events: ReadonlyArray<DiagramEvent>,
  order: Order.Order<DiagramEvent>,
  accepts: boolean,
  sink?: Observe.Sink
): Effect.Effect<Replayed<M>> =>
  Effect.gen(function*() {
    const inOrder = Array.sort(events, order)
    const start = startOf(live, inOrder)
    let now: On<M> = start.on
    let replayed = 0
    let skipped = 0
    for (const event of Array.drop(inOrder, start.from)) {
      if (isSnapshot(event)) continue
      replayed += 1
      const target = isModelPatched(event) ? "model" : "look"
      const by = authorOf(event.payload.by)
      const patch = event.payload.patch
      const applied = apply(live.diagram, now, target, patch)
      if ("error" in applied) {
        skipped += 1
        continue
      }
      const change: Change<M> = target === "model"
        ? { target, patch, by, next: applied.model }
        : { target, patch, by, next: applied.look }
      const answer = accepts && live.accept !== undefined ? yield* live.accept(change) : undefined
      if (answer !== undefined && isRejected(answer)) {
        skipped += 1
        continue
      }
      now = { model: applied.model, look: applied.look }
    }
    const restyled = start.from > 0 || Array.some(inOrder, isLookPatched)
    return { on: { ...now, restyled }, replayed, skipped }
  }).pipe(
    synced(sink, ({ replayed, skipped }) => ({ op: "replay", entries: replayed, conflicts: skipped })),
    Effect.map(({ on }) => on)
  )
