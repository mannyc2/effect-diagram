/**
 * What an event log's boards share (`EventLog.layer`'s stores and `sync`): every event of the board's the log heard,
 * and each replica's document, the entries its board made while no sync ran, and the pulls it landed. One for each
 * log: it rides in the context of the handlers it registers for `DiagramEvents` with the log's `Registry` (a log dies
 * writing an event no handler takes), where every later store and sync on the log finds it. The handlers hear a
 * local write and a remote's alike, so a sync wakes for both.
 */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import type * as Scope from "effect/Scope"
import * as TxPubSub from "effect/TxPubSub"
import * as TxRef from "effect/TxRef"
import type { Entry } from "../board/persistence.ts"
import { type DiagramEvent, DiagramEvents, eventOf, schema } from "./events.ts"
import { compact } from "./replay.ts"

/** A board's replica, as the log's stores and syncs know it. */
export interface Replica {
  /** The document a sync binds the replica to; none while no sync runs. */
  readonly document: string | undefined
  /** The entries the replica's board made while no sync ran, oldest first: the next sync writes them. */
  readonly held: ReadonlyArray<Entry>
  /** The pulls the replica's board landed (`sync`): its commits that offered the store no entry. */
  readonly pulls: number
}

const UNBOUND: Replica = { document: undefined, held: [], pulls: 0 }

/**
 * What the log's syncs hear: an event of the board's the log took, a local write's or a remote's; or an entry of a
 * replica's the log refused to write (`write`), so its sync stops waiting for it.
 */
export type Heard = DiagramEvent | { readonly _tag: "WriteRefused"; readonly entry: Entry }

/** The log's hub. */
export class Hub extends /*#__PURE__*/ Context.Service<Hub, {
  /** Every event of the board's the log took, as its handler heard it, and every entry it refused to write. */
  readonly heard: TxPubSub.TxPubSub<Heard>
  /** Each replica, by its id. */
  readonly replicas: TxRef.TxRef<ReadonlyMap<string, Replica>>
}>()("~effect-diagram/board/EventLog/Hub") {}

type Registry = EventLog.Registry["Service"]

/** The handlers of the board's events, each telling the hub what it heard. */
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
            onSome: (heard) => Effect.tx(TxPubSub.publish(hub.heard, heard))
          })
      }
    })
  }
}

/** The log's compaction of each document's events (`compact`), written in the order it keeps them. */
const compaction = (registry: Registry): Layer.Layer<never> =>
  EventLog.groupCompaction(
    DiagramEvents,
    ({ events, write }) =>
      Effect.forEach(compact(events), (event) => write(event._tag, event.payload), { concurrency: 1, discard: true })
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
    heard: yield* TxPubSub.unbounded<Heard>(),
    replicas: yield* TxRef.make<ReadonlyMap<string, Replica>>(new Map())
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
  Effect.tx(TxRef.modify(hub.replicas, (all) => {
    const id = entry.hlc.replicaId
    const document = replicaOf(all, id).document
    if (document !== undefined) return [document, all]
    return [undefined, withReplica(all, id, (r) => ({ ...r, held: [...r.held, entry] }))]
  }))

/** A replica bound to `document` for a sync: the entries held for it, taken. A defect where a sync already runs. */
export const bind = (hub: Hub["Service"], id: string, document: string): Effect.Effect<ReadonlyArray<Entry>> =>
  Effect.tx(Effect.flatMap(TxRef.get(hub.replicas), (all) => {
    const replica = replicaOf(all, id)
    if (replica.document !== undefined) {
      return Effect.die(`board ${id} already syncs document ${replica.document}: one sync at a time`)
    }
    return Effect.as(TxRef.set(hub.replicas, withReplica(all, id, (r) => ({ ...r, document, held: [] }))), replica.held)
  }))

/** A replica let go by its sync: its board's entries held for the next. */
export const unbind = (hub: Hub["Service"], id: string): Effect.Effect<void> =>
  Effect.tx(TxRef.update(hub.replicas, (all) => withReplica(all, id, (r) => ({ ...r, document: undefined }))))

/** One more pull landed on the replica's board. */
export const pulled = (hub: Hub["Service"], id: string): Effect.Effect<void> =>
  Effect.tx(TxRef.update(hub.replicas, (all) => withReplica(all, id, (r) => ({ ...r, pulls: r.pulls + 1 }))))

/**
 * An entry written to the log as its document's event, at its time. A log that fails to take it says so in the log
 * (`Effect.logError`) and to the syncs (`WriteRefused`), whose board then takes the edit back: the store's append does
 * not fail.
 */
export const write = (
  hub: Hub["Service"],
  log: EventLog.EventLog["Service"],
  document: string,
  entry: Entry
): Effect.Effect<void> => {
  const payload = { documentId: document, hlc: entry.hlc, patch: entry.patch, by: entry.by }
  const event = entry.target === "model" ? "ModelPatched" : "LookPatched"
  return Effect.catchCause(
    Effect.asVoid(log.write({ schema, event, payload })),
    (cause) =>
      Effect.andThen(
        Effect.logError("BoardEventLog: an entry not written", cause),
        Effect.tx(TxPubSub.publish(hub.heard, { _tag: "WriteRefused", entry }))
      )
  )
}
