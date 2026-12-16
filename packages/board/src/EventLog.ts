/**
 * `@effect-diagram/board/EventLog` (spec 07 §2.3, curation 05 §3.3): boards that edit one document together, over
 * Effect's event log (`effect/eventlog`: `EventGroup`, `EventJournal`, and `EventLogRemote` for replicas elsewhere).
 *
 * `layer` is a board's store (`Board.Persistence`) over the event log in context: a board made under it keeps each
 * commit, and once `sync` binds the board to a document, writes each to the log as the document's event, at its time
 * on the replica's hybrid logical clock (`Board.Hlc`). Edits a board makes while no sync runs are held, and the next
 * sync writes them first. The store reads the log's `Registry`, which `EventLog.layerEventLog` provides with it, to
 * register the handlers of the board's events (`DiagramEvents`) and their compaction.
 *
 * `sync(board, { documentId })` keeps a board in step with the document as long as the scope. Every replica orders
 * the document's events by their times, never by integer versions or the order a log took them in, and replays them:
 * from the newest snapshot, else from the model and look the board was made with, each patch applied and asked of the
 * page's `accept` again, so an edit the page refuses once it comes after another replica's is a no-op on every
 * replica. The board moves to where they leave it by a pull, a commit with no undo step; its own edits not yet
 * replayed are moved past the others' at their times, never taken back, and a drag in hand meets a pull as any change
 * landed under it (spec 04 §3.2's predicate), so a pull that leaves its part alone leaves the drag in hand.
 *
 * `compact` keeps a document's newest snapshot and every event after it, in time order: the log's compaction of the
 * board's events (`EventLog.groupCompaction`, registered by the store), which replays what it keeps in the order it
 * writes it.
 *
 * Boards that sync one document start from the same model and look, each with a replica id of its own (a fresh one
 * unless `Board.Options.replica` gives one): on one log, a sync that meets a board another took the id of, or one
 * that starts elsewhere, is a defect. The look is the log's once one of its events says anything of it; until then
 * the host's live theme keeps it. A write the log refuses is told on the board's events (`Refused`), and the board's
 * next pull takes the edit back.
 *
 * Never in the root barrel: `effect-diagram/Board/EventLog`.
 *
 * @stability experimental
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import type * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import { dual } from "effect/Function"
import type * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import type { Board } from "./internal/board/boardTypes.ts"
import type { Persistence } from "./internal/board/persistence.ts"
import * as Events from "./internal/eventlog/events.ts"
import * as Replay from "./internal/eventlog/replay.ts"
import * as Store from "./internal/eventlog/store.ts"
import * as Sync from "./internal/eventlog/sync.ts"

export { HlcSchema } from "./internal/eventlog/events.ts"

/**
 * The board's events in an event log, each keyed by its document (its primary key) and carrying its time: a patch to
 * the model (`ModelPatched`) or the look (`LookPatched`), `{ documentId, hlc, patch, by }` (`by`, its author, absent
 * for the user), and a snapshot of the document (`SnapshotCompacted`), `{ documentId, hlc, snapshot }`, which holds
 * its model, encoded, and its look.
 * @stability unstable
 */
export const DiagramEvents = Events.DiagramEvents

/**
 * One of the board's events, its tag and its payload.
 * @stability unstable
 */
export type DiagramEvent = Events.DiagramEvent

/**
 * A board's store over the event log in context (`Board.Persistence`): each commit written as its document's event.
 * @stability unstable
 */
export const layer: Layer.Layer<Persistence, never, EventLog.EventLog> = Store.layer

/**
 * A board kept in step with its document in the event log, as long as the scope: caught up before it returns, then
 * moved each time the log takes one of the document's events. One sync of a board at a time; the board is made under
 * `layer` over the same log (a defect else).
 * @stability unstable
 */
export const sync: {
  (
    options: { readonly documentId: string }
  ): <M>(self: Board<M>) => Effect.Effect<void, never, Scope.Scope | EventLog.EventLog>
  <M>(
    self: Board<M>,
    options: { readonly documentId: string }
  ): Effect.Effect<void, never, Scope.Scope | EventLog.EventLog>
} = /*#__PURE__*/ dual(2, /*#__PURE__*/ Sync.make(Sync.SEAMS))

/**
 * A document's events compacted: the newest snapshot and every event after it, in time order (`Board.Hlc`).
 * @stability unstable
 */
export const compact: (events: ReadonlyArray<DiagramEvent>) => ReadonlyArray<DiagramEvent> = Replay.compact

/**
 * A document's events as the log holds them, in the log's order (a replay orders them by time).
 * @stability unstable
 */
export const events = (
  documentId: string
): Effect.Effect<ReadonlyArray<DiagramEvent>, EventJournal.EventJournalError, EventLog.EventLog> =>
  Effect.gen(function*() {
    const log = yield* EventLog.EventLog
    return Events.eventsIn(yield* log.entries, documentId)
  })
