/**
 * What an event log's boards share (`EventLog.layer`'s stores and `sync`): every event of the board's the log heard,
 * and each replica's document, the entries its board made while no sync ran, and the pulls it landed. One for each
 * log: it rides in the context of the handlers it registers for `DiagramEvents` with the log's `Registry` (a log dies
 * writing an event no handler takes), where every later store and sync on the log finds it. A sync wakes for a local
 * write and a remote's alike: a remote's is told by its handler, a local write's once the journal commits it (`write`),
 * never before, as the log runs a handler before its journal commits and a write that fails there is in no log.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Look from "@effect-diagram/scene/Look"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import type * as Scope from "effect/Scope"
import type * as Tracer from "effect/Tracer"
import * as TxPubSub from "effect/TxPubSub"
import * as TxRef from "effect/TxRef"
import { stopwatch } from "../board/observed.ts"
import { type Entry, Origin, type Outgoing } from "../board/persistence.ts"
import { type DiagramEvent, DiagramEvents, eventOf, keyAt, keyOf, schema } from "./events.ts"
import { compact } from "./replay.ts"

/** A board's replica, as the log's stores and syncs know it. */
export interface Replica {
  /** The document a sync binds the replica to; none while no sync runs. */
  readonly document: string | undefined
  /** The entries the replica's board made while no sync ran, oldest first: the next sync writes them. */
  readonly held: ReadonlyArray<Outgoing>
  /** The pulls the replica's board landed (`sync`): its commits that offered the store no entry. */
  readonly pulls: number
  /** The board a sync first bound the replica for: no other board's sync may take its id. */
  readonly board?: Syncer | undefined
}

const UNBOUND: Replica = { document: undefined, held: [], pulls: 0 }

/** A board as a sync binds it: what it was made with, where its replay starts. */
export interface Syncer {
  readonly made: { readonly model: unknown; readonly look: Look.Look }
}

/**
 * What the log's syncs hear: an event of the board's the log took, a local write's or a remote's; or an entry of a
 * replica's the log refused to write (`write`), so its sync stops waiting for it.
 */
export type Heard = DiagramEvent | { readonly _tag: "WriteRefused"; readonly entry: Entry }

/** Whether what a sync heard is an entry the log refused to write. */
export const isRefused = /*#__PURE__*/ Data.taggedEnum<Heard>().$is("WriteRefused")

/** What a sync hears (`Heard`), with the span its commit landed in: a local write's alone (`Origin`). */
export interface Telling {
  readonly heard: Heard
  readonly origin: Tracer.AnySpan | undefined
}

/** The log's hub. */
export class Hub extends /*#__PURE__*/ Context.Service<Hub, {
  /** Every event of the board's the log took, as its handler heard it, and every entry it refused to write. */
  readonly heard: TxPubSub.TxPubSub<Telling>
  /** Each replica, by its id. */
  readonly replicas: TxRef.TxRef<ReadonlyMap<string, Replica>>
  /** Each document's start, by its id: the model and look the first board a sync bound to it was made with. */
  readonly starts: TxRef.TxRef<ReadonlyMap<string, Syncer["made"]>>
  /** The events of local writes on their way to the journal, by key (`keyOf`): their handlers tell no sync of them. */
  readonly writing: TxRef.TxRef<ReadonlySet<string>>
}>()("~effect-diagram/board/EventLog/Hub") {}

type Registry = EventLog.Registry["Service"]

/**
 * The handlers of the board's events, each telling the hub what it heard: a local write's, not yet (`write`). They are
 * registered with `Registry.registerHandlerUnsafe`, a public member of the service, rather than by `EventLog.group`:
 * the look for a hub and the registration are one synchronous step (`hubOf`), which a layer built between them would
 * break; and a handler holds the hub alone, where a group's holds the whole context it is built in.
 */
const register = (registry: Registry, hub: Hub["Service"]): void => {
  const context = Context.make(Hub, hub)
  for (const event of Record.values(DiagramEvents.events)) {
    registry.registerHandlerUnsafe({
      event: event.tag,
      handler: {
        event,
        context,
        handler: ({ payload }) =>
          Option.match(eventOf(event.tag, payload), {
            onNone: () => Effect.void,
            onSome: (heard) =>
              Effect.tx(Effect.flatMap(
                TxRef.get(hub.writing),
                (writing) =>
                  writing.has(keyOf(heard))
                    ? Effect.void
                    : Effect.asVoid(TxPubSub.publish(hub.heard, { heard, origin: undefined }))
              ))
          })
      }
    })
  }
}

/**
 * A document's events compacted (`compact`) and written in the order kept; said, where the sink in effect (read once
 * for the document) takes `Observe.INTERACTIVE`, as an `EventLogSync` (`compact`: the events kept, and its time).
 */
const compacted = (events: ReadonlyArray<DiagramEvent>, write: (event: DiagramEvent) => Effect.Effect<void>) =>
  Effect.gen(function*() {
    const sink = yield* Observe.bound(Observe.INTERACTIVE)
    const lap = sink === undefined ? undefined : yield* stopwatch
    const kept = compact(events)
    yield* Effect.forEach(kept, write, { concurrency: 1, discard: true })
    if (sink !== undefined && (sink.mask & Observe.INTERACTIVE) !== 0 && lap !== undefined) {
      sink.emit({ _tag: "EventLogSync", op: "compact", entries: kept.length, ms: lap() })
    }
  })

/** The log's compaction of each document's events (`compacted`), written in the order it keeps them. */
const compaction = (registry: Registry): Layer.Layer<never> =>
  EventLog.groupCompaction(
    DiagramEvents,
    ({ events, write }) => compacted(events, (event) => write(event._tag, event.payload))
  ).pipe(
    Layer.provide(Layer.succeed(EventLog.Registry, registry))
  )

/**
 * The log's hub: the one its handlers carry, else a new one, its handlers and its compaction registered with the log's
 * `Registry` (the look and the registration one synchronous step, so two stores starting at once make one). A defect
 * where the log has no `Registry`, or where another's handlers take the board's events.
 */
export const hubOf: Effect.Effect<Hub["Service"], never, Scope.Scope> = /*#__PURE__*/ Effect.gen(function*() {
  const registry = yield* Effect.serviceOption(EventLog.Registry)
  if (Option.isNone(registry)) {
    return yield* Effect.die("BoardEventLog reads the event log's Registry, which EventLog.layerEventLog provides")
  }
  const fresh = Hub.of({
    heard: yield* TxPubSub.unbounded<Telling>(),
    replicas: yield* TxRef.make<ReadonlyMap<string, Replica>>(new Map()),
    starts: yield* TxRef.make<ReadonlyMap<string, Syncer["made"]>>(new Map()),
    writing: yield* TxRef.make<ReadonlySet<string>>(new Set())
  })
  const found = yield* Effect.sync(() => {
    const handler = registry.value.handlers.get("ModelPatched")
    if (handler !== undefined) {
      return Option.map(Context.getOption(handler.context, Hub), (hub) => ({ hub, made: false }))
    }
    register(registry.value, fresh)
    return Option.some({ hub: fresh, made: true })
  })
  if (Option.isNone(found)) {
    return yield* Effect.die("another handler takes the board's events (DiagramEvents) on this event log")
  }
  if (found.value.made) yield* Layer.build(compaction(registry.value))
  return found.value.hub
})

/** The replica's record, as the hub has it, or an unbound one. */
export const replicaOf = (all: ReadonlyMap<string, Replica>, id: string): Replica => all.get(id) ?? UNBOUND

const withReplica = (all: ReadonlyMap<string, Replica>, id: string, f: (replica: Replica) => Replica) =>
  new Map(all).set(id, f(replicaOf(all, id)))

/** Where a store sends an entry: the document its replica is bound to; else none, the entry held for the next sync. */
export const route = (hub: Hub["Service"], entry: Entry): Effect.Effect<string | undefined> =>
  Effect.flatMap(Origin, (origin) =>
    Effect.tx(TxRef.modify(hub.replicas, (all) => {
      const id = entry.hlc.replicaId
      const document = replicaOf(all, id).document
      if (document !== undefined) return [document, all]
      return [undefined, withReplica(all, id, (r) => ({ ...r, held: [...r.held, { entry, origin }] }))]
    })))

/**
 * What is wrong with binding a board's replica to `document`, if anything: another board took its id (each board on a
 * log needs its own, `Board.Options.replica`), a sync of it already runs, or the document's boards started from
 * another model or look than this one's.
 */
const misuse = (replica: Replica, start: Syncer["made"] | undefined, id: string, board: Syncer) => {
  if (replica.board !== undefined && replica.board !== board) {
    return `replica ${id} is another board's: each board on one event log needs its own replica id`
  }
  if (replica.document !== undefined) {
    return `board ${id} already syncs document ${replica.document}: one sync at a time`
  }
  const same = start === undefined ||
    (Equal.equals(start.model, board.made.model) && Equal.equals(start.look, board.made.look))
  return same ? undefined : `board ${id} starts from another model or look than the document's other boards`
}

/**
 * A replica bound to `document` for a sync of `board`: the entries held for it, taken. A defect where another board
 * took the replica's id, a sync of it already runs, or the document's boards started from another model or look.
 */
export const bind = (
  hub: Hub["Service"],
  id: string,
  document: string,
  board: Syncer
): Effect.Effect<ReadonlyArray<Outgoing>> =>
  Effect.tx(Effect.gen(function*() {
    const all = yield* TxRef.get(hub.replicas)
    const starts = yield* TxRef.get(hub.starts)
    const replica = replicaOf(all, id)
    const wrong = misuse(replica, starts.get(document), id, board)
    if (wrong !== undefined) return yield* Effect.die(wrong)
    yield* TxRef.set(hub.replicas, withReplica(all, id, (r) => ({ ...r, document, held: [], board })))
    if (!starts.has(document)) yield* TxRef.set(hub.starts, new Map(starts).set(document, board.made))
    return replica.held
  }))

/** A replica let go by its sync: its board's entries held for the next. */
export const unbind = (hub: Hub["Service"], id: string): Effect.Effect<void> =>
  Effect.tx(TxRef.update(hub.replicas, (all) => withReplica(all, id, (r) => ({ ...r, document: undefined }))))

/** One more pull landed on the replica's board. */
export const pulled = (hub: Hub["Service"], id: string): Effect.Effect<void> =>
  Effect.tx(TxRef.update(hub.replicas, (all) => withReplica(all, id, (r) => ({ ...r, pulls: r.pulls + 1 }))))

const toggled = (all: ReadonlySet<string>, key: string, on: boolean): ReadonlySet<string> => {
  const next = new Set(all)
  if (on) next.add(key)
  else next.delete(key)
  return next
}

/**
 * An entry written to the log as its document's event, at its time; whether the log took it (`written`). The sink in
 * effect is read once for the write: one that takes `Observe.INTERACTIVE` is told of it, an `EventLogSync` (`write`,
 * one entry, and its time), or of the log's refusal (`reject`).
 */
export const write = (
  hub: Hub["Service"],
  log: EventLog.EventLog["Service"],
  document: string,
  entry: Entry
): Effect.Effect<boolean> =>
  Effect.flatMap(Observe.bound(Observe.INTERACTIVE), (sink) =>
    sink === undefined
      ? written(hub, log, document, entry)
      : Effect.flatMap(stopwatch, (lap) =>
        Effect.tap(written(hub, log, document, entry), (took) =>
          Effect.sync(() => {
            if (sink !== undefined && (sink.mask & Observe.INTERACTIVE) !== 0) {
              sink.emit({ _tag: "EventLogSync", op: took ? "write" : "reject", entries: 1, ms: lap() })
            }
          }))))

/**
 * An entry written to the log as its document's event, at its time; whether the log took it. The syncs hear of it
 * once the journal commits it (B18a: its handler, which runs before the commit, tells them nothing). A log that fails
 * to take it says so in the log (`Effect.logError`) and to the syncs (`WriteRefused`), whose board then takes the
 * edit back: the store's append does not fail.
 */
const written = (
  hub: Hub["Service"],
  log: EventLog.EventLog["Service"],
  document: string,
  entry: Entry
): Effect.Effect<boolean> => {
  const payload = { documentId: document, hlc: entry.hlc, patch: entry.patch, by: entry.by }
  const heard: DiagramEvent = entry.target === "model"
    ? { _tag: "ModelPatched", payload }
    : { _tag: "LookPatched", payload }
  const key = keyAt(heard._tag, entry.hlc)
  const mark = (on: boolean) => Effect.tx(TxRef.update(hub.writing, (all) => toggled(all, key, on)))
  const tell = (heard: Heard) =>
    Effect.flatMap(Origin, (origin) => Effect.tx(TxPubSub.publish(hub.heard, { heard, origin })))
  return Effect.acquireUseRelease(
    mark(true),
    () =>
      Effect.matchCauseEffect(log.write({ schema, event: heard._tag, payload }), {
        onFailure: (cause) =>
          Effect.as(
            Effect.andThen(
              Effect.logError("BoardEventLog: an entry not written", cause),
              tell({ _tag: "WriteRefused", entry })
            ),
            false
          ),
        onSuccess: () => Effect.as(tell(heard), true)
      }),
    () => mark(false)
  )
}
