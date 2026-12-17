/**
 * Where a question's run comes from: a source read as a trace bundle (a bundle's file, a span log, Jaeger), the
 * reader in effect (`Reader`: the workbench keeps a read a moment), the runs under a folder, and the latest of them,
 * which a question that names no source is asked of. `../questions.ts` asks its questions of what these read.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Config from "effect/Config"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import type * as HttpClient from "effect/http/HttpClient"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import * as Bundle from "../bundle.ts"
import * as Spans from "../spans.ts"
import { SPAN_LOGS } from "../telemetry.ts"

/** A question could not be answered: why, in words for whoever asked, and whether its input or its source was wrong. */
export class Unanswered
  extends Schema.TaggedError<Unanswered, { readonly "~effect-diagram/dev/Unanswered": unique symbol }>()(
    "Unanswered",
    { message: Schema.String, reason: Schema.optionalKey(Schema.Literals(["input", "source", "output"])) }
  )
{}

/** What answering a question needs: files, and a client for Jaeger. */
export type Services = FileSystem.FileSystem | Path.Path | HttpClient.HttpClient

const jaeger = Config.withDefault(Config.String("ED_JAEGER_URL"), Spans.JAEGER_URL)

const isRemote = (source: string): boolean =>
  String.startsWith("jaeger:")(source) || String.startsWith("trace:")(source)

/** Spans Jaeger holds, as a bundle of no events. */
const bundleOfSpans = (source: string, spans: Spans.Log): Observe.TraceBundle => ({
  version: 1,
  service: source,
  run: source,
  started: spans.length === 0 ? 0 : Array.reduce(spans, Infinity, (least, s) => Math.min(least, s.start)),
  spans,
  entries: [],
  dropped: 0
})

/** A source as a bundle: Jaeger's traces through `./spans.ts`, a file or a folder through `./bundle.ts`. */
export const readSource = Effect.fn("effect-diagram/dev/readSource")(function*(source: string) {
  if (isRemote(source)) {
    const url = yield* Effect.orDie(jaeger)
    const spans = yield* Effect.mapError(
      Spans.read(source, url),
      (error) => new Unanswered({ message: `no spans to read at ${source}: ${error.message}`, reason: "source" })
    )
    return bundleOfSpans(source, spans)
  }
  return yield* Effect.mapError(
    Bundle.readBundle(source),
    (error) => new Unanswered({ message: `no trace to read at ${source}: ${error.reason}`, reason: "source" })
  )
})

/** How a source is read: `readSource` unless provided (the workbench keeps what it read a moment). */
export type Read = (source: string) => Effect.Effect<Observe.TraceBundle, Unanswered, Services>

/** The reader in effect. */
export class Reader extends Context.Reference<Read>("effect-diagram/dev/Reader", { defaultValue: () => readSource }) {}

/** A run under a folder: the source to name it by, whether a span log or a bundle, its files, size and last write. */
export const Run = Schema.Struct({
  folder: Schema.String.annotate({
    description: "The source to name as `from`: a span log's folder, a bundle's file."
  }),
  kind: Schema.Literals(["spans", "bundle"]),
  files: Schema.Int,
  bytes: Schema.Finite,
  written: Schema.String
})
export type Run = typeof Run.Type

const isBundleFile = (name: string): boolean => String.endsWith(".ndjson")(name) || String.endsWith(".bin")(name)

/** The runs under `folder`, the latest written first: each span log's folder, and each bundle's file. */
export const runsIn = Effect.fn("effect-diagram/dev/runsIn")(function*(folder: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  if (!(yield* fs.exists(folder))) return []
  const names = yield* fs.readDirectory(folder, { recursive: true })
  const found = yield* Effect.forEach(
    Array.filter(names, (name) => String.endsWith(".jsonl")(name) || isBundleFile(name)),
    (name) =>
      Effect.map(fs.stat(path.join(folder, name)), (info) => ({
        file: path.join(folder, name),
        folder: path.dirname(path.join(folder, name)),
        bundle: isBundleFile(name),
        bytes: globalThis.Number(info.size),
        written: Option.match(info.mtime, { onNone: () => "", onSome: (at) => at.toISOString() })
      })),
    { concurrency: 8 }
  )
  const logs = Array.map(
    Record.values(Array.groupBy(Array.filter(found, (f) => !f.bundle), (f) => f.folder)),
    (files): Run => ({
      folder: files[0].folder,
      kind: "spans",
      files: files.length,
      bytes: Array.reduce(files, 0, (n, f) => n + f.bytes),
      written: Array.reduce(files, "", (latest, f) => (f.written > latest ? f.written : latest))
    })
  )
  const bundles = Array.map(
    Array.filter(found, (f) => f.bundle),
    (f): Run => ({ folder: f.file, kind: "bundle", files: 1, bytes: f.bytes, written: f.written })
  )
  return Array.sort([...logs, ...bundles], Order.flip(Order.mapInput(Order.String, (r: Run) => r.written)))
})

/** The latest run under `SPAN_LOGS`. */
const latest = Effect.gen(function*() {
  const runs = yield* Effect.orDie(runsIn(SPAN_LOGS))
  const head = Array.head(runs)
  if (Option.isNone(head)) {
    return yield* new Unanswered({
      message: `nothing to read under ${SPAN_LOGS}: run with ED_SPAN_LOG=1 or ED_BUNDLE=${SPAN_LOGS} to write a ` +
        "span log or a bundle, or name a source with `from`",
      reason: "source"
    })
  }
  return head.value.folder
})

/** The source a question names, or the latest run's when it names none. */
export const sourceOf = (
  source: string | undefined
): Effect.Effect<string, Unanswered, FileSystem.FileSystem | Path.Path> =>
  source === undefined ? latest : Effect.succeed(source)

/** The run a question names, the latest unless it names one, read by the reader in effect. */
export const load = Effect.fn("effect-diagram/dev/load")(function*(source: string | undefined) {
  const named = yield* sourceOf(source)
  const read = yield* Reader
  return yield* read(named)
})

/** The spans of the run a question names: a run of none is an answer that says so. */
export const spansOf = Effect.fn("effect-diagram/dev/spansOf")(function*(source: string | undefined) {
  const bundle = yield* load(source)
  if (bundle.spans.length === 0) {
    return yield* new Unanswered({ message: `no spans in ${source ?? "the latest run"}`, reason: "source" })
  }
  return bundle.spans
})
