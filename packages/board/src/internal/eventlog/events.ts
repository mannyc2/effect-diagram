/**
 * A board's events in an Effect event log (spec 07 §2.3, curation 05 §3.3): a patch to a document's model or look,
 * and a snapshot of a document, each at its time on the clock of the replica that made it (`Hlc`) and keyed by its
 * document, so a log compacts each document apart (`EventLog.groupCompaction`). Every replica orders a document's
 * events by those times (`byTime`), never by the order a log took them in.
 */
import * as Patch from "@effect-diagram/doc/Patch"
import * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as SchemaBinary from "effect/encoding/SchemaBinary"
import type * as Event from "effect/eventlog/Event"
import * as EventGroup from "effect/eventlog/EventGroup"
import type * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import type { Author } from "../board/boardTypes.ts"
import * as Hlc from "../board/hlc.ts"

/**
 * A time on a replica's hybrid logical clock (`Board.Hlc`), as an event carries it: a wall time no earlier than the
 * epoch, and a counter that is a safe integer (`Schema.Int`, below 2^53). How far ahead of a replica's own wall clock
 * a time may be and still move its clock is the sync's bound (`sync.ts`'s `MAX_SKEW_MS`).
 */
export const HlcSchema: Schema.Codec<Hlc.Hlc> = /*#__PURE__*/ Schema.Struct({
  wallMs: /*#__PURE__*/ Schema.Finite.check(/*#__PURE__*/ Schema.isGreaterThanOrEqualTo(0)),
  logical: /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isGreaterThanOrEqualTo(0)),
  replicaId: Schema.String
})

/**
 * A patch to a document's model (`ModelPatched`) or look (`LookPatched`), at its time, and who made it (`by`, a
 * `Board.Author`; absent, the user), which a replay asks the page's `accept` as. A plain string, as the log's binary
 * layout tells no union of strings apart (`authorOf` reads it).
 */
const Patched = /*#__PURE__*/ Schema.Struct({
  documentId: Schema.String,
  hlc: HlcSchema,
  patch: Patch.Patch,
  by: /*#__PURE__*/ Schema.optional(Schema.String)
})

const isAuthor = (by: string): by is Author =>
  by === "user" || by === "fix" || by === "undo" || String.startsWith("agent:")(by)

/** An event's author (`by`) as the board's: the user where it names none the board knows. */
export const authorOf = (by: string | undefined): Author => (by !== undefined && isAuthor(by) ? by : "user")

/** A document as it stood at a time (`SnapshotCompacted`): what a replay starts from in place of the entries before. */
const Snapshot = /*#__PURE__*/ Schema.Struct({ documentId: Schema.String, hlc: HlcSchema, snapshot: Schema.Unknown })

const byDocument = (payload: { readonly documentId: string }): string => payload.documentId

/** The board's events in an event log, each keyed by its document. */
export const DiagramEvents = /*#__PURE__*/ EventGroup.empty
  .add({ tag: "ModelPatched", primaryKey: byDocument, payload: Patched })
  .add({ tag: "LookPatched", primaryKey: byDocument, payload: Patched })
  .add({ tag: "SnapshotCompacted", primaryKey: byDocument, payload: Snapshot })

/** The schema a log writes the events with (`EventLog.write`). */
export const schema = /*#__PURE__*/ EventLog.schema(DiagramEvents)

/** One of the board's events, its tag and its payload (`EventLog.groupCompaction`'s `events`). */
export type DiagramEvent = Event.TaggedPayload<EventGroup.Events<typeof DiagramEvents>>

/** The board's events, told apart by tag. */
const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<DiagramEvent>()
export const isEvent: Data.TaggedEnum.Constructor<DiagramEvent>["$is"] = eventIs

/** Events in time order: by wall time, then counter, then replica (`Hlc.Order`). */
export const byTime: Order.Order<DiagramEvent> = /*#__PURE__*/ Order.mapInput(
  Hlc.Order,
  (event: DiagramEvent) => event.payload.hlc
)

/** An event's key by its kind and time: one event of a kind at a time, as replica ids are unique on a log. */
export const keyAt = (tag: DiagramEvent["_tag"], { logical, replicaId, wallMs }: Hlc.Hlc): string =>
  `${tag}@${wallMs}:${logical}:${replicaId}`

/** An event's key (`keyAt`). */
export const keyOf = (event: DiagramEvent): string => keyAt(event._tag, event.payload.hlc)

const isPatched = /*#__PURE__*/ Schema.is(Patched)
const isSnapshot = /*#__PURE__*/ Schema.is(Snapshot)
const decodePatched = /*#__PURE__*/ Schema.decodeUnknownOption(/*#__PURE__*/ SchemaBinary.toCodec(Patched))
const decodeSnapshot = /*#__PURE__*/ Schema.decodeUnknownOption(/*#__PURE__*/ SchemaBinary.toCodec(Snapshot))

/** A handler's payload as the event it is: none for a tag or a payload that is not the board's. */
export const eventOf = (tag: string, payload: unknown): Option.Option<DiagramEvent> => {
  if (tag === "SnapshotCompacted") return isSnapshot(payload) ? Option.some({ _tag: tag, payload }) : Option.none()
  if (tag !== "ModelPatched" && tag !== "LookPatched") return Option.none()
  return isPatched(payload) ? Option.some({ _tag: tag, payload }) : Option.none()
}

/** A journal's entry as the event it is: none for another group's, or a payload that does not decode. */
export const decodeEntry = (entry: EventJournal.Entry): Option.Option<DiagramEvent> => {
  const tag = entry.event
  if (tag === "SnapshotCompacted") {
    return Option.map(decodeSnapshot(entry.payload), (payload) => ({ _tag: tag, payload }))
  }
  if (tag !== "ModelPatched" && tag !== "LookPatched") return Option.none()
  return Option.map(decodePatched(entry.payload), (payload) => ({ _tag: tag, payload }))
}

/** A document's events among a journal's entries, as the log holds them. */
export const eventsIn = (
  entries: ReadonlyArray<EventJournal.Entry>,
  documentId: string
): ReadonlyArray<DiagramEvent> =>
  Array.flatMap(entries, (entry) => (entry.primaryKey === documentId ? Option.toArray(decodeEntry(entry)) : []))

/** What a snapshot holds (`SnapshotCompacted`'s `snapshot`): the document's model, encoded, and its look. */
export const SnapshotBody = /*#__PURE__*/ Schema.Struct({ model: Schema.Unknown, look: Look.Schema })
