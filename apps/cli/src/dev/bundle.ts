/**
 * A run's trace bundle (`Observe.TraceBundle`) on disk, and the forms other tools read it in.
 *
 * - `readBundle` reads one from a source: a bundle as JSON (`.json`), as NDJSON lines (`.ndjson`, `Observe.BundleLine`,
 *   each line bounded by `maxLineBytes` through `effect/encoding/Ndjson`), as SchemaBinary bytes (`.bin`), or a span log
 *   (`.jsonl`, the lines `./telemetry.ts` writes under `ED_SPAN_LOG`: spans and no events). A folder is every span log
 *   and bundle under it (a `.json` only if it reads as one), read as one: the processes of one run (a test run's
 *   workers) each write their own, and their fibers are told apart by process (`merge`).
 * - `writeBundle` writes one in any of the three forms, NDJSON bounded the same way: a line longer than `maxLineBytes`
 *   is left out and counted in the footer's drops, so what is written can always be read back.
 * - `toJaeger` is the bundle as Jaeger's JSON (what its UI uploads and its query API answers), `csv` a table as CSV
 *   (`effect/encoding/Csv`), and `repro` a reproducer: one zip (`effect/encoding/Zip`) with the bundle, its Perfetto,
 *   speedscope and Jaeger forms, the match-stats leaderboards as CSV, and a README saying what each file is.
 *
 * Dev-only, like the rest of this folder: the published command has none of it.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Csv from "effect/encoding/Csv"
import * as Ndjson from "effect/encoding/Ndjson"
import * as SchemaBinary from "effect/encoding/SchemaBinary"
import * as Zip from "effect/encoding/Zip"
import * as FileSystem from "effect/FileSystem"
import * as Formatter from "effect/Formatter"
import * as Match from "effect/Match"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as SchemaJITCompiler from "effect/schema/SchemaJITCompiler"
import * as SchemaAST from "effect/SchemaAST"
import * as Stream from "effect/Stream"
import * as String from "effect/String"

/** A bundle could not be read or written: the file or folder, and why. */
export class BundleError extends Schema.TaggedError<
  BundleError,
  { readonly "~effect-diagram/dev/BundleError": unique symbol }
>()("BundleError", { source: Schema.String, reason: Schema.String }) {
  override get message(): string {
    return `${this.source}: ${this.reason}`
  }
}

/** How a bundle is written: one JSON value, NDJSON lines, or SchemaBinary bytes. */
export type Format = "json" | "ndjson" | "binary"

/** The most bytes one NDJSON line may hold, read or written, unless told: a pass's boxes for a large scene fit. */
export const MAX_LINE_BYTES = 16 * 1024 * 1024

/** How a bundle is read or written. */
export interface Options {
  /** The most bytes one NDJSON line may hold (`MAX_LINE_BYTES`). */
  readonly maxLineBytes?: number | undefined
}

/** The form a file's name says: `.json`, `.bin`, `.ndjson`; a span log (`.jsonl`) is none of them. */
export const formatOf = (file: string): Format | undefined =>
  String.endsWith(file, ".json")
    ? "json"
    : String.endsWith(file, ".bin")
    ? "binary"
    : String.endsWith(file, ".ndjson")
    ? "ndjson"
    : undefined

const SPAN_LOG = ".jsonl"

const BinaryBundle = SchemaBinary.toCodec(Observe.TraceBundle)
const encodeUnknownJson = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))
const encodePerfetto = Schema.encodeEffect(Schema.fromJsonString(Observe.PerfettoTrace))
const encodeSpeedscope = Schema.encodeEffect(Schema.fromJsonString(Observe.SpeedscopeFile))

/** The schemas a bundle is read and written by, as `codecsOf` is given them. */
const SCHEMAS = {
  json: Observe.TraceBundleJson,
  binary: BinaryBundle,
  line: Observe.BundleLineJson,
  span: Observe.SpanData
} as const

/**
 * The codecs of a bundle, its lines and a span log's spans, made of `schemas`. A codec resolves its parser on its first
 * use and keeps it, so these are made when first asked for (`codecs`) and made again after `enableJit`: a codec used
 * before the JIT was enabled would keep its interpreted parser. (Made of a parameter, not of the module's schemas
 * directly, they are what `hoist-schema-codecs` lets a function build: built once each time `enableJit` asks.)
 */
const codecsOf = (schemas: typeof SCHEMAS) => ({
  encodeJson: Schema.encodeEffect(schemas.json),
  decodeJson: Schema.decodeUnknownEffect(schemas.json),
  encodeBinary: Schema.encodeEffect(schemas.binary),
  decodeBinary: Schema.decodeUnknownEffect(schemas.binary),
  encodeLine: Schema.encodeEffect(schemas.line),
  decodeSpan: Schema.decodeUnknownOption(schemas.span)
})
type Codecs = ReturnType<typeof codecsOf>

/** The codecs in use, once made. */
const made: { codecs: Codecs | undefined } = { codecs: undefined }

/** The codecs in use: made on the first read or write, and again on the first after `enableJit`. */
const codecs = (): Codecs => (made.codecs ??= codecsOf(SCHEMAS))

/**
 * Compiles the codecs of bundles, their lines and span logs ahead of their first use (`SchemaJITCompiler.enable`), for
 * reading 10⁵–10⁶ lines faster: `ED_SCHEMA_JIT=1`. A bundle's JSON and a line's are compiled both ways (an encoder
 * parses the flipped AST), and the codecs are made again, so one used before this takes the JIT too. Where code
 * generation is blocked they stay interpreted.
 */
export const enableJit = (): void => {
  for (const schema of [Observe.TraceBundle, Observe.BundleLine, Observe.SpanData, Observe.Entry, Observe.Event]) {
    SchemaJITCompiler.enable(schema.ast)
  }
  for (const json of [Observe.TraceBundleJson, Observe.BundleLineJson]) {
    SchemaJITCompiler.enable(json.ast)
    SchemaJITCompiler.enable(SchemaAST.flip(json.ast))
  }
  made.codecs = undefined
}

// ── Errors ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Why `error` stopped a read or a write, in one line. */
const reasonOf = (error: unknown): string => {
  if (Ndjson.isNdjsonError(error)) {
    const cause = Predicate.isError(error.cause) ? `: ${error.cause.message}` : ""
    return `${error.reason ?? error.kind}${cause}`
  }
  return Predicate.isError(error) ? error.message : globalThis.String(error)
}

/** Any failure of reading or writing `source`, as a `BundleError`. */
const failedAt = (source: string) => (error: unknown): BundleError =>
  new BundleError({ source, reason: String.replace(reasonOf(error), /\s*\n\s*/g, " ") })

// ── Reading ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A last line with no terminator that does not read: a writer stopped in the middle of it. */
const tornTail = (error: unknown): boolean => Ndjson.isNdjsonError(error) && error.unterminated === true

/**
 * What an NDJSON file holds, as `decoded` reads its bytes: every value, in order. A last line cut short is left out;
 * any other line that does not read (or that passes `maxLineBytes`) fails the read.
 */
const collected = <A, E>(
  file: string,
  decoded: (bytes: Stream.Stream<Uint8Array, PlatformError.PlatformError>) => Stream.Stream<A, E>
) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const out: Array<A> = []
    yield* decoded(fs.stream(file)).pipe(
      Stream.runForEachArray((values) =>
        Effect.sync(() => {
          for (const value of values) out.push(value)
        })
      ),
      Effect.catchIf(tornTail, () => Effect.void),
      Effect.mapError(failedAt(file))
    )
    return out
  })

/** A bundle's NDJSON lines (`Observe.BundleLine`), each at most `max` bytes, as the bundle they say. */
const readLines = (file: string, max: number) =>
  Effect.map(
    collected(file, (bytes) =>
      Stream.pipeThroughChannel(
        bytes,
        Ndjson.decodeSchema(Observe.BundleLine)<PlatformError.PlatformError>({
          ignoreEmptyLines: true,
          maxLineBytes: max
        })
      )),
    Observe.bundleOfLines
  )

/** A span log's spans: each line that reads as a span, in the order they ended. */
const readSpanLog = (file: string, max: number) =>
  Effect.map(
    collected(file, (bytes) =>
      Stream.pipeThroughChannel(
        bytes,
        Ndjson.decode<PlatformError.PlatformError>({ ignoreEmptyLines: true, maxLineBytes: max })
      )),
    (values) => {
      const { decodeSpan } = codecs()
      return Array.getSomes(Array.map(values, (value) => decodeSpan(value)))
    }
  )

/** The end of a span, ms since the epoch. */
const byEnd = Order.mapInput(Order.Number, (s: Observe.SpanData) => s.start + s.ms)

/** Spans alone as a bundle: a span log's, filed under the run its name says. */
const ofSpans = (run: string, spans: ReadonlyArray<Observe.SpanData>): Observe.TraceBundle => ({
  version: 1,
  service: "span-log",
  run,
  started: spans.length === 0 ? 0 : Array.reduce(spans, Infinity, (least, s) => Math.min(least, s.start)),
  spans,
  entries: [],
  dropped: 0
})

/** The bundle in one file, by the form its name says; a name that says none is read as NDJSON lines. */
const readFile = (file: string, max: number): Effect.Effect<Observe.TraceBundle, BundleError, FileSystem.FileSystem> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    if (String.endsWith(file, SPAN_LOG)) {
      const name = Option.getOrElse(Array.last(String.split(file, "/")), () => file)
      return ofSpans(String.replace(name, /\.jsonl$/, ""), yield* readSpanLog(file, max))
    }
    switch (formatOf(file)) {
      case "json":
        return yield* Effect.mapError(Effect.flatMap(fs.readFileString(file), codecs().decodeJson), failedAt(file))
      case "binary":
        return yield* Effect.mapError(Effect.flatMap(fs.readFile(file), codecs().decodeBinary), failedAt(file))
      default:
        return yield* readLines(file, max)
    }
  })

type FiberEvent = Extract<Observe.Event, { readonly _tag: "FiberEvent" }>

/** Whether an event is a fiber's own: its start, a wait, its end. */
const isFiberEvent = Observe.Event.isAnyOf(["FiberEvent"])
/** Whether an event may say the fiber it was told on: a log line, a failure. */
const isOnFiber = Observe.Event.isAnyOf(["LogLine", "Failure"])
/** Whether an event is a failure reported. */
const isFailure = Observe.Event.isAnyOf(["Failure"])

/** The process a bundle was written by (`meta.pid`), as text; none when its meta says none. */
const pidOf = (bundle: Observe.TraceBundle): string | undefined => {
  const pid = bundle.meta?.["pid"]
  return pid === undefined ? undefined : globalThis.String(pid)
}

/** The fibers a list names (`#2,#3`, `#1 -> #2 -> #1`) each qualified, the list said as it was. */
const qualifiedList = (text: string, separator: string, joiner: string, qualify: (fiber: string) => string) =>
  Array.join(
    Array.map(Array.filter(Array.map(String.split(text, separator), String.trim), String.isNonEmpty), qualify),
    joiner
  )

/** What a fiber event waits on, with the fibers in it qualified: a join's (`fiber:#2,#3`) and a deadlock's cycle. */
const qualifiedOn = (event: FiberEvent, qualify: (fiber: string) => string): string | undefined => {
  const on = event.on
  if (on === undefined) return undefined
  if (event.op === "deadlock") return qualifiedList(on, "->", " -> ", qualify)
  return String.startsWith(on, "fiber:") ? `fiber:${qualifiedList(String.slice(on, 6), ",", ",", qualify)}` : on
}

/** An event with every fiber it names qualified: a fiber event's own, its parent's and those it waits on; a log's. */
const qualifiedEvent = (event: Observe.Event, qualify: (fiber: string) => string): Observe.Event => {
  if (isFiberEvent(event)) {
    const on = qualifiedOn(event, qualify)
    return {
      ...event,
      fiber: qualify(event.fiber),
      ...(event.parent === undefined ? {} : { parent: qualify(event.parent) }),
      ...(on === undefined ? {} : { on })
    }
  }
  if (isOnFiber(event)) return event.fiber === undefined ? event : { ...event, fiber: qualify(event.fiber) }
  return event
}

/**
 * `bundle` with each fiber id qualified by its process's (`#3` of process 123 is `123:#3`): its events', its spans' and
 * its breadcrumbs'.
 * Each process numbers its fibers from 1, so two processes' `#3` are not one fiber, and a wait of one on the other's
 * would be a deadlock that never was.
 */
const qualified = (bundle: Observe.TraceBundle, pid: string): Observe.TraceBundle => {
  const qualify = (fiber: string) => `${pid}:${fiber}`
  return {
    ...bundle,
    spans: Array.map(
      bundle.spans,
      (span) => (span.fiber === undefined ? span : { ...span, fiber: qualify(span.fiber) })
    ),
    entries: Array.map(bundle.entries, (entry) => ({ ...entry, event: qualifiedEvent(entry.event, qualify) })),
    ...(bundle.breadcrumbs === undefined ? {} : {
      breadcrumbs: Array.map(
        bundle.breadcrumbs,
        (crumb) => (crumb.fiberId === undefined ? crumb : { ...crumb, fiberId: qualify(crumb.fiberId) })
      )
    })
  }
}

/**
 * When bundles began: the earliest start of those that hold a span, an event or a breadcrumb and say when they began (a
 * start of 0 is a bundle that knew none); else the earliest any says; else 0.
 */
const startOf = (bundles: ReadonlyArray<Observe.TraceBundle>): number => {
  const said = Array.filter(bundles, (b) => b.started > 0)
  const held = Array.filter(said, (b) => b.spans.length > 0 || b.entries.length > 0 || (b.breadcrumbs?.length ?? 0) > 0)
  const least = Array.reduce(held.length > 0 ? held : said, Infinity, (n, b) => Math.min(n, b.started))
  return globalThis.Number.isFinite(least) ? least : 0
}

const byStart = Order.mapInput(Order.Number, (crumb: Observe.BreadcrumbRecord) => crumb.startMs)
const byRead = Order.mapInput(Order.Number, (metric: Observe.MetricRecord) => metric.timestampMs)

/**
 * Bundles as one: every span, by when it ended, and every event, by when it was kept, numbered again in that order
 * (each process numbers its own from 0); the breadcrumbs by when each span began, and the metrics' readings by when
 * they were read. The service and run are the first real bundle's, the drops summed, and the start the earliest a
 * bundle with something in it says (`startOf`). Bundles of more than one process (`meta.pid`) have their fibers
 * qualified by it (`123:#3`), so the fibers of two never meet; a bundle that names no process keeps its fibers' ids.
 */
export const merge = (bundles: ReadonlyArray<Observe.TraceBundle>, run: string): Observe.TraceBundle => {
  const [first, ...rest] = bundles
  if (first === undefined) return ofSpans(run, [])
  if (rest.length === 0) return first
  const named = Option.getOrElse(Array.findFirst(bundles, (b) => b.service !== "span-log"), () => first)
  const processes = Array.dedupe(Array.filter(Array.map(bundles, pidOf), Predicate.isNotUndefined))
  const each = processes.length < 2 ? bundles : Array.map(bundles, (b) => {
    const pid = pidOf(b)
    return pid === undefined ? b : qualified(b, pid)
  })
  const tagged = Array.flatMap(each, (bundle, file) => Array.map(bundle.entries, (entry) => ({ file, entry })))
  const ordered = Array.sort(
    tagged,
    Order.combineAll([
      Order.mapInput(Order.Number, (t: (typeof tagged)[number]) => t.entry.at),
      Order.mapInput(Order.Number, (t: (typeof tagged)[number]) => t.file),
      Order.mapInput(Order.Number, (t: (typeof tagged)[number]) => t.entry.seq)
    ])
  )
  const breadcrumbs = Array.sort(Array.flatMap(each, (b) => b.breadcrumbs ?? []), byStart)
  const metrics = Array.sort(Array.flatMap(each, (b) => b.metrics ?? []), byRead)
  return {
    version: 1,
    service: named.service,
    run: named.service === "span-log" ? run : named.run,
    started: startOf(bundles),
    spans: Array.sort(Array.flatMap(each, (b) => b.spans), byEnd),
    entries: Array.map(ordered, ({ entry }, seq) => ({ ...entry, seq })),
    dropped: Array.reduce(bundles, 0, (n, b) => n + b.dropped),
    ...(named.meta === undefined ? {} : { meta: named.meta }),
    ...(breadcrumbs.length === 0 ? {} : { breadcrumbs }),
    ...(metrics.length === 0 ? {} : { metrics })
  }
}

/** The span logs and bundles under a folder, by name: a bundle in any of the three forms. */
const filesIn = (folder: string) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const names = yield* Effect.mapError(fs.readDirectory(folder, { recursive: true }), failedAt(folder))
    const kept = Array.filter(names, (name) => String.endsWith(name, SPAN_LOG) || formatOf(name) !== undefined)
    return Array.map(Array.sort(kept, Order.String), (name) => path.join(folder, name))
  })

/**
 * A folder's file as a bundle: a `.json` one that does not read as a bundle is none (a folder may hold other JSON: an
 * unzipped reproducer's Perfetto and Jaeger files), any other must read.
 */
const readIn = (file: string, max: number) =>
  formatOf(file) === "json"
    ? Effect.map(Effect.option(readFile(file, max)), Option.toArray)
    : Effect.map(readFile(file, max), Array.of)

/**
 * The bundle `source` holds: a bundle file (`.json`, `.ndjson`, `.bin`), a span log (`.jsonl`: its spans, no events),
 * or a folder of span logs and bundles, read as one (`merge`; a `.json` there that is no bundle is passed over). Each NDJSON line may hold at most
 * `options.maxLineBytes` (`MAX_LINE_BYTES`): a longer one fails the read without being read whole.
 */
export const readBundle = (
  source: string,
  options?: Options
): Effect.Effect<Observe.TraceBundle, BundleError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const max = options?.maxLineBytes ?? MAX_LINE_BYTES
    const info = yield* Effect.mapError(fs.stat(source), failedAt(source))
    if (info.type !== "Directory") return yield* readFile(source, max)
    const files = yield* filesIn(source)
    const bundles = yield* Effect.forEach(files, (file) => readIn(file, max), { concurrency: 4 })
    return merge(Array.flatten(bundles), path.basename(source))
  }).pipe(Effect.withSpan("effect-diagram/dev/bundle/read", { attributes: { source } }))

// ── Writing ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const utf8 = new TextEncoder()

/** The UTF-8 bytes of `text`, measured only when its length leaves it in doubt. */
const fits = (text: string, max: number): boolean => text.length * 3 <= max || utf8.encode(text).length <= max

/** The lines written at once. */
const BATCH = 4096

/** A line as NDJSON text, its terminator too; none when it passes `max` bytes. */
const lineOf = (line: Observe.BundleLine, max: number): Effect.Effect<string, Schema.SchemaError> =>
  Effect.map(codecs().encodeLine(line), (text) => (fits(text, max) ? `${text}\n` : ""))

/**
 * The header's line: with the bundle's `meta`, or without it when with it the line would pass `max` bytes (the run is
 * still named); none when even that would.
 */
const headerOf = (bundle: Observe.TraceBundle, max: number): Effect.Effect<string, Schema.SchemaError> => {
  const bare = {
    _tag: "Header",
    version: 1,
    service: bundle.service,
    run: bundle.run,
    started: bundle.started
  } as const
  return bundle.meta === undefined
    ? lineOf(bare, max)
    : Effect.filterOrElse(lineOf({ ...bare, meta: bundle.meta }, max), String.isNonEmpty, () => lineOf(bare, max))
}

/** Whether a bundle's line is of its body (a span, an entry, a breadcrumb, a reading), not its header or footer. */
const isBodyLine = Match.type<Observe.BundleLine>().pipe(
  Match.tag("Header", "Footer", () => false),
  Match.orElse(() => true)
)

/**
 * A bundle as NDJSON text, a batch of lines at a time: the header, the spans, the entries, the breadcrumbs, the metrics'
 * readings, and the footer, whose drops count each of those lines longer than `max` bytes, left out. No line written
 * passes `max`: the header leaves its `meta` out first, and a header or footer that cannot fit is left out too, so what is written reads back with `max`.
 */
const ndjsonStream = (bundle: Observe.TraceBundle, max: number): Stream.Stream<string, Schema.SchemaError> => {
  const body = Array.filter(Observe.linesOf(bundle), isBodyLine)
  const refused = { count: 0 }
  const batches = Stream.mapEffect(
    Stream.fromIterable(Array.chunksOf(body, BATCH)),
    (batch) =>
      Effect.map(Effect.forEach(batch, (line) => lineOf(line, max), { concurrency: 1 }), (texts) => {
        refused.count += Array.filter(texts, String.isEmpty).length
        return Array.join(texts, "")
      })
  )
  const footer = Stream.fromEffect(
    Effect.suspend(() => lineOf({ _tag: "Footer", dropped: bundle.dropped + refused.count }, max))
  )
  return Stream.concat(Stream.concat(Stream.fromEffect(headerOf(bundle, max)), batches), footer)
}

/** A bundle as NDJSON text in one string, each line bounded as `ndjsonStream` bounds it. */
export const ndjsonText = (bundle: Observe.TraceBundle, options?: Options): Effect.Effect<string, Schema.SchemaError> =>
  Stream.mkString(ndjsonStream(bundle, options?.maxLineBytes ?? MAX_LINE_BYTES))

/** The bytes of `bundle` in `format`. */
const bytesOf = (
  bundle: Observe.TraceBundle,
  format: Format,
  max: number
): Stream.Stream<Uint8Array, Schema.SchemaError> => {
  switch (format) {
    case "json":
      return Stream.encodeText(Stream.fromEffect(codecs().encodeJson(bundle)))
    case "binary":
      return Stream.fromEffect(codecs().encodeBinary(bundle))
    case "ndjson":
      return Stream.encodeText(ndjsonStream(bundle, max))
  }
}

/** How many bundles this process has begun writing: each one's partial file is its own. */
const begun = { writes: 0 }

/**
 * `bundle` in `file`, in `format` (the one its name says, NDJSON otherwise), its folder made: written beside it first,
 * under a name no other write has (the process's id and the write's number), and moved over it once whole, so a reader
 * never sees half of one and two writes of one file never write into one another. A write that fails or is interrupted
 * removes what it wrote. NDJSON lines longer than `options.maxLineBytes` are left out and counted in the footer's drops.
 */
export const writeBundle = (
  file: string,
  bundle: Observe.TraceBundle,
  format?: Format,
  options?: Options
): Effect.Effect<void, BundleError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const partial = `${file}.${process.pid}-${++begun.writes}.partial`
    yield* fs.makeDirectory(path.dirname(path.resolve(file)), { recursive: true })
    yield* Effect.onError(
      Effect.andThen(
        Stream.run(
          bytesOf(bundle, format ?? formatOf(file) ?? "ndjson", options?.maxLineBytes ?? MAX_LINE_BYTES),
          fs.sink(partial)
        ),
        fs.rename(partial, file)
      ),
      () => Effect.ignore(fs.remove(partial, { force: true }))
    )
  }).pipe(
    Effect.mapError(failedAt(file)),
    Effect.withSpan("effect-diagram/dev/bundle/write", { attributes: { file } })
  )

// ── Jaeger ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A key and a typed value, as Jaeger's JSON holds a span's tags and a log's fields. */
export interface JaegerTag {
  readonly key: string
  readonly type: "string" | "bool" | "int64" | "float64"
  readonly value: string | number | boolean
}

/** A span as Jaeger's JSON holds it: times in microseconds since the epoch. */
export interface JaegerSpan {
  readonly traceID: string
  readonly spanID: string
  readonly operationName: string
  readonly references: ReadonlyArray<
    { readonly refType: "CHILD_OF" | "FOLLOWS_FROM"; readonly traceID: string; readonly spanID: string }
  >
  readonly startTime: number
  readonly duration: number
  readonly tags: ReadonlyArray<JaegerTag>
  readonly logs: ReadonlyArray<{ readonly timestamp: number; readonly fields: ReadonlyArray<JaegerTag> }>
  readonly processID: string
  readonly flags: number
}

/** Traces as Jaeger's JSON holds them: what its UI uploads and its query API (`/api/traces`) answers. */
export interface JaegerFile {
  readonly data: ReadonlyArray<{
    readonly traceID: string
    readonly spans: ReadonlyArray<unknown>
    readonly processes: Record<string, unknown>
  }>
}

/** Milliseconds as whole microseconds. */
const micros = (ms: number): number => Math.round(ms * 1000)

/** A value as a tag, typed as Jaeger types it; a list or a record as its JSON. */
const tagOf = (key: string, value: unknown): JaegerTag =>
  Predicate.isString(value)
    ? { key, type: "string", value }
    : Predicate.isBoolean(value)
    ? { key, type: "bool", value }
    : Predicate.isNumber(value) && Number.isFinite(value)
    ? { key, type: Number.isInteger(value) ? "int64" : "float64", value }
    : { key, type: "string", value: Predicate.isUndefined(value) ? "" : Formatter.formatJson(value) }

const tagsOf = (attributes: Readonly<Record<string, unknown>>): ReadonlyArray<JaegerTag> =>
  Array.map(Record.toEntries(attributes), ([key, value]) => tagOf(key, value))

/** The process every span of a bundle ran in. */
const PROCESS = "p1"

/** A span as Jaeger holds it, with its events and the bundle's events filed under it as its logs. */
const jaegerSpan = (span: Observe.SpanData, entries: ReadonlyArray<Observe.Entry>): JaegerSpan => ({
  traceID: span.trace,
  spanID: span.id,
  operationName: span.name,
  references: [
    ...(span.parent === undefined ? [] : [{ refType: "CHILD_OF" as const, traceID: span.trace, spanID: span.parent }]),
    ...Array.map(
      span.links ?? [],
      (link) => ({ refType: "FOLLOWS_FROM" as const, traceID: link.trace, spanID: link.span })
    )
  ],
  startTime: micros(span.start),
  duration: micros(span.ms),
  tags: [
    ...tagsOf(span.attrs),
    ...(span.fiber === undefined ? [] : [tagOf("fiber", span.fiber)]),
    ...(span.ok ? [] : [tagOf("error", true)])
  ],
  logs: Array.sort(
    [
      ...Array.map(span.events ?? [], (event) => ({
        timestamp: micros(span.start + event.ms),
        fields: [tagOf("event", event.name), ...tagsOf(event.attrs)]
      })),
      ...Array.map(entries, (entry) => {
        const form = Observe.toSpanEvent(entry.event)
        return {
          timestamp: micros(entry.at),
          fields: [tagOf("event", form.name), tagOf("seq", entry.seq), ...tagsOf(form.attributes)]
        }
      })
    ],
    Order.mapInput(Order.Number, (log: { readonly timestamp: number }) => log.timestamp)
  ),
  processID: PROCESS,
  flags: 1
})

/**
 * `bundle` as Jaeger's JSON: one trace for each trace its spans are in, each span with its parent (`CHILD_OF`), its
 * links (`FOLLOWS_FROM`), its attributes as tags (`error` on a failed one) and, as its logs, its own events and the
 * bundle's events filed under it (named `ed.obs.<Tag>`, their fields flattened as `Observe.toSpanEvent` does).
 */
export const toJaeger = (bundle: Observe.TraceBundle): JaegerFile => {
  // Filed by trace and span: a span's id is unique in its trace alone.
  const keyOf = (trace: string, span: string) => `${trace}\u0000${span}`
  const filed = Array.groupBy(
    Array.filter(bundle.entries, (e) => e.span !== undefined),
    (e) => keyOf(e.trace ?? "", e.span ?? "")
  )
  const traces = Array.groupBy(bundle.spans, (span) => span.trace)
  const process = {
    serviceName: bundle.service,
    tags: [tagOf("run", bundle.run), ...tagsOf(bundle.meta ?? {})]
  }
  return {
    data: Array.map(Record.toEntries(traces), ([traceID, spans]) => ({
      traceID,
      spans: Array.map(spans, (span) => jaegerSpan(span, filed[keyOf(span.trace, span.id)] ?? [])),
      processes: { [PROCESS]: process }
    }))
  }
}

// ── CSV ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What a spreadsheet reads a cell as a formula by when it begins with it, as text: `=`, `+`, `-`, `@`, a tab, a CR. */
const FORMULA = /^[=+\-@\t\r]/

/** A value as a cell's text: text a spreadsheet would run as a formula with a `'` before it, so it is read as text. */
const cellOf = (value: string | number | boolean): string =>
  Predicate.isString(value) && FORMULA.test(value) ? `'${value}` : globalThis.String(value)

/**
 * Rows as CSV text (`effect/encoding/Csv`, RFC 4180): a header of `columns` (the first row's keys unless given), then
 * each row's values in that order, a key a row lacks an empty cell. No rows, the header alone; no columns either, no
 * text. Text a spreadsheet would take for a formula (`=SUM(A1)`, `@cmd`, `-1+2`) is written with a `'` before it
 * (OWASP's advice on CSV injection); numbers and booleans as they are.
 */
export const csv = (
  rows: ReadonlyArray<Readonly<Record<string, string | number | boolean>>>,
  columns?: ReadonlyArray<string>
): string => {
  const named = columns ?? Option.match(Array.head(rows), { onNone: () => [], onSome: Record.keys })
  if (named.length === 0) return ""
  const records = Array.map(rows, (row) => Record.map(row, cellOf))
  return Effect.runSync(
    Stream.mkString(
      Stream.pipeThroughChannel(
        Stream.fromIterable(records),
        Csv.encodeString({ columns: named, headers: true })
      )
    )
  )
}

// ── Reproducer ────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A path as a zip entry may hold it: `/` separators, no leading `/`, no drive (`C:`), no NUL, no `.` or `..`. The NULs
 * and drives go before the path is split, so neither can hide a `..` (`..\0`) or a drive (`\0C:`) from the split.
 */
const entryPath = (name: string): string => {
  const plain = String.replace(String.replace(name, /\0/g, ""), /\\/g, "/")
  const parts = Array.filter(
    Array.map(String.split(plain, "/"), (part) => String.replace(part, /^[A-Za-z]:/, "")),
    (part) => part !== "" && part !== "." && part !== ".."
  )
  return parts.length === 0 ? "extra" : Array.join(parts, "/")
}

/** The files every reproducer holds, in archive order, before any it is given. */
const OWN_FILES = [
  "README.md",
  "bundle.ndjson",
  "perfetto.json",
  "speedscope.json",
  "jaeger.json",
  "match-stats.csv",
  "caches.csv"
] as const

/**
 * The files a reproducer is given, each under its entry's name (`entryPath`), each name once: one a reproducer's own
 * file has, or one given before it, is left out, so an archive never holds two entries of one name.
 */
const extrasOf = <A>(extra: Readonly<Record<string, A>> | undefined): ReadonlyArray<readonly [string, A]> => {
  const taken = new Set<string>(OWN_FILES)
  return Array.filter(
    Array.map(Record.toEntries(extra ?? {}), ([name, content]) => [entryPath(name), content] as const),
    ([name]) => {
      if (taken.has(name)) return false
      taken.add(name)
      return true
    }
  )
}

/** The files `repro` puts in its zip given `extra`, in archive order: what it holds, without reading the zip. */
export const reproNames = (extra?: Readonly<Record<string, unknown>>): ReadonlyArray<string> => [
  ...OWN_FILES,
  ...Array.map(extrasOf(extra), ([name]) => name)
]

/** What a reproducer holds, as its README says it. */
const readme = (bundle: Observe.TraceBundle, extra: ReadonlyArray<string>): string => {
  const failures = Array.flatMap(
    bundle.entries,
    ({ event }) => isFailure(event) ? [`- ${event.defect ? "defect" : "failure"} (${event.tag}): ${event.message}`] : []
  )
  const meta = Array.map(Record.toEntries(bundle.meta ?? {}), ([key, value]) => `- ${key}: ${value}`)
  return Array.join(
    [
      `# Reproducer: ${bundle.service}, run ${bundle.run}`,
      "",
      `Started ${DateTime.formatIso(DateTime.makeUnsafe(bundle.started))}: ${bundle.spans.length} spans, ` +
      `${bundle.entries.length} events, ${bundle.dropped} lost.`,
      ...(meta.length === 0 ? [] : ["", "## The run", "", ...meta]),
      ...(failures.length === 0 ? [] : ["", "## What failed", "", ...failures]),
      "",
      "## The files",
      "",
      "- `bundle.ndjson`: the whole trace, one line each (`Observe.BundleLine`): `effect-diagram dev <question> " +
      "--from bundle.ndjson`.",
      "- `perfetto.json`: Chrome trace events: open in https://ui.perfetto.dev.",
      "- `speedscope.json`: the spans as a flame graph: open in https://www.speedscope.app.",
      "- `jaeger.json`: the traces as Jaeger's JSON: upload in Jaeger's UI (Search, JSON File).",
      "- `match-stats.csv`: each look rule's matches, misses and overrides (`Observe.matchStats`).",
      "- `caches.csv`: each cache's hits, misses and hit rate.",
      ...Array.map(extra, (name) => `- \`${name}\``),
      ""
    ],
    "\n"
  )
}

/** Byte chunks as one array. */
const concat = (chunks: ReadonlyArray<Uint8Array>): Uint8Array => {
  const out = new Uint8Array(Array.reduce(chunks, 0, (n, chunk) => n + chunk.length))
  Array.reduce(chunks, 0, (offset, chunk) => {
    out.set(chunk, offset)
    return offset + chunk.length
  })
  return out
}

/** Entries as one zip archive's bytes. */
const zipOf = (entries: ReadonlyArray<Zip.ContentEntry>): Effect.Effect<Uint8Array, Zip.ZipError> =>
  Effect.map(Stream.runCollect(Stream.pipeThroughChannel(Stream.fromIterable(entries), Zip.encode())), concat)

/** A file a zip holds: its path in the archive and its bytes. */
export interface Unzipped {
  readonly path: string
  readonly content: Uint8Array
}

/** The files a zip holds (`effect/encoding/Zip`), in archive order, each read whole; its folders are left out. */
export const unzip = (zip: Uint8Array): Effect.Effect<ReadonlyArray<Unzipped>, BundleError> =>
  Stream.make(zip).pipe(
    Stream.pipeThroughChannel(Zip.decode()),
    Stream.mapEffect((entry) =>
      Effect.map(Stream.runCollect(entry.body), (chunks) => ({ header: entry.header, content: concat(chunks) }))
    ),
    Stream.filter(({ header }) => header.type === "File"),
    Stream.map(({ content, header }): Unzipped => ({ path: header.path, content })),
    Stream.runCollect,
    Effect.mapError(failedAt("zip"))
  )

/**
 * A reproducer for `bundle`, as one zip's bytes: `bundle.ndjson`, `perfetto.json` (`Observe.toPerfetto`),
 * `speedscope.json` (`Observe.toSpeedscope`), `jaeger.json` (`toJaeger`), `match-stats.csv` and `caches.csv`
 * (`Observe.matchStats`), a `README.md` saying what the run was, what failed in it and what each file is, and each of
 * `extra` under its name, once (`reproNames` lists them). Every entry is dated 1980-01-01, so the same bundle makes
 * the same bytes.
 */
export const repro = (
  bundle: Observe.TraceBundle,
  extra?: Readonly<Record<string, string | Uint8Array>>
): Effect.Effect<Uint8Array> =>
  Effect.gen(function*() {
    const stats = Observe.matchStats(bundle.entries)
    const added = extrasOf(extra)
    return yield* zipOf([
      Zip.file("README.md", readme(bundle, Array.map(added, ([name]) => name))),
      Zip.file("bundle.ndjson", yield* ndjsonText(bundle)),
      Zip.file("perfetto.json", yield* encodePerfetto(Observe.toPerfetto(bundle))),
      Zip.file("speedscope.json", yield* encodeSpeedscope(Observe.toSpeedscope(bundle))),
      Zip.file("jaeger.json", yield* encodeUnknownJson(toJaeger(bundle))),
      Zip.file("match-stats.csv", csv(stats.rules, Record.keys(Observe.RuleRow.fields))),
      Zip.file("caches.csv", csv(stats.caches, Record.keys(Observe.CacheRow.fields))),
      ...Array.map(added, ([name, content]) => Zip.file(name, content))
    ])
  }).pipe(Effect.orDie, Effect.withSpan("effect-diagram/dev/bundle/repro"))
