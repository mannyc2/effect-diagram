/**
 * The span log's records and the questions asked of them. A record is one span that ended (`./telemetry.ts` writes
 * them, one JSON line each, under `ED_SPAN_LOG`), with the events it was given: a log line made inside a span is one.
 * A log is the records of one run, or of several files read together, or the traces a Jaeger holds for a service
 * (`jaeger:<service>`) or one of them (`trace:<id>`), which is how the bin's own traces (`effect-diagram --otlp`) are
 * asked about. The questions are plain functions over a log, so the command and its MCP server (`./questions.ts`)
 * answer with the same ones: `list` and `get` to read spans, `count` to total them by any attributes, `laws` for what
 * a law's checks cost in draws, and `diff` to set one run's totals beside another's.
 *
 * Each answer is bounded: a list by its `limit`, a total by its `limit` rows, a tree by its `depth` and by `WIDE`
 * children a span, so an agent can ask of a log of a million spans and read the answer.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as UrlParams from "effect/http/UrlParams"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

const Attrs = Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite, Schema.Boolean]))

/** A span that ended. */
export const SpanRecord = Schema.Struct({
  /** The span's name: `effect-diagram/draw`. */
  name: Schema.String,
  /** The trace it is part of. */
  trace: Schema.String,
  /** Its own id, and its parent's when it has one. */
  id: Schema.String,
  parent: Schema.optionalKey(Schema.String),
  /** When it began, in milliseconds since the epoch, and how many it took. */
  start: Schema.Finite,
  ms: Schema.Finite,
  /** Whether it ended without a failure. */
  ok: Schema.Boolean,
  /** Its attributes: a draw's `type`, `width` and `marks`; under a law, the `law`, its `seed` and the `run`. */
  attrs: Attrs,
  /** The events it was given, each so many milliseconds in: a log line made inside it, with its level. */
  events: Schema.optionalKey(Schema.Array(Schema.Struct({ name: Schema.String, ms: Schema.Finite, attrs: Attrs })))
})
export type SpanRecord = typeof SpanRecord.Type

/** A log: its spans in the order they ended, each one's place in it its index. */
export type Log = ReadonlyArray<SpanRecord>

const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(SpanRecord))

/** The `.jsonl` files `source` names: itself, or every one under it when it is a folder, by name. */
const filesOf = Effect.fn("effect-diagram/dev/spans/filesOf")(function*(source: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const info = yield* fs.stat(source)
  if (info.type !== "Directory") return [source]
  const names = Array.filter(yield* fs.readDirectory(source, { recursive: true }), String.endsWith(".jsonl"))
  return Array.map(Array.sort(names, Order.String), (name) => path.join(source, name))
})

const byEnd = Order.mapInput(Order.Number, (s: SpanRecord) => s.start + s.ms)

/** The log in `source`, a span log or a folder of them: each line that reads as a span, by when it ended. */
const readFiles = Effect.fn("effect-diagram/dev/spans/readFiles")(function*(source: string) {
  const fs = yield* FileSystem.FileSystem
  const files = yield* filesOf(source)
  const texts = yield* Effect.forEach(files, (file) => fs.readFileString(file), { concurrency: 4 })
  const spans = Array.flatMap(
    texts,
    (text) => Array.flatMap(String.split(text, "\n"), (line) => Option.toArray(decodeLine(line)))
  )
  return files.length === 1 ? spans : Array.sort(spans, byEnd)
})

/** Where gpu's Jaeger answers queries, unless `ED_JAEGER_URL` says elsewhere. */
export const JAEGER_URL = "http://127.0.0.1:16686"

const JaegerTag = Schema.Struct({ key: Schema.String, value: Schema.Unknown })

/** Jaeger's tags as a record's attributes: each a string, a number or a boolean. */
const attrsOf = (tags: ReadonlyArray<typeof JaegerTag.Type>): typeof Attrs.Type =>
  Record.fromEntries(Array.map(tags, (t) =>
    [
      t.key,
      typeof t.value === "number" || typeof t.value === "boolean" ? t.value : globalThis.String(t.value)
    ] as const))

/** A trace as Jaeger's query API gives it: what of it a span record holds. */
const JaegerTraces = Schema.Struct({
  data: Schema.Array(Schema.Struct({
    spans: Schema.Array(Schema.Struct({
      traceID: Schema.String,
      spanID: Schema.String,
      operationName: Schema.String,
      references: Schema.Array(Schema.Struct({ refType: Schema.String, spanID: Schema.String })),
      /** Microseconds since the epoch, and microseconds long. */
      startTime: Schema.Finite,
      duration: Schema.Finite,
      tags: Schema.Array(JaegerTag),
      /** The span's events: when, in microseconds since the epoch, and their fields, the name under `event`. */
      logs: Schema.optionalKey(
        Schema.Array(Schema.Struct({ timestamp: Schema.Finite, fields: Schema.Array(JaegerTag) }))
      )
    }))
  }))
})

/** Jaeger's own tags, which no span was given by the program. */
const isJaegers = (key: string): boolean =>
  key === "span.kind" || key === "error" || String.startsWith("otel.")(key) || String.startsWith("internal.")(key)

const recordsOf = (traces: typeof JaegerTraces.Type): Log =>
  Array.sort(
    Array.flatMap(traces.data, (trace) =>
      Array.map(trace.spans, (span): SpanRecord => {
        const parent = Array.findFirst(span.references, (r) => r.refType === "CHILD_OF")
        const tag = (key: string) => Array.findFirst(span.tags, (t) => t.key === key)
        const failed = Option.exists(tag("error"), (t) => t.value === true) ||
          Option.exists(tag("otel.status_code"), (t) => t.value === "ERROR")
        return {
          name: span.operationName,
          trace: span.traceID,
          id: span.spanID,
          ...Option.match(parent, { onNone: () => ({}), onSome: (r) => ({ parent: r.spanID }) }),
          start: span.startTime / 1000,
          ms: span.duration / 1000,
          ok: !failed,
          attrs: attrsOf(Array.filter(span.tags, (t) => !isJaegers(t.key))),
          ...(span.logs === undefined || span.logs.length === 0 ? {} : {
            events: Array.map(span.logs, (log) => ({
              name: globalThis.String(
                Option.getOrElse(
                  Option.map(Array.findFirst(log.fields, (f) => f.key === "event"), (f) => f.value),
                  () => ""
                )
              ),
              ms: (log.timestamp - span.startTime) / 1000,
              attrs: attrsOf(Array.filter(log.fields, (f) => f.key !== "event"))
            }))
          })
        }
      })),
    byEnd
  )

/**
 * The traces Jaeger holds, as a log: `path` is its query API's (`/api/traces?service=...`, `/api/traces/<id>`), asked
 * of `base`.
 */
const readJaeger = Effect.fn("effect-diagram/dev/spans/readJaeger")(function*(base: string, path: string) {
  const client = yield* HttpClient.HttpClient
  const response = yield* client.get(`${String.replace(base, /\/+$/, "")}${path}`)
  return recordsOf(yield* HttpClientResponse.schemaBodyJson(JaegerTraces)(response))
})

/** The most traces a `jaeger:<service>` log reads, the latest first, unless it says (`jaeger:<service>?limit=50`). */
const TRACES = 20

/**
 * The log `source` names: a span log's file or a folder of them, `jaeger:<service>[?limit=<n>&lookback=<1h>]` for a
 * service's latest traces in Jaeger, or `trace:<id>` for one of its traces. Jaeger is asked at `jaeger`
 * (`JAEGER_URL` unless given).
 */
export const read = Effect.fn("effect-diagram/dev/spans/read")(function*(source: string, jaeger: string = JAEGER_URL) {
  if (String.startsWith("trace:")(source)) return yield* readJaeger(jaeger, `/api/traces/${String.slice(6)(source)}`)
  if (String.startsWith("jaeger:")(source)) {
    const [service, query = ""] = String.split(String.slice(7)(source), "?")
    const asked = (key: string): Option.Option<string> =>
      Array.findFirst(String.split(query, "&"), String.startsWith(`${key}=`)).pipe(
        Option.map(String.slice(key.length + 1))
      )
    const params = UrlParams.toString({
      service,
      limit: Option.getOrElse(asked("limit"), () => globalThis.String(TRACES)),
      lookback: Option.getOrElse(asked("lookback"), () => "1h")
    })
    return yield* readJaeger(jaeger, `/api/traces?${params}`)
  }
  return yield* readFiles(source)
})

/** Which spans a question is about: each field given must hold. */
export const Filter = Schema.Struct({
  name: Schema.optionalKey(Schema.String.annotate({
    description: "Only spans of this name, or whose name ends with it: `effect-diagram/draw`, or `draw`."
  })),
  where: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.String).annotate({
      description: "Only spans whose attributes equal these, as text: `type=packet` and `law=fitSound`."
    })
  ),
  minMs: Schema.optionalKey(Schema.Finite.annotate({ description: "Only spans that took at least this many ms." })),
  failed: Schema.optionalKey(Schema.Boolean.annotate({ description: "Only spans that ended in a failure." })),
  trace: Schema.optionalKey(Schema.String.annotate({ description: "Only spans of this trace." })),
  logged: Schema.optionalKey(
    Schema.Boolean.annotate({ description: "Only spans with events: a log line made inside a span is one." })
  )
})
export type Filter = typeof Filter.Type

const named = (name: string, wanted: string): boolean => name === wanted || String.endsWith(`/${wanted}`)(name)

/** Whether `span` is one `filter` asks about. */
export const matches = (filter: Filter) => (span: SpanRecord): boolean =>
  (filter.name === undefined || named(span.name, filter.name)) &&
  (filter.minMs === undefined || span.ms >= filter.minMs) &&
  (filter.failed === undefined || span.ok !== filter.failed) &&
  (filter.trace === undefined || span.trace === filter.trace) &&
  (filter.logged === undefined || (span.events !== undefined && span.events.length > 0) === filter.logged) &&
  (filter.where === undefined ||
    Array.every(Record.toEntries(filter.where), ([key, value]) => globalThis.String(span.attrs[key] ?? "") === value))

/** A span as a list shows it: its index in the log, and its own fields, the time rounded to a microsecond. */
export const Listed = Schema.Struct({ index: Schema.Int, ...SpanRecord.fields })
export type Listed = typeof Listed.Type

const round = (ms: number): number => Number.round(ms, 3)

/** `a` over `b`, 0 where `b` is. */
const over = (a: number, b: number): number => Option.getOrElse(Number.divide(a, b), () => 0)

const listed = (span: SpanRecord, index: number): Listed => ({ index, ...span, ms: round(span.ms) })

/** A page of spans, and where it sits among those that matched. */
export const Page = Schema.Struct({
  spans: Schema.Array(Listed),
  matched: Schema.Int,
  total: Schema.Int
})

/** How a list is ordered: as the spans ended, or the slowest first. */
export const Sort = Schema.Literals(["ended", "slowest"])

/**
 * The spans `filter` asks about, `limit` of them (50): the first to end, the last (`fromEnd`), or the slowest
 * (`sort: "slowest"`).
 */
export const list = (
  log: Log,
  options: Filter & {
    readonly limit?: number | undefined
    readonly fromEnd?: boolean | undefined
    readonly sort?: typeof Sort.Type | undefined
  }
): typeof Page.Type => {
  const limit = options.limit ?? 50
  const matching = Array.filter(Array.map(log, listed), matches(options))
  const ordered = options.sort === "slowest"
    ? Array.sort(matching, Order.flip(Order.mapInput(Order.Number, (s: Listed) => s.ms)))
    : matching
  return {
    spans: options.fromEnd === true ? Array.takeRight(ordered, limit) : Array.take(ordered, limit),
    matched: matching.length,
    total: log.length
  }
}

/** A span with the spans under it, as `get` shows it: its children by when they began, at most `WIDE` of them. */
export interface Tree extends Listed {
  readonly children: ReadonlyArray<Tree>
  /** How many spans are under it in all, and how many of its children are not shown. */
  readonly under: number
  readonly more: number
}
export const Tree: Schema.Codec<Tree> = Schema.Struct({
  ...Listed.fields,
  children: Schema.Array(Schema.suspend((): Schema.Codec<Tree> => Tree)),
  under: Schema.Int,
  more: Schema.Int
})

/** The most children of one span a tree shows. */
export const WIDE = 20

/**
 * The span at `index` with those under it, `depth` levels deep (2): the slowest `WIDE` children of each, in the order
 * they began. None when the log has no such span.
 */
export const get = (log: Log, index: number, depth = 2): Option.Option<Tree> => {
  const children = Array.groupBy(
    Array.filter(Array.map(log, listed), (s) => s.parent !== undefined),
    (s) => s.parent ?? ""
  )
  const under = (id: string): number => Array.reduce(children[id] ?? [], 0, (n, child) => n + 1 + under(child.id))
  const tree = (span: Listed, left: number): Tree => {
    const own = children[span.id] ?? []
    const slowest = Array.take(Array.sort(own, Order.flip(Order.mapInput(Order.Number, (s: Listed) => s.ms))), WIDE)
    const shown = left <= 0 ? [] : Array.sort(slowest, Order.mapInput(Order.Number, (s: Listed) => s.start))
    return {
      ...span,
      children: Array.map(shown, (child) => tree(child, left - 1)),
      under: under(span.id),
      more: own.length - shown.length
    }
  }
  return Option.map(Array.get(log, index), (span) => tree(listed(span, index), depth))
}

/** One group's total: how many spans, and their time in milliseconds: in all, the mean, the median, p95, the most. */
export const Total = Schema.Struct({
  key: Schema.Record(Schema.String, Schema.String),
  count: Schema.Int,
  ms: Schema.Finite,
  mean: Schema.Finite,
  p50: Schema.Finite,
  p95: Schema.Finite,
  max: Schema.Finite
})
export type Total = typeof Total.Type

/** The value at `q` of the way through `sorted`. */
const quantile = (sorted: ReadonlyArray<number>, q: number): number =>
  sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0

const totalOf = (key: Record<string, string>, times: ReadonlyArray<number>): Total => {
  const sorted = Array.sort(times, Order.Number)
  const ms = Number.sumAll(sorted)
  return {
    key,
    count: sorted.length,
    ms: round(ms),
    mean: round(over(ms, sorted.length)),
    p50: round(quantile(sorted, 0.5)),
    p95: round(quantile(sorted, 0.95)),
    max: round(Array.last(sorted).pipe(Option.getOrElse(() => 0)))
  }
}

/** What a span is grouped by: its `name`, or an attribute's value as text (none: the empty string). */
const fieldOf = (span: SpanRecord, field: string): string =>
  field === "name" ? span.name : globalThis.String(span.attrs[field] ?? "")

/** The groups' totals, and how many groups are not shown. */
export const Totals = Schema.Struct({
  groups: Schema.Array(Total),
  more: Schema.Int,
  matched: Schema.Int,
  total: Schema.Int
})

/**
 * The spans `filter` asks about, totalled by the fields `by` names (`name`, or any attribute: `type`, `law`,
 * `width`): the `limit` groups (40) that took the most time in all.
 */
export const count = (
  log: Log,
  options: Filter & { readonly by?: ReadonlyArray<string> | undefined; readonly limit?: number | undefined }
): typeof Totals.Type => {
  const by = options.by ?? ["name"]
  const matching = Array.filter(log, matches(options))
  const groups = Array.groupBy(matching, (s) => Array.join(Array.map(by, (field) => fieldOf(s, field)), "\u0000"))
  const totals = Array.map(Record.values(groups), (spans) =>
    totalOf(
      Record.fromEntries(Array.map(by, (field) => [field, fieldOf(spans[0], field)] as const)),
      Array.map(spans, (s) => s.ms)
    ))
  const ordered = Array.sort(totals, Order.flip(Order.mapInput(Order.Number, (t: Total) => t.ms)))
  const limit = options.limit ?? 40
  return {
    groups: Array.take(ordered, limit),
    more: Math.max(0, ordered.length - limit),
    matched: matching.length,
    total: log.length
  }
}

/**
 * `log` with each span that names no type given the type of a span under it: a law called on its own (not through
 * `Testing.laws`) knows its law but not always its type, which the draws it makes do.
 */
const typed = (log: Log): Log => {
  const byId = new Map(Array.map(log, (s) => [s.id, s] as const))
  const found = new Map<string, string>()
  for (const span of log) {
    const type = fieldOf(span, "type")
    if (type === "") continue
    let up = span.parent === undefined ? undefined : byId.get(span.parent)
    while (up !== undefined && fieldOf(up, "type") === "" && !found.has(up.id)) {
      found.set(up.id, type)
      up = up.parent === undefined ? undefined : byId.get(up.parent)
    }
  }
  return Array.map(log, (s) => {
    const type = found.get(s.id)
    return type === undefined ? s : { ...s, attrs: { ...s.attrs, type } }
  })
}

/** The library's spans a law's cost is read from. */
const LAW = "effect-diagram/law"
const MODEL = "effect-diagram/law/model"
const DRAW = "effect-diagram/draw"
const STAGES = ["check", "measure", "layout", "engine", "paint"] as const

/**
 * What one law cost on one type: the models it checked, the draws those made, and where a draw's time went. `ms` is
 * the law's whole span; `drawMs` the time inside draws, and the rest of `ms` is the law's own work (drawing models,
 * comparing scenes).
 */
export const LawCost = Schema.Struct({
  type: Schema.String,
  law: Schema.String,
  /** The law's whole time, the models it checked, and the mean of one check. */
  ms: Schema.Finite,
  models: Schema.Int,
  msPerModel: Schema.Finite,
  /** The draws it made: how many, for each model, their time in all, and one draw's mean, median, p95 and most. */
  draws: Schema.Int,
  drawsPerModel: Schema.Finite,
  drawMs: Schema.Finite,
  msPerDraw: Schema.Finite,
  p50: Schema.Finite,
  p95: Schema.Finite,
  max: Schema.Finite,
  /** The mean marks of a scene drawn. */
  marks: Schema.Finite,
  /** A draw's time by stage, in all: the spans under the draws. */
  stages: Schema.Record(Schema.String, Schema.Finite)
})
export type LawCost = typeof LawCost.Type

/**
 * Each law's cost on each type, the costliest first: the question "is a slow law many draws, or slow draws" answered
 * from the log. A law with no draws under it (`roundTrip`, `patchInverse`) has zeros there.
 */
export const laws = (log: Log, filter: Filter = {}): ReadonlyArray<LawCost> => {
  const matching = Array.filter(typed(log), matches(filter))
  const keyOf = (s: SpanRecord): string => `${fieldOf(s, "type")}\u0000${fieldOf(s, "law")}`
  const groups = Array.groupBy(Array.filter(matching, (s) => fieldOf(s, "law") !== ""), keyOf)
  const costs = Array.map(Record.values(groups), (spans): LawCost => {
    const of = (name: string) => Array.filter(spans, (s) => s.name === name)
    const whole = Number.sumAll(Array.map(of(LAW), (s) => s.ms))
    const models = of(MODEL).length
    const drawn = of(DRAW)
    const draw = totalOf({}, Array.map(drawn, (s) => s.ms))
    const marks = Array.flatMap(drawn, (s) => (typeof s.attrs["marks"] === "number" ? [s.attrs["marks"]] : []))
    return {
      type: fieldOf(spans[0], "type"),
      law: fieldOf(spans[0], "law"),
      ms: round(whole),
      models,
      msPerModel: round(over(whole, models)),
      draws: draw.count,
      drawsPerModel: round(over(draw.count, models)),
      drawMs: draw.ms,
      msPerDraw: draw.mean,
      p50: draw.p50,
      p95: draw.p95,
      max: draw.max,
      marks: round(over(Number.sumAll(marks), marks.length)),
      stages: Record.fromEntries(
        Array.map(STAGES, (stage) =>
          [
            stage,
            round(Number.sumAll(Array.map(of(`effect-diagram/${stage}`), (s) => s.ms)))
          ] as const)
      )
    }
  })
  return Array.sort(costs, Order.flip(Order.mapInput(Order.Number, (c: LawCost) => c.ms)))
}

/** One group's totals in two logs, and how the second differs: a negative `ms` change is time saved. */
export const Change = Schema.Struct({
  key: Schema.Record(Schema.String, Schema.String),
  before: Schema.Struct({ count: Schema.Int, ms: Schema.Finite, mean: Schema.Finite }),
  after: Schema.Struct({ count: Schema.Int, ms: Schema.Finite, mean: Schema.Finite }),
  count: Schema.Int,
  ms: Schema.Finite,
  /** The second log's time over the first's; 0 where the first has none. */
  ratio: Schema.Finite
})
export type Change = typeof Change.Type

/** The groups' changes, and how many groups are not shown. */
export const Changes = Schema.Struct({ changes: Schema.Array(Change), more: Schema.Int })

/**
 * Two logs' totals side by side, by the fields `by` names: the `limit` groups (40) whose time changed the most. A
 * group one log lacks counts as none there.
 */
export const diff = (
  before: Log,
  after: Log,
  options: Filter & { readonly by?: ReadonlyArray<string> | undefined; readonly limit?: number | undefined }
): typeof Changes.Type => {
  const whole = { ...options, limit: globalThis.Number.MAX_SAFE_INTEGER }
  const keyed = (log: Log) =>
    new Map(Array.map(count(log, whole).groups, (t) => [Array.join(Record.values(t.key), "\u0000"), t] as const))
  const from = keyed(before)
  const to = keyed(after)
  const side = (t: Total | undefined) => ({ count: t?.count ?? 0, ms: t?.ms ?? 0, mean: t?.mean ?? 0 })
  const changes = Array.flatMap(Array.dedupe([...from.keys(), ...to.keys()]), (key): ReadonlyArray<Change> => {
    const a = from.get(key)
    const b = to.get(key)
    const group = a ?? b
    if (group === undefined) return []
    const x = side(a)
    const y = side(b)
    return [{
      key: group.key,
      before: x,
      after: y,
      count: y.count - x.count,
      ms: round(y.ms - x.ms),
      ratio: round(over(y.ms, x.ms))
    }]
  })
  const ordered = Array.sort(changes, Order.flip(Order.mapInput(Order.Number, (c: Change) => Math.abs(c.ms))))
  const limit = options.limit ?? 40
  return { changes: Array.take(ordered, limit), more: Math.max(0, ordered.length - limit) }
}
