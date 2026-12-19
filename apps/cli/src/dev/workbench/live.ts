/**
 * The workbench's live tail (`GET /api/live`): a bundle being written (`ED_BUNDLE`'s `.ndjson`), each whole line from a
 * byte offset on as a Server-Sent Event named for the line's case (`header`, `span`, `entry`, `breadcrumb`, `metric`,
 * `footer`; `invalid` when it is no bundle line), whose id is the offset just past the line: what a browser sends back as `Last-Event-ID` when it
 * reconnects, so it misses none and sees none twice.
 *
 * Where it starts: the `Last-Event-ID` resumed, else `?at=<offset>` (the page's `data-live-at`, the length of what its
 * report was read from) or `?at=start`, else the bundle's end. An offset past the end (the bundle was cut short or
 * replaced since) starts it over from 0; one inside a line starts at that line's beginning, or, when that is more than
 * `BACK` bytes back, at the next line. Each look (`look`, every `POLL`) reads at most `CHUNK` bytes, counts what it read,
 * starts over from 0 when the bundle was cut short or replaced by another file (its inode changed: an atomic rename),
 * and passes over a line longer than `LINE` whole, its tail too.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Sse from "effect/encoding/Sse"
import * as FileSystem from "effect/FileSystem"
import * as Headers from "effect/http/Headers"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import * as Bundle from "../bundle.ts"
import * as Guard from "./guard.ts"
import { isRemote, sourceOf, Unanswered } from "./source.ts"

/** How often a tail looks for more of its bundle, and how many looks with nothing pass before a keep-alive. */
const POLL = Duration.millis(250)
const IDLE = 60

/** The most bytes one look reads: a backlog is sent a mebibyte a look. */
export const CHUNK = 1024 * 1024

/** The longest line a tail sends, as long as a bundle's reader takes (`Bundle.MAX_LINE_BYTES`); a longer one is passed over. */
export const LINE = Bundle.MAX_LINE_BYTES

/** How far back from an offset inside a line a tail looks for the line's beginning. */
export const BACK = 64 * 1024

const NONE = new Uint8Array(0)

/** A tail's place in its bundle. */
export interface Tail {
  readonly file: string
  /** The offset the next look reads from: every byte before it has been read. */
  offset: number
  /** The offset of the line being read, where `pending` begins. */
  start: number
  /** The line being read, its end not read yet. */
  pending: Uint8Array
  /** Whether the line being read is longer than `LINE`, and passed over until its end. */
  discarding: boolean
  /** The bundle's inode, when the platform has one: another means another file now has its name. */
  ino: bigint | undefined
  /** How many looks in a row found nothing. */
  idle: number
  readonly decoder: TextDecoder
}

/** A whole number of bytes, as `at` or a `Last-Event-ID` gives one: none when it is not a non-negative safe integer. */
export const offsetOf = (text: string): number | undefined => {
  const n = /^\d{1,16}$/.test(text) ? globalThis.Number(text) : Number.NaN
  return Number.isSafeInteger(n) ? n : undefined
}

/** A tail of `file` from `offset`: from the beginning of the line `offset` is inside, or past it when too far back. */
export const begin = (file: string, offset: number, ino: bigint | undefined) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const from = Math.max(0, offset - BACK)
    const before = offset === 0 ? NONE : yield* Effect.scoped(Effect.flatMap(
      fs.open(file, { flag: "r" }),
      (handle) => handle.readAlloc(offset - from, { position: globalThis.BigInt(from) })
    )).pipe(Effect.map(Option.getOrElse(() => NONE)), Effect.orElseSucceed(() => NONE))
    const end = before.lastIndexOf(10)
    const at = offset === 0 ? 0 : end >= 0 ? from + end + 1 : from === 0 ? 0 : offset
    const tail: Tail = {
      file,
      offset: at,
      start: at,
      pending: NONE,
      discarding: offset > 0 && end < 0 && from > 0,
      ino,
      idle: 0,
      decoder: new TextDecoder()
    }
    return tail
  })

const decodeLine = Schema.decodeUnknownOption(Observe.BundleLineJson)

/** A bundle's line as an event named for its case, the line its data, the offset just past it its id. */
const eventOf = (line: string, end: number): string =>
  Sse.encoder.write({
    _tag: "Event",
    event: Option.match(decodeLine(line), { onNone: () => "invalid", onSome: (l) => String.toLowerCase(l._tag) }),
    id: `${end}`,
    data: line
  })

/** The bytes after `skip` in `chunk`, after `pending`. */
const joined = (pending: Uint8Array, chunk: Uint8Array, skip: number): Uint8Array => {
  if (pending.length === 0) return chunk.subarray(skip)
  const bytes = new Uint8Array(pending.length + chunk.length - skip)
  bytes.set(pending)
  bytes.set(chunk.subarray(skip), pending.length)
  return bytes
}

/**
 * The events of the whole lines `chunk` ends, the next bytes of the tail's bundle; what is left of a line is kept for
 * the next. A line longer than `LINE` is no event: what of it is kept is dropped, and the tail passes over the rest.
 */
export const linesOf = (tail: Tail, chunk: Uint8Array): ReadonlyArray<string> => {
  const skip = tail.discarding ? chunk.indexOf(10) + 1 : 0
  if (tail.discarding && skip === 0) {
    tail.start += chunk.length
    return []
  }
  tail.discarding = false
  tail.start += skip
  const bytes = joined(tail.pending, chunk, skip)
  const events: Array<string> = []
  let from = 0
  for (let at = bytes.indexOf(10); at >= 0; at = bytes.indexOf(10, from)) {
    const line = at - from > LINE ? "" : String.trim(tail.decoder.decode(bytes.subarray(from, at)))
    from = at + 1
    if (line !== "") events.push(eventOf(String.replaceAll(line, "\r", ""), tail.start + from))
  }
  tail.start += from
  const rest = bytes.length - from
  tail.discarding = rest > LINE
  tail.start += tail.discarding ? rest : 0
  tail.pending = tail.discarding ? NONE : bytes.slice(from)
  return events
}

/** Starts the tail over from the bundle's beginning: it was cut short, or another file has its name. */
const restart = (tail: Tail): void => {
  tail.offset = 0
  tail.start = 0
  tail.pending = NONE
  tail.discarding = false
}

/**
 * One look at the tail's bundle: at most `CHUNK` bytes more read from where the tail is, as events (`linesOf`). The
 * bundle is read through one open handle, its size and inode from that handle, so what is checked is what is read.
 */
export const look = (tail: Tail) =>
  Effect.scoped(Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const handle = yield* fs.open(tail.file, { flag: "r" })
    const info = yield* handle.stat
    const size = globalThis.Number(info.size)
    const ino = Option.getOrUndefined(info.ino)
    if (size < tail.offset || (tail.ino !== undefined && ino !== undefined && ino !== tail.ino)) restart(tail)
    tail.ino = ino
    if (size === tail.offset) return []
    const read = yield* handle.readAlloc(Math.min(size - tail.offset, CHUNK), {
      position: globalThis.BigInt(tail.offset)
    })
    if (Option.isNone(read)) return []
    tail.offset += read.value.length
    return linesOf(tail, read.value)
  }))

/** A bundle's lines from `offset` on, as Server-Sent Events: a look each `POLL`, a keep-alive when there is nothing. */
export const tail = (
  file: string,
  offset: number,
  ino: bigint | undefined
): Stream.Stream<string, never, FileSystem.FileSystem> =>
  Stream.unwrap(Effect.map(begin(file, offset, ino), (state) => {
    const poll = Effect.map(Effect.orElseSucceed(look(state), () => []), (events): ReadonlyArray<string> => {
      state.idle = events.length === 0 ? state.idle + 1 : 0
      if (state.idle < IDLE) return events
      state.idle = 0
      return [": keep-alive\n\n"]
    })
    const retry = Sse.encoder.write(new Sse.Retry({ duration: Duration.seconds(1), lastEventId: undefined }))
    return Stream.concat(Stream.make(retry), Stream.flattenIterable(Stream.mapEffect(Stream.tick(POLL), () => poll)))
  }))

/**
 * The route of `/api/live`: the bundle `?from=` names (confined to `roots`), or `fallback`, or the latest run; tailed
 * from the `Last-Event-ID` resumed, else `?at=`, else its end. An `at` that is no offset is a 400.
 */
export const route = (fallback: string | undefined, roots: ReadonlyArray<string>) =>
  Effect.gen(function*() {
    const params = yield* HttpServerRequest.ParsedSearchParams
    const request = yield* HttpServerRequest.HttpServerRequest
    const fs = yield* FileSystem.FileSystem
    const source = yield* sourceOf((yield* Guard.pathParam(params, "from", roots, true)) ?? fallback)
    if (isRemote(source) || !String.endsWith(".ndjson")(source)) {
      return Guard.problem(400, `${source} is not a bundle being written: live tails an NDJSON bundle (ED_BUNDLE)`)
    }
    const info = yield* Effect.mapError(
      fs.stat(source),
      () => new Unanswered({ message: `no bundle at ${source}`, reason: "source" })
    )
    const size = globalThis.Number(info.size)
    const at = Guard.single(params, "at")
    const asked = at === undefined ? size : at === "start" ? 0 : offsetOf(at)
    if (asked === undefined) return Guard.problem(400, `at: ${at} is no offset: a whole number of bytes, or start`)
    const resumed = Option.getOrUndefined(Headers.get(request.headers, "last-event-id"))
    const wanted = (resumed === undefined ? undefined : offsetOf(resumed)) ?? asked
    const offset = wanted > size ? 0 : wanted
    return HttpServerResponse.stream(
      Stream.encodeText(
        Stream.provideService(tail(source, offset, Option.getOrUndefined(info.ino)), FileSystem.FileSystem, fs)
      ),
      { contentType: "text/event-stream", headers: { "cache-control": "no-cache", "x-accel-buffering": "no" } }
    )
  })
