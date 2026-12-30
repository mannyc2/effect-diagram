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
 * never takes back an edit whose entry is still on its way to the log. The hub counts each write as it ends, over all
 * the replica's syncs, so none waits for a commit made before it. An entry the log refused to write counts too: the
 * board is told (`Refused`), and the next pull takes the edit back, as no replica has it. The log runs an
 * event's handler before its journal commits, so a local write is heard only once it commits (`Hubs.write`): a write
 * that fails at the commit is in no sync's knowledge, on any board of the log, as it is in no log.
 *
 * Another replica's time moves the board's clock (`Commits.hear`) only within bounds: at most `MAX_SKEW_MS` ahead of
 * the board's wall clock, and with a counter below `MAX_LOGICAL`, so one replica's broken clock cannot drag every
 * other forward for good, nor push a counter past 2^53. An event out of bounds is still replayed at its time, as on
 * every replica; it just does not move the clock.
 *
 * A sync that ends lets its replica go only once the board's store has every commit the board made (`written`): an
 * edit made just before the scope closes is in the log, not held for a sync that may never come. One interrupted as it
 * writes the held entries ends once they are written, as no later sync is given them.
 *
 * What it says, where the sink in effect as it starts (read once) takes `Observe.INTERACTIVE`: an `EventLogSync` for
 * the entries it writes first (`push`), each batch of other replicas' entries it reads (`pull`: how many, how old the
 * newest is by the board's wall clock, `lagMs`, and how far the newest entry's id, made by its journal's clock, is
 * ahead of the board's hybrid clock as it stood before the sync took in what it heard, `skewMs`), the times among them
 * its clock refuses to move to (`reject`, with how far the furthest is ahead of the wall clock where one is too far
 * ahead), and each replay (`replay.ts`). Each round of it is a span, `effect-diagram/eventlog/sync`, and each replay in
 * it another, `effect-diagram/eventlog/replay`, what each says filed under its own. A round links to the span of each
 * commit it is the first to take in, one written to this log by a board here (`Hubs.Telling`; `ed.link`:
 * `eventlog.outbox`), so a trace shows what the round answers. The log's entries carry no trace context, so none links
 * to the write that made a remote entry: its spans say where it ran instead.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Chunk from "effect/Chunk"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Exit from "effect/Exit"
import * as Option from "effect/Option"
import type * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import type * as Scope from "effect/Scope"
import type * as Tracer from "effect/Tracer"
import * as TxChunk from "effect/TxChunk"
import * as TxPubSub from "effect/TxPubSub"
import * as TxQueue from "effect/TxQueue"
import * as TxRef from "effect/TxRef"
import type { Board } from "../board/boardTypes.ts"
import * as Commits from "../board/commit.ts"
import * as Hlc from "../board/hlc.ts"
import { docOf, issue, type Live, liveOf, tell } from "../board/live.ts"
import { Origin, type Outgoing } from "../board/persistence.ts"
import { lookBack } from "../board/rebase.ts"
import { byTime, decodeEntry, type DiagramEvent, keyOf } from "./events.ts"
import * as Hubs from "./hub.ts"
import { replay, synced } from "./replay.ts"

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
  /** Whether the log has been read since the sync began: till then what it held before is not known. */
  begun: boolean
  /** How many of the board's own entries had ended (`Hubs.Replica`) as the sync last took in what it was told of. */
  ended: number
  readonly seams: Seams
  /** The sink in effect as the sync started, where it takes `Observe.INTERACTIVE`; none else. */
  readonly sink: Observe.Sink | undefined
  /**
   * Where the sync has a sink: the board's clock before it took in what it heard since it last read the log (`takeIn`),
   * what that read's pulls are measured against (`pulled`); none once read.
   */
  before: Hlc.Hlc | undefined
  /** The spans of the document's commits heard since the last round, which the next links to. */
  origins: Array<Tracer.SpanLink>
  /** Each round's span's options (`effect-diagram/eventlog/sync`): its document and replica. */
  readonly span: Tracer.SpanOptions
}

/** Spans without a captured stack: each would cost an Error a round, and point only into this library. */
const SPAN = { captureStackTrace: false } as const

/** An entry of the board's own the log refused to write, told on the board's bus. */
const refusedOf = (s: Syncing, entry: Hubs.Heard): Effect.Effect<void> => {
  if (!Hubs.isRefused(entry) || entry.entry.hlc.replicaId !== s.own) return Effect.void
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
    if (Hubs.isRefused(event) || event.payload.documentId !== s.document) continue
    s.known.set(keyOf(event), event)
    if (event.payload.hlc.replicaId !== s.own) theirs.push(event.payload.hlc)
  }
  return Effect.andThen(
    hearAll(s, theirs),
    Effect.forEach(events, (event) => refusedOf(s, event), { concurrency: 1, discard: true })
  )
}

/** Whether what a sync heard is its document's, or a write of its board's the log refused. */
const concerns = (s: Syncing, heard: Hubs.Heard): boolean =>
  Hubs.isRefused(heard) ? heard.entry.hlc.replicaId === s.own : heard.payload.documentId === s.document

/** What a round's link to a commit says it is: its entry's way through the outbox to the log. */
const LINK = { "ed.link": "eventlog.outbox" } as const

/**
 * What the log's syncs heard, taken in (`learn`), the spans it was committed in kept for the round's links. Where the
 * sync has a sink, the board's clock as it stood before is kept first, unless one is kept from a batch the log has not been read since: taking in another replica's time moves
 * the clock past it, so a pull measured against the clock after would say every live remote is as far ahead as the
 * board (`pulled`).
 */
const takeIn = (s: Syncing, told: ReadonlyArray<Hubs.Telling>): Effect.Effect<void> =>
  Effect.gen(function*() {
    for (const { heard, origin } of told) {
      if (origin !== undefined && concerns(s, heard)) s.origins.push({ span: origin, attributes: LINK })
    }
    if (s.sink !== undefined && s.before === undefined) s.before = (yield* docOf(s.live)).hlc
    yield* learn(s, Array.map(told, (t) => t.heard))
  })

/**
 * What `take` takes of what the sync was told, taken in (`takeIn`), with the count of the board's ended writes as it
 * stood in the same transaction: every one counted is told by then, so known, refused, or another document's.
 */
const hear = (s: Syncing, take: Effect.Effect<ReadonlyArray<Hubs.Telling>>): Effect.Effect<void> =>
  Effect.flatMap(
    Effect.tx(Effect.all([take, TxRef.get(s.hub.replicas)], { concurrency: 1 })),
    ([told, replicas]) => {
      s.ended = Hubs.replicaOf(replicas, s.own).ended
      return takeIn(s, told)
    }
  )

/**
 * What other replicas' entries among the document's `events` (each read from `from`'s entry at its index) say, as
 * `pull` (and `reject`) `EventLogSync`s, before they move the board's clock: how many there are, the board's wall
 * clock (`now`) less the newest one's time (`lagMs`), the newest entry id's time (its journal's clock as it wrote it)
 * less the board's hybrid clock `before` they did (`Hlc.tick`, `skewMs`), and those whose time the board's clock
 * refuses (`trusted`). A rejection's `skewMs` is how far the furthest of them is ahead of the wall clock, where one is
 * past `MAX_SKEW_MS`; a rejection for its counter alone (`MAX_LOGICAL`) is no skew, and says none.
 */
const pulled = (
  s: Syncing,
  sink: Observe.Sink,
  before: Hlc.Hlc,
  [events, from]: readonly [ReadonlyArray<DiagramEvent>, ReadonlyArray<EventJournal.Entry>]
): Effect.Effect<void> =>
  Effect.map(Clock.currentTimeMillis, (now) => {
    let entries = 0
    let newest = Number.NEGATIVE_INFINITY
    let ahead = Number.NEGATIVE_INFINITY
    let refused = 0
    let past = Number.NEGATIVE_INFINITY
    for (let i = 0; i < events.length; i++) {
      const hlc = events[i]?.payload.hlc
      const entry = from[i]
      if (hlc === undefined || entry === undefined || hlc.replicaId === s.own) continue
      entries += 1
      newest = Math.max(newest, hlc.wallMs)
      ahead = Math.max(ahead, EventJournal.entryIdMillis(entry.id))
      if (trusted(hlc, now)) continue
      refused += 1
      if (hlc.wallMs > now + MAX_SKEW_MS) past = Math.max(past, hlc.wallMs - now)
    }
    if (entries === 0) return
    const skewMs = ahead - Hlc.tick(before, now).wallMs
    sink.emit({ _tag: "EventLogSync", op: "pull", entries, lagMs: now - newest, skewMs })
    if (refused === 0) return
    sink.emit(
      past === Number.NEGATIVE_INFINITY
        ? { _tag: "EventLogSync", op: "reject", entries: refused }
        : { _tag: "EventLogSync", op: "reject", entries: refused, skewMs: past }
    )
  })

/**
 * The document's events among `unread`, each decoded once; where `says`, with the entry each was read from, at its
 * index (`pulled`), else none.
 */
const decoded = (
  s: Syncing,
  unread: ReadonlyArray<EventJournal.Entry>,
  says: boolean
): readonly [Array<DiagramEvent>, Array<EventJournal.Entry>] => {
  const events: Array<DiagramEvent> = []
  const from: Array<EventJournal.Entry> = []
  for (const entry of unread) {
    s.read.add(entry.idString)
    if (entry.primaryKey !== s.document) continue
    const event = decodeEntry(entry)
    if (Option.isNone(event)) continue
    events.push(event.value)
    if (says) from.push(entry)
  }
  return [events, from]
}

/**
 * What the log holds of the document, taken in: an event whose write the sync's subscription missed (its handler ran
 * before the sync subscribed, its commit after the sync last read) is here. Each entry is read and decoded here once,
 * so what other replicas wrote is said to `sink` here (`pulled`), against the board's clock before the sync took in
 * what it heard since it last read (`takeIn`), else as it stands.
 */
const reread = (s: Syncing, sink: Observe.Sink | undefined): Effect.Effect<void> =>
  Effect.gen(function*() {
    const entries = yield* Effect.catchCause(
      Effect.tap(s.log.entries, () => Effect.sync(() => (s.begun = true))),
      (cause) => Effect.as(Effect.logError("BoardEventLog: the event log could not be read", cause), [])
    )
    const unread = Array.filter(entries, (entry) => !s.read.has(entry.idString))
    const read = decoded(s, unread, sink !== undefined)
    if (sink !== undefined) {
      const before = s.before ?? (yield* docOf(s.live)).hlc
      s.before = undefined
      yield* pulled(s, sink, before, read)
    }
    yield* learn(s, read[0])
  })

/** A pull landed and counted, at once: a pull landed and not counted would stop every later one. */
const pull = (s: Syncing, request: Commits.Request<unknown>) =>
  Effect.uninterruptible(Effect.tap(Commits.change(s.live, request), () => Hubs.pulled(s.hub, s.own)))

/** The patch that moves the look `from` to `to`, field by field. */
const lookTo = (to: Look.Look, from: Look.Look): Patch.Patch =>
  Predicate.isObject(to) && Predicate.isObject(from) ? lookBack(to, from) : []

/** The document's events the sync knows, replayed (`replay`), said to `sink`: one bound to the replay's own span. */
const replayed = (s: Syncing, sink: Observe.Sink | undefined) =>
  replay(s.live, [...s.known.values()], s.seams.order(s.own), s.seams.accepts, sink)

type Stepped = "Done" | "Wait" | "Again"

/**
 * One step: the document's events replayed, and the board moved to where they leave it, its model, then its look
 * (the log's once it says anything of it). Waits while the board has a commit whose event the sync has not heard;
 * again where the board moved under a pull; done where a pull fails on a board that did not move (said in the log).
 * A commit counts once its write has ended, in this sync or before it: one the log refused then, or that went to
 * another document, is no event this sync could wait for. Waits too till the log could be read once: the commits made
 * before this sync are known from there alone, and a replay without them would take them back.
 */
const step = (s: Syncing, sink: Observe.Sink | undefined): Effect.Effect<Stepped> =>
  Effect.gen(function*() {
    const [doc, replicas] = yield* Effect.tx(
      Effect.all([docOf(s.live), TxRef.get(s.hub.replicas)], { concurrency: 1 })
    )
    if (!s.begun || s.ended < doc.version - Hubs.replicaOf(replicas, s.own).pulls) return "Wait"
    const to = yield* Effect.withSpan(
      sink === undefined ?
        replayed(s, undefined) :
        Effect.flatMap(Observe.bound(Observe.INTERACTIVE), (bound) => replayed(s, bound)),
      "effect-diagram/eventlog/replay",
      SPAN
    )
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
      if ((yield* docOf(s.live)).version !== base) return "Again"
      yield* Effect.logWarning("BoardEventLog: a pull did not land", landed.cause)
      return "Done"
    }
    return "Done"
  })

/**
 * One round: the log read again, then a step, in a span (`effect-diagram/eventlog/sync`); where the sync's sink takes
 * `Observe.INTERACTIVE`, it is bound to the round's span for what the round says.
 */
const round = (s: Syncing): Effect.Effect<Stepped> =>
  Effect.suspend(() => {
    const links = s.origins
    s.origins = []
    return Effect.withSpan(
      Effect.gen(function*() {
        const sink = s.sink === undefined ? undefined : yield* Observe.bound(Observe.INTERACTIVE)
        yield* reread(s, sink)
        return yield* step(s, sink)
      }),
      "effect-diagram/eventlog/sync",
      links.length === 0 ? s.span : { ...s.span, links }
    )
  })

/** Steps till done or waiting, the log read again before each. */
const settle = (s: Syncing): Effect.Effect<void> =>
  Effect.flatMap(round(s), (stepped) => (stepped === "Again" ? settle(s) : Effect.void))

/**
 * The entries the board made while no sync ran, written first, in order; said, where the sync's sink takes
 * `Observe.INTERACTIVE`, as one `EventLogSync` (`push`: how many, and the time the writes took), filed under the span
 * the sync starts in.
 */
const pushed = (s: Syncing, held: ReadonlyArray<Outgoing>): Effect.Effect<void> =>
  Effect.gen(function*() {
    const sink = s.sink === undefined || held.length === 0 ? undefined : yield* Observe.bound(Observe.INTERACTIVE)
    yield* Effect.forEach(
      held,
      ({ entry, origin }) => Effect.provideService(Hubs.write(s.hub, s.log, s.document, entry), Origin, origin),
      { concurrency: 1, discard: true }
    ).pipe(synced(sink, () => ({ op: "push", entries: held.length })))
  })

/**
 * Waits till the board's store has every commit the board made: its outbox empty, as the board's own fiber takes an
 * entry out once it is appended (`board.ts`'s `keep`), here written to the log or refused by it. No clock bounds
 * the wait: it lasts as long as the log's writes do, as the board's own close does. The outbox's chunk is read
 * plainly: `TxQueue.isEmpty` writes it back as it reads it, which a wait on it must not.
 */
const written = (outbox: TxQueue.TxQueue<Outgoing>): Effect.Effect<void> =>
  Effect.tx(Effect.flatMap(TxChunk.get(outbox.items), (all) => (Chunk.isEmpty(all) ? Effect.void : Effect.txRetry)))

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
    const own = (yield* docOf(live)).hlc.replicaId
    const document = options.documentId
    const heard = yield* TxPubSub.subscribe(hub.heard)
    const sink = yield* Observe.Current
    const s: Syncing = {
      live,
      hub,
      log,
      own,
      document,
      known: new Map(),
      read: new Set(),
      begun: false,
      ended: 0,
      seams,
      before: undefined,
      origins: [],
      sink: Observe.taking(sink, Observe.INTERACTIVE),
      span: { attributes: { document, replica: own }, captureStackTrace: false }
    }
    // The held entries are the sync's alone once bound, so no interrupt comes between: it waits for their writes.
    yield* Effect.acquireRelease(
      Effect.flatMap(Hubs.bind(hub, own, document, live), (held) => pushed(s, held)),
      () => Effect.andThen(written(outbox), Hubs.unbind(hub, own))
    )
    // An edit made just before is still on its way to the store: a step before its write ends would only wait.
    yield* written(outbox)
    yield* hear(s, TxQueue.clear(heard))
    yield* settle(s)
    yield* Effect.forkScoped(Effect.forever(Effect.andThen(hear(s, TxQueue.takeAll(heard)), settle(s))))
  })

/** The library's sync (`EventLog.sync`): `make` at the library's seams; only the law's mutants plant others. */
export const sync = /*#__PURE__*/ make(SEAMS)
