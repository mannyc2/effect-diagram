/**
 * A board kept in step with its document in an event log (`EventLog.sync`, spec 07 §2.3). The sync binds the board's
 * replica to the document, so its store writes each commit's entry to the log as the document's event, and first
 * writes the entries the board made while no sync ran. Then, whenever the log takes one of the document's events, a
 * local write's or a remote's (`hub.ts`), it replays every event of the document it knows (`replay.ts`) and moves the
 * board to where they leave it: a pull, one commit for the model and one for the look, each against the version it
 * read (`commit.ts`'s `Pull`), with no undo step and no entry of its own. The board's own commits, in the log with the
 * rest, are replayed at their times: what stays pending locally is moved past the others' edits, not taken back. A
 * drag in hand meets a pull as it meets any change landed under it (spec 04 §3.2's predicate, `Conflict.decide`): a
 * pull that leaves its part alone leaves the drag in hand.
 *
 * Every pull waits till the sync has heard every commit of the board's own (its version less its pulls), so a pull
 * never takes back an edit whose entry is still on its way to the log. An entry the log refused to write counts as
 * heard: the board is told (`Refused`), and the next pull takes the edit back, as no replica has it. The log runs an
 * event's handler before its journal commits, so a local write is heard only once it commits (`Hubs.write`): a write
 * that fails at the commit is in no sync's knowledge, on any board of the log, as it is in no log.
 *
 * Another replica's time moves the board's clock (`Commits.hear`) only within bounds: at most `MAX_SKEW_MS` ahead of
 * the board's wall clock, and with a counter below `MAX_LOGICAL`, so one replica's broken clock cannot drag every
 * other forward for good, nor push a counter past 2^53. An event out of bounds is still replayed at its time, as on
 * every replica; it just does not move the clock.
 *
 * A sync that ends lets its replica go only once the board's store has every commit the board made (`written`): an
 * edit made just before the scope closes is in the log, not held for a sync that may never come.
 */
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as EventLog from "effect/eventlog/EventLog"
import * as Exit from "effect/Exit"
import type * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"
import * as TxPubSub from "effect/TxPubSub"
import * as TxQueue from "effect/TxQueue"
import * as TxRef from "effect/TxRef"
import type { Board } from "../board/boardTypes.ts"
import * as Commits from "../board/commit.ts"
import * as Hlc from "../board/hlc.ts"
import { issue, type Live, liveOf, tell } from "../board/live.ts"
import type { Entry } from "../board/persistence.ts"
import { lookBack } from "../board/rebase.ts"
import { byTime, type DiagramEvent, eventsIn, keyOf } from "./events.ts"
import * as Hubs from "./hub.ts"
import { replay } from "./replay.ts"

/**
 * How a sync replays: the order it replays a document's events in, as the replica `own` sees them, and whether it
 * asks the page's `accept` of each. The library's are time order (`byTime`) and yes; the law's mutants plant others.
 */
export interface Seams {
  readonly order: (own: string) => Order.Order<DiagramEvent>
  readonly accepts: boolean
}

/** The library's sync: time order, `accept` asked. */
export const SEAMS: Seams = { order: () => byTime, accepts: true }

/** How far ahead of the board's wall clock another replica's time may be and still move its clock: one minute. */
export const MAX_SKEW_MS = 60_000

/**
 * The highest counter another replica's time may carry and still move the board's clock: a 16-bit logical counter cap
 * well below `MAX_SAFE_INTEGER`, so subsequent local ticks within the same millisecond or skew window never approach
 * 2^53.
 */
export const MAX_LOGICAL = 0xffff

/** Whether another replica's time may move the board's clock at wall time `now` (`MAX_SKEW_MS`, `MAX_LOGICAL`). */
export const trusted = (hlc: Hlc.Hlc, now: number): boolean =>
  hlc.wallMs <= now + MAX_SKEW_MS && hlc.logical >= 0 && hlc.logical < MAX_LOGICAL

/** A sync's own: its board and log, the board's replica, its document, and the document's events it knows. */
interface Syncing {
  readonly live: Live<unknown, unknown>
  readonly hub: Hubs.Hub["Service"]
  readonly log: EventLog.EventLog["Service"]
  readonly own: string
  readonly document: string
  /** The document's events the sync knows, each once, by its kind and time. */
  readonly known: Map<string, DiagramEvent>
  /** The log's entries the sync has read, by id. */
  readonly read: Set<string>
  /** How many of the board's own entries the log refused to write (`WriteRefused`). */
  refused: number
  readonly seams: Seams
}

/** An entry of the board's own the log refused to write: counted as heard, and told on the board's bus. */
const refusedOf = (s: Syncing, entry: Hubs.Heard): Effect.Effect<void> => {
  if (entry._tag !== "WriteRefused" || entry.entry.hlc.replicaId !== s.own) return Effect.void
  s.refused += 1
  const { by = "user", patch } = entry.entry
  return tell(s.live, { _tag: "Refused", patch, problems: [issue("the event log refused the edit")], by })
}

/** The board's clock moved past the latest of `theirs` it trusts (`trusted`, `Hlc.receive`); the rest said in the log. */
const hearAll = (s: Syncing, theirs: ReadonlyArray<Hlc.Hlc>): Effect.Effect<void> =>
  Effect.flatMap(Clock.currentTimeMillis, (now) => {
    const kept = Array.filter(theirs, (hlc) => trusted(hlc, now))
    const untrusted = Array.filter(theirs, (hlc) => !trusted(hlc, now))
    const warned = Array.isArrayNonEmpty(untrusted)
      ? Effect.logWarning("BoardEventLog: times out of the clock's bounds left the clock alone", untrusted)
      : Effect.void
    const heard = Array.isArrayNonEmpty(kept) ? Commits.hear(s.live, Array.max(kept, Hlc.Order)) : Effect.void
    return Effect.andThen(warned, heard)
  })

/**
 * The document's events taken in, and the board's clock moved past the latest another replica made (`hearAll`); the
 * board's own entries the log refused, told (none of them was heard: `Hubs.write` tells only a commit).
 */
const learn = (s: Syncing, events: ReadonlyArray<Hubs.Heard>): Effect.Effect<void> => {
  const theirs: Array<Hlc.Hlc> = []
  for (const event of events) {
    if (event._tag === "WriteRefused" || event.payload.documentId !== s.document) continue
    s.known.set(keyOf(event), event)
    if (event.payload.hlc.replicaId !== s.own) theirs.push(event.payload.hlc)
  }
  return Effect.andThen(
    hearAll(s, theirs),
    Effect.forEach(events, (event) => refusedOf(s, event), { concurrency: 1, discard: true })
  )
}

/**
 * What the log holds of the document, taken in: an event whose write the sync's subscription missed (its handler ran
 * before the sync subscribed, its commit after the sync last read) is here.
 */
const reread = (s: Syncing): Effect.Effect<void> =>
  Effect.gen(function*() {
    const entries = yield* Effect.catchCause(
      s.log.entries,
      (cause) => Effect.as(Effect.logError("BoardEventLog: the event log could not be read", cause), [])
    )
    const unread = Array.filter(entries, (entry) => !s.read.has(entry.idString))
    for (const entry of unread) s.read.add(entry.idString)
    yield* learn(s, eventsIn(unread, s.document))
  })

/** The board's own events the sync knows: each a commit of the board's (no pull writes one). */
const mine = (s: Syncing): number =>
  Array.reduce(
    s.known.values(),
    0,
    (n, event) => (event._tag !== "SnapshotCompacted" && event.payload.hlc.replicaId === s.own ? n + 1 : n)
  )

/** A pull landed and counted, at once: a pull landed and not counted would stop every later one. */
const pull = (s: Syncing, request: Commits.Request<unknown>) =>
  Effect.uninterruptible(Effect.tap(Commits.change(s.live, request), () => Hubs.pulled(s.hub, s.own)))

/** The patch that moves the look `from` to `to`, field by field. */
const lookTo = (to: Look.Look, from: Look.Look): Patch.Patch =>
  Predicate.isObject(to) && Predicate.isObject(from) ? lookBack(to, from) : []

type Stepped = "Done" | "Wait" | "Again"

/**
 * One step: the document's events replayed, and the board moved to where they leave it, its model, then its look
 * (the log's once it says anything of it). Waits while the board has a commit whose event the sync has not heard;
 * again where the board moved under a pull; done where a pull fails on a board that did not move (said in the log).
 */
const step = (s: Syncing): Effect.Effect<Stepped> =>
  Effect.gen(function*() {
    const [doc, replicas] = yield* Effect.tx(
      Effect.all([TxRef.get(s.live.doc), TxRef.get(s.hub.replicas)], { concurrency: 1 })
    )
    if (mine(s) + s.refused < doc.version - Hubs.replicaOf(replicas, s.own).pulls) return "Wait"
    const to = yield* replay(s.live, [...s.known.values()], s.seams.order(s.own), s.seams.accepts)
    const patches = [
      ["model", s.live.diagram.differ.diff(doc.model, to.model)],
      ["look", to.restyled ? lookTo(to.look, doc.look) : []]
    ] as const
    let base = doc.version
    for (const [target, patch] of patches) {
      if (patch.length === 0) continue
      const landed = yield* Effect.exit(pull(s, { _tag: "Pull", target, patch, base, by: "agent:sync" }))
      if (Exit.isSuccess(landed)) {
        base = landed.value
        continue
      }
      if ((yield* TxRef.get(s.live.doc)).version !== base) return "Again"
      yield* Effect.logWarning("BoardEventLog: a pull did not land", landed.cause)
      return "Done"
    }
    return "Done"
  })

/** Steps till done or waiting, the log read again before each. */
const settle = (s: Syncing): Effect.Effect<void> =>
  Effect.flatMap(Effect.andThen(reread(s), step(s)), (stepped) => (stepped === "Again" ? settle(s) : Effect.void))

/**
 * Waits till the board's store has every commit the board made: its outbox empty, as the board's own fiber takes an
 * entry out once it is appended (`board.ts`'s `keep`), here written to the log or refused by it. No clock bounds
 * the wait: it lasts as long as the log's writes do, as the board's own close does.
 */
const written = (outbox: TxQueue.TxQueue<Entry>): Effect.Effect<void> =>
  Effect.tx(Effect.flatMap(TxQueue.isEmpty(outbox), (empty) => (empty ? Effect.void : Effect.txRetry)))

/**
 * A board kept in step with its document in the event log, as long as the scope: bound, its held entries written,
 * caught up once before it returns, then stepped each time the log takes one of the document's events. A defect for
 * a board made with no store, a second sync of one board at once, a replica id another board's sync took, and a board
 * that starts from another model or look than the document's other boards (`Hubs.bind`). As the scope closes, the
 * board's commits not yet at its store are written first (`written`), then the replica is let go.
 */
export const make = (seams: Seams) =>
<M>(
  board: Board<M>,
  options: { readonly documentId: string }
): Effect.Effect<void, never, Scope.Scope | EventLog.EventLog> =>
  Effect.gen(function*() {
    const live = liveOf(board)
    const outbox = live.outbox
    if (outbox === undefined) {
      return yield* Effect.die("BoardEventLog.sync's board keeps no store: make it under BoardEventLog.layer")
    }
    const log = yield* EventLog.EventLog
    const hub = yield* Hubs.hubOf
    const own = live.doc.value.hlc.replicaId
    const document = options.documentId
    const heard = yield* TxPubSub.subscribe(hub.heard)
    const held = yield* Effect.acquireRelease(
      Hubs.bind(hub, own, document, live),
      () => Effect.andThen(written(outbox), Hubs.unbind(hub, own))
    )
    const s: Syncing = { live, hub, log, own, document, known: new Map(), read: new Set(), refused: 0, seams }
    yield* Effect.forEach(held, (entry) => Hubs.write(hub, log, document, entry), { concurrency: 1, discard: true })
    yield* Effect.flatMap(TxQueue.clear(heard), (events) => learn(s, events))
    yield* settle(s)
    yield* Effect.forkScoped(
      Effect.forever(Effect.andThen(Effect.flatMap(TxQueue.takeAll(heard), (events) => learn(s, events)), settle(s)))
    )
  })

/** The library's sync (`EventLog.sync`): `make` at the library's seams; only the law's mutants plant others. */
export const sync = /*#__PURE__*/ make(SEAMS)
