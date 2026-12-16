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
 * event's handler before its journal commits, so a write that fails at the commit was heard first: the refusal takes
 * the event out of what the sync knows, on every board of the log, as the log does not hold it.
 *
 * A sync that ends lets its replica go only once the board's store has every commit the board made (`written`): an
 * edit made just before the scope closes is in the log, not held for a sync that may never come.
 */
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as EventLog from "effect/eventlog/EventLog"
import * as Exit from "effect/Exit"
import type * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"
import * as TxPubSub from "effect/TxPubSub"
import * as TxQueue from "effect/TxQueue"
import type { Board } from "../board/boardTypes.ts"
import * as Commits from "../board/commit.ts"
import * as Hlc from "../board/hlc.ts"
import { issue, type Live, liveOf, tell } from "../board/live.ts"
import type { Entry } from "../board/persistence.ts"
import { lookBack } from "../board/rebase.ts"
import { byTime, type DiagramEvent, eventsIn } from "./events.ts"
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

const keyAt = (tag: DiagramEvent["_tag"], { logical, replicaId, wallMs }: Hlc.Hlc): string =>
  `${tag}@${wallMs}:${logical}:${replicaId}`

const keyOf = (event: DiagramEvent): string => keyAt(event._tag, event.payload.hlc)

/** The key of the event an entry is written as (`Hubs.write`). */
const keyOfEntry = (entry: Entry): string => keyAt(entry.target === "model" ? "ModelPatched" : "LookPatched", entry.hlc)

/** An entry of the board's own the log refused to write: counted as heard, and told on the board's bus. */
const refusedOf = (s: Syncing, entry: Hubs.Heard): Effect.Effect<void> => {
  if (entry._tag !== "WriteRefused" || entry.entry.hlc.replicaId !== s.own) return Effect.void
  s.refused += 1
  const { by = "user", patch } = entry.entry
  return tell(s.live, { _tag: "Refused", patch, problems: [issue("the event log refused the edit")], by })
}

/**
 * The document's events taken in, and the board's clock moved past the latest another replica made (`Hlc.receive`);
 * an entry the log refused taken out again (its handler may have told of it before its commit failed), and the
 * board's own entries the log refused, told.
 */
const learn = (s: Syncing, events: ReadonlyArray<Hubs.Heard>): Effect.Effect<void> => {
  const theirs: Array<Hlc.Hlc> = []
  const refused = Array.filter(events, (event) => event._tag === "WriteRefused")
  for (const event of events) {
    if (event._tag === "WriteRefused") {
      s.known.delete(keyOfEntry(event.entry))
      continue
    }
    if (event.payload.documentId !== s.document) continue
    s.known.set(keyOf(event), event)
    if (event.payload.hlc.replicaId !== s.own) theirs.push(event.payload.hlc)
  }
  return Effect.andThen(
    Array.isArrayNonEmpty(theirs) ? Commits.hear(s.live, Array.max(theirs, Hlc.Order)) : Effect.void,
    Effect.forEach(refused, (event) => refusedOf(s, event), { concurrency: 1, discard: true })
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
  Effect.uninterruptible(Effect.andThen(Commits.change(s.live, request), Hubs.pulled(s.hub, s.own)))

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
    const doc = s.live.doc.value
    if (mine(s) + s.refused < doc.version - Hubs.replicaOf(s.hub.replicas.value, s.own).pulls) return "Wait"
    const to = yield* replay(s.live, [...s.known.values()], s.seams.order(s.own), s.seams.accepts)
    const patches = [
      ["model", s.live.diagram.differ.diff(doc.model, to.model)],
      ["look", to.restyled ? lookTo(to.look, doc.look) : []]
    ] as const
    for (const [target, patch] of patches) {
      if (patch.length === 0) continue
      const base = s.live.doc.value.version
      const landed = yield* Effect.exit(pull(s, { _tag: "Pull", target, patch, base, by: "agent:sync" }))
      if (Exit.isSuccess(landed)) continue
      if (s.live.doc.value.version !== base) return "Again"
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
