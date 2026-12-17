/**
 * A run's trace bundle (`Observe.TraceBundle`) on disk, and the forms other tools read it in.
 *
 * - `readBundle` reads one from a source: a bundle as JSON (`.json`), as NDJSON lines (`.ndjson`, `Observe.BundleLine`,
 *   each line bounded by `maxLineBytes` through `effect/encoding/Ndjson`), as SchemaBinary bytes (`.bin`), or a span log
 *   (`.jsonl`, the lines `./telemetry.ts` writes under `ED_SPAN_LOG`: spans and no events). A folder is every span log
 *   and NDJSON bundle under it, read as one: the processes of one run (a test run's workers) each write their own.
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
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as SchemaJITCompiler from "effect/schema/SchemaJITCompiler"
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
const encodeJson = Schema.encodeEffect(Observe.TraceBundleJson)
const decodeJson = Schema.decodeUnknownEffect(Observe.TraceBundleJson)
const encodeBinary = Schema.encodeEffect(BinaryBundle)
const decodeBinary = Schema.decodeUnknownEffect(BinaryBundle)
const encodeLine = Schema.encodeEffect(Observe.BundleLineJson)
const decodeSpan = Schema.decodeUnknownOption(Observe.SpanData)
const encodeUnknownJson = Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))
const encodePerfetto = Schema.encodeEffect(Schema.fromJsonString(Observe.PerfettoTrace))
const encodeSpeedscope = Schema.encodeEffect(Schema.fromJsonString(Observe.SpeedscopeFile))

/**
 * Compiles the decoders of bundles, their lines and span logs ahead of their first use (`SchemaJITCompiler.enable`),
 * for reading 10⁵–10⁶ lines faster: `ED_SCHEMA_JIT=1`. Where code generation is blocked they stay interpreted.
 */
export const enableJit = (): void => {
  for (const schema of [Observe.TraceBundle, Observe.BundleLine, Observe.SpanData, Observe.Entry, Observe.Event]) {
    SchemaJITCompiler.enable(schema.ast)
  }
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
    (values) => Array.getSomes(Array.map(values, (value) => decodeSpan(value)))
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
        return yield* Effect.mapError(Effect.flatMap(fs.readFileString(file), decodeJson), failedAt(file))
      case "binary":
        return yield* Effect.mapError(Effect.flatMap(fs.readFile(file), decodeBinary), failedAt(file))
      default:
        return yield* readLines(file, max)
    }
  })

/**
 * Bundles as one: every span, by when it ended, and every event, by when it was kept, numbered again in that order
 * (each process numbers its own from 0). The service and run are the first real bundle's, and the drops summed.
 */
export const merge = (bundles: ReadonlyArray<Observe.TraceBundle>, run: string): Observe.TraceBundle => {
  const [first, ...rest] = bundles
  if (first === undefined) return ofSpans(run, [])
  if (rest.length === 0) return first
  const named = Option.getOrElse(Array.findFirst(bundles, (b) => b.service !== "span-log"), () => first)
  const tagged = Array.flatMap(bundles, (bundle, file) => Array.map(bundle.entries, (entry) => ({ file, entry })))
  const ordered = Array.sort(
    tagged,
    Order.combineAll([
      Order.mapInput(Order.Number, (t: (typeof tagged)[number]) => t.entry.at),
      Order.mapInput(Order.Number, (t: (typeof tagged)[number]) => t.file),
      Order.mapInput(Order.Number, (t: (typeof tagged)[number]) => t.entry.seq)
    ])
  )
  return {
    version: 1,
    service: named.service,
    run: named.service === "span-log" ? run : named.run,
    started: Array.reduce(bundles, Infinity, (least, b) => Math.min(least, b.started)),
    spans: Array.sort(Array.flatMap(bundles, (b) => b.spans), byEnd),
    entries: Array.map(ordered, ({ entry }, seq) => ({ ...entry, seq })),
    dropped: Array.reduce(bundles, 0, (n, b) => n + b.dropped),
    ...(named.meta === undefined ? {} : { meta: named.meta })
  }
}

/** The span logs and NDJSON bundles under a folder, by name. */
const filesIn = (folder: string) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const names = yield* Effect.mapError(fs.readDirectory(folder, { recursive: true }), failedAt(folder))
    const kept = Array.filter(names, (name) => String.endsWith(name, SPAN_LOG) || String.endsWith(name, ".ndjson"))
    return Array.map(Array.sort(kept, Order.String), (name) => path.join(folder, name))
  })

/**
 * The bundle `source` holds: a bundle file (`.json`, `.ndjson`, `.bin`), a span log (`.jsonl`: its spans, no events),
 * or a folder of span logs and NDJSON bundles, read as one (`merge`). Each NDJSON line may hold at most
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
    const bundles = yield* Effect.forEach(files, (file) => readFile(file, max), { concurrency: 4 })
    return merge(bundles, path.basename(source))
  }).pipe(Effect.withSpan("effect-diagram/dev/bundle/read", { attributes: { source } }))

// ── Writing ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const utf8 = new TextEncoder()

/** The UTF-8 bytes of `text`, measured only when its length leaves it in doubt. */
const fits = (text: string, max: number): boolean => text.length * 3 <= max || utf8.encode(text).length <= max

/** The lines written at once. */
const BATCH = 4096

/**
 * A bundle as NDJSON text, a batch of lines at a time: the header, the spans, the entries, and the footer, whose drops
 * count each line longer than `max` bytes, left out.
 */
const ndjsonStream = (bundle: Observe.TraceBundle, max: number): Stream.Stream<string, Schema.SchemaError> => {
  const lines = Observe.linesOf(bundle)
  const body = Array.filter(lines, (line) => line._tag !== "Footer")
  const refused = { count: 0 }
  const batches = Stream.mapEffect(
    Stream.fromIterable(Array.chunksOf(body, BATCH)),
    (batch) =>
      Effect.map(Effect.forEach(batch, (line) => encodeLine(line), { concurrency: 1 }), (texts) => {
        const kept = Array.filter(texts, (text) => fits(text, max))
        refused.count += texts.length - kept.length
        return kept.length === 0 ? "" : `${Array.join(kept, "\n")}\n`
      })
  )
  const footer = Stream.fromEffect(
    Effect.suspend(() =>
      Effect.map(encodeLine({ _tag: "Footer", dropped: bundle.dropped + refused.count }), (text) => `${text}\n`)
    )
  )
  return Stream.concat(batches, footer)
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
      return Stream.encodeText(Stream.fromEffect(encodeJson(bundle)))
    case "binary":
      return Stream.fromEffect(encodeBinary(bundle))
    case "ndjson":
      return Stream.encodeText(ndjsonStream(bundle, max))
  }
}

/**
 * `bundle` in `file`, in `format` (the one its name says, NDJSON otherwise), its folder made: written beside it first
 * and moved over it once whole, so a reader never sees half of one. NDJSON lines longer than `options.maxLineBytes`
 * are left out and counted in the footer's drops.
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
    const partial = `${file}.${process.pid}.partial`
    yield* fs.makeDirectory(path.dirname(path.resolve(file)), { recursive: true })
    yield* Stream.run(
      bytesOf(bundle, format ?? formatOf(file) ?? "ndjson", options?.maxLineBytes ?? MAX_LINE_BYTES),
      fs.sink(partial)
    )
    yield* fs.rename(partial, file)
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
  const filed = Array.groupBy(Array.filter(bundle.entries, (e) => e.span !== undefined), (e) => e.span ?? "")
  const traces = Array.groupBy(bundle.spans, (span) => span.trace)
  const process = {
    serviceName: bundle.service,
    tags: [tagOf("run", bundle.run), ...tagsOf(bundle.meta ?? {})]
  }
  return {
    data: Array.map(Record.toEntries(traces), ([traceID, spans]) => ({
      traceID,
      spans: Array.map(spans, (span) => jaegerSpan(span, filed[span.id] ?? [])),
      processes: { [PROCESS]: process }
    }))
  }
}

// ── CSV ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Rows as CSV text (`effect/encoding/Csv`, RFC 4180): a header of `columns` (the first row's keys unless given), then
 * each row's values in that order, a key a row lacks an empty cell. No rows, the header alone; no columns either, no
 * text.
 */
export const csv = (
  rows: ReadonlyArray<Readonly<Record<string, string | number | boolean>>>,
  columns?: ReadonlyArray<string>
): string => {
  const named = columns ?? Option.match(Array.head(rows), { onNone: () => [], onSome: Record.keys })
  if (named.length === 0) return ""
  const records = Array.map(rows, (row) => Record.map(row, (value) => globalThis.String(value)))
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

/** A path as a zip entry may hold it: `/` separators, no leading `/` or drive, no NUL, no `..`. */
const entryPath = (name: string): string => {
  const parts = Array.filter(
    String.split(String.replace(String.replace(name, /\\/g, "/"), /^[A-Za-z]:/, ""), "/"),
    (part) => part !== "" && part !== "." && part !== ".."
  )
  const joined = String.replace(Array.join(parts, "/"), /\0/g, "")
  return joined === "" ? "extra" : joined
}

/** What a reproducer holds, as its README says it. */
const readme = (bundle: Observe.TraceBundle, extra: ReadonlyArray<string>): string => {
  const failures = Array.flatMap(
    bundle.entries,
    ({ event }) =>
      event._tag === "Failure" ? [`- ${event.defect ? "defect" : "failure"} (${event.tag}): ${event.message}`] : []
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
 * `extra` under its name. Every entry is dated 1980-01-01, so the same bundle makes the same bytes.
 */
export const repro = (
  bundle: Observe.TraceBundle,
  extra?: Readonly<Record<string, string | Uint8Array>>
): Effect.Effect<Uint8Array> =>
  Effect.gen(function*() {
    const stats = Observe.matchStats(bundle.entries)
    const added = Array.map(Record.toEntries(extra ?? {}), ([name, content]) => [entryPath(name), content] as const)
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
