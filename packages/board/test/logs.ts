/**
 * An event log in memory for the tests of boards that share one, and what they do with it: a board of the small kanban on
 * the log, an event another replica wrote, and waits bounded by turns of the scheduler, never by a clock.
 *
 * A time is written `a2@5`: the second counter of replica a at 5 ms.
 */
import * as Board from "@effect-diagram/board/Board"
import * as BoardEventLog from "@effect-diagram/board/EventLog"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Stream from "effect/Stream"
import { measured } from "./fixtures.ts"
import { handOn } from "./hand.ts"
import { Kanban } from "./kanban.ts"
import { initial } from "./two-boards.ts"

/** The document every board here syncs, unless a test says otherwise. */
export const DOCUMENT = "kanban"

const identity = Layer.succeed(
  EventLog.Identity,
  EventLog.Identity.of({ publicKey: "test", privateKey: Redacted.make(new Uint8Array(32)) })
)

/** An event log over a journal. */
export const logOver = (journal: EventJournal.EventJournal["Service"]) =>
  EventLog.layerEventLog.pipe(
    Layer.provide(Layer.succeed(EventJournal.EventJournal, journal)),
    Layer.provide(identity)
  )

/** A log of its own for each test that provides it, with the text measure the boards ask for. */
export const inMemory = Layer.merge(Layer.unwrap(Effect.map(EventJournal.makeMemory, logOver)), measured)

/** What a log's journal does with a write: takes it, refuses it before any handler runs, or loses it at its commit. */
export interface Disk {
  does: "take" | "refuse" | "lose"
}
/** A log over a journal that does with each write what `disk` says. */
export const logOn = (disk: Disk) => {
  const failure = (cause: string) => new EventJournal.EventJournalError({ method: "writeMany", cause })
  const journal = Effect.map(EventJournal.makeMemory, (memory) =>
    EventJournal.EventJournal.of({
      ...memory,
      writeMany: (options) => {
        if (disk.does === "take") return memory.writeMany(options)
        if (disk.does === "refuse") return Effect.fail(failure("refused"))
        // The memory journal keeps a write only where the handlers' effect succeeds.
        const effect = (entries: Parameters<typeof options.effect>[0]) =>
          Effect.andThen(options.effect(entries), Effect.fail(failure("not committed")))
        return memory.writeMany({ entries: options.entries, effect })
      }
    }))
  return Layer.merge(Layer.unwrap(Effect.map(journal, logOver)), measured)
}

/** A board of the small kanban on the log, its replica `id`, with a hand on it and the store it keeps its edits in. */
export const boardOn = (id: string, options: Board.Options<Kanban> = {}, model: Kanban = initial) =>
  Effect.gen(function*() {
    const store = yield* Layer.build(BoardEventLog.layer)
    const made = yield* handOn(Kanban, model, { replica: id, ...options }).pipe(Effect.provide(store))
    return { ...made, store: Context.get(store, Board.Persistence) }
  })

/**
 * Waits till a board's store has so many edits. The board hands each over in a fiber of its own, a little after the
 * edit is made, and only one the store has is held for the next sync to write first.
 */
export const stored = (on: { readonly store: { readonly entries: Stream.Stream<unknown> } }, edits: number) =>
  Stream.runDrain(Stream.take(on.store.entries, edits))

/** `board` in step with the test's document. */
export const sync = (board: Board.Board<Kanban>, documentId = DOCUMENT) => BoardEventLog.sync(board, { documentId })

/** A time on a replica's clock. */
export const at = (replicaId: string, logical: number, wallMs = 0): Board.Hlc => ({ wallMs, logical, replicaId })
/** A time as the tests write it. */
export const timeOf = ({ logical, replicaId, wallMs }: Board.Hlc) => `${replicaId}${logical}@${wallMs}`
/** The events' times, in the events' order. */
export const times = (events: ReadonlyArray<BoardEventLog.DiagramEvent>) =>
  Array.map(events, (e) => timeOf(e.payload.hlc))

const schema = EventLog.schema(BoardEventLog.DiagramEvents)

/** An event another replica wrote, put in the log: a patch of the model at a time. */
export const wrote = (hlc: Board.Hlc, patch: Patch.Patch, by?: string, documentId = DOCUMENT) =>
  Effect.flatMap(
    EventLog.EventLog,
    (log) => log.write({ schema, event: "ModelPatched", payload: { documentId, hlc, patch, by } })
  )
/** The same, a patch of the look. */
export const restyled = (hlc: Board.Hlc, patch: Patch.Patch) =>
  Effect.flatMap(
    EventLog.EventLog,
    (log) => log.write({ schema, event: "LookPatched", payload: { documentId: DOCUMENT, hlc, patch } })
  )
/** The same, a snapshot: what it holds as it is given, right or wrong. */
export const snapshot = (hlc: Board.Hlc, holds: { readonly model: unknown; readonly look: Look.Look } | string) =>
  Effect.flatMap(
    EventLog.EventLog,
    (log) => log.write({ schema, event: "SnapshotCompacted", payload: { documentId: DOCUMENT, hlc, snapshot: holds } })
  )

/** A card's name changed. */
export const rename = (card: string, name: string): Patch.Patch => [
  { op: "replace", path: `/cards/${card}/name`, value: name }
]
/** A card put in a column. */
export const put = (card: string, column: string): Patch.Patch => [
  { op: "replace", path: `/cards/${card}/column`, value: column }
]

/** What a kanban's cards say: `id name in column`. */
export const cardsOf = (m: Kanban) => Array.map(m.cards, (c) => `${c.id} ${c.name} in ${c.column}`)

/** A card's name in a model; none where it is gone. */
export const nameIn = (m: Kanban, card: string) =>
  Option.getOrUndefined(Array.findFirst(m.cards, (c) => c.id === card))?.name

/** Waits till `done`, for so many turns of the scheduler at most, and says whether it came. */
export const until = <E, R>(done: Effect.Effect<boolean, E, R>, turns = 2_000) =>
  Effect.gen(function*() {
    for (let turn = 0; turn < turns; turn++) {
      if (yield* done) return true
      yield* Effect.yieldNow
    }
    return false
  })
