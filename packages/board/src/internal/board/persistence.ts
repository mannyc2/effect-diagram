/**
 * Where a board keeps its commits (`Board.Persistence`): each change to the model or the look, with its time on the
 * replica's hybrid logical clock, appended as it lands; and every entry kept, in clock order, then each new one as it
 * comes. The board reads the service optionally (PAT-03); `layerMemory` keeps the entries in memory, and M3's event
 * log keeps them in an Effect `EventLog`.
 *
 * The memory store subscribes before it reads: its append and a reader's subscribe-and-read are each one transaction,
 * so an entry appended while a reader starts is either among the kept ones the reader reads or in its subscription,
 * never both and never neither. `v2/p4-board`'s store read the kept entries first and subscribed only once they were
 * told, and lost every entry appended in between.
 */
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import * as Tracer from "effect/Tracer"
import * as TxPubSub from "effect/TxPubSub"
import * as TxQueue from "effect/TxQueue"
import * as TxRef from "effect/TxRef"
import type { Author } from "./boardTypes.ts"
import * as Hlc from "./hlc.ts"

/** One kept edit: its clock time, its patch, whether it changed the model or the look, and who made it. */
export interface Entry {
  readonly hlc: Hlc.Hlc
  readonly patch: Patch.Patch
  readonly target: "model" | "look"
  /** Who made the edit (`Change.by`); absent, the user. */
  readonly by?: Author | undefined
}

/** An entry on its way to the store (`Live.outbox`), with the span its commit landed in, where a trace holds one. */
export interface Outgoing {
  readonly entry: Entry
  readonly origin: Tracer.AnySpan | undefined
}

/**
 * The span the entry a store appends was committed in (`Outgoing`), given to the store's `append` by the board: what
 * an event log's sync links the round that takes the entry in to (`EventLog.sync`). None where no trace holds one.
 */
export class Origin extends /*#__PURE__*/ Context.Reference<Tracer.AnySpan | undefined>(
  "~effect-diagram/board/Origin",
  { defaultValue: () => undefined }
) {}

/**
 * The span the fiber is in, by its ids alone, as an entry may wait long for a sync and a span kept would keep all it
 * ended with; none outside a span, or in one the tracer made off (its ids `"noop"`).
 */
export const spanNow: Effect.Effect<Tracer.AnySpan | undefined> = /*#__PURE__*/ Effect.contextWith(
  (context: Context.Context<never>) => {
    const span = Context.getOrUndefined(context, Tracer.ParentSpan)
    if (span === undefined || span.traceId === "noop" || span.spanId === "noop") return Effect.undefined
    const { sampled, spanId, traceId } = span
    return Effect.succeed(Tracer.externalSpan({ traceId, spanId, sampled }))
  }
)

/** Where a board keeps its commits, when the host provides one (read optionally, PAT-03). */
export class Persistence extends /*#__PURE__*/ Context.Service<Persistence, {
  readonly append: (entry: Entry) => Effect.Effect<void>
  /**
   * Every entry kept, in clock order, then each one appended later: none lost and none told twice, an entry appended
   * while the kept ones are read included (the store subscribes before it reads).
   */
  readonly entries: Stream.Stream<Entry>
}>()("~effect-diagram/board/Persistence") {}

/** Entries in clock order (`Hlc.Order`). */
const byClock = (entries: ReadonlyArray<Entry>): ReadonlyArray<Entry> =>
  Array.sort(entries, (a: Entry, b: Entry) => Hlc.Order(a.hlc, b.hlc))

/**
 * A store in memory: every entry kept, in clock order, then each one appended after the reader subscribed. The
 * subscription and the read are one transaction, and so is each append, so no append falls between them. What
 * `layerMemory` provides, and what the event log's store keeps (`EventLog.layer`).
 */
export const makeMemory: Effect.Effect<Persistence["Service"]> = /*#__PURE__*/ Effect.gen(function*() {
  const kept = yield* TxRef.make<ReadonlyArray<Entry>>([])
  const fresh = yield* TxPubSub.unbounded<Entry>()
  const reading = Effect.acquireRelease(
    Effect.tx(Effect.gen(function*() {
      const queue = yield* TxPubSub.acquireSubscriber(fresh)
      return { queue, all: yield* TxRef.get(kept) }
    })),
    ({ queue }) => Effect.tx(TxPubSub.releaseSubscriber(fresh, queue))
  )
  return Persistence.of({
    append: (entry) =>
      Effect.tx(
        Effect.andThen(TxRef.update(kept, (all) => [...all, entry]), Effect.asVoid(TxPubSub.publish(fresh, entry)))
      ),
    entries: Stream.unwrap(
      Effect.map(
        reading,
        ({ all, queue }) =>
          Stream.concat(Stream.fromIterable(byClock(all)), Stream.fromEffectRepeat(TxQueue.take(queue)))
      )
    )
  })
})

/** A store in memory (`makeMemory`). */
export const layerMemory: Layer.Layer<Persistence> = /*#__PURE__*/ Layer.effect(Persistence, makeMemory)
