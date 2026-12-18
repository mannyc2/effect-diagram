/**
 * Metrics that point back at traces, and labels that stay bounded.
 *
 * - `exemplarHistogram` wraps `Metric.histogram`: each record also keeps, a bucket and a label set, the largest value
 *   recorded inside a sampled span (the tail outlier), with that span's trace and span ids and when it was taken: the
 *   exemplar a dashboard's slow bucket links to, so "p99 draw is 40ms" opens the trace of a 40ms draw.
 * - `cardinalityGuard` admits at most so many label sets a metric (256 unless told): the rest are folded into one
 *   whose every value is `__other__`, so a label fed from data (a diagram's name, a node's id) cannot grow a metric's
 *   series without bound.
 * - `openMetrics` and `otlpJson` print metric snapshots as the OpenMetrics text format (exemplars after `#`) and as
 *   OTLP/JSON `resourceMetrics` (exemplars on histogram points). The host serves the one and exports the other; this
 *   module only formats, and imports nothing from `effect/unstable/observability`.
 */
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Metric from "effect/Metric"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { activeSpan } from "./current.ts"

/** The label sets a guarded metric keeps unless told otherwise. */
export const CARDINALITY = 256

/** The value every label of an overflowed label set takes. */
export const OTHER = "__other__"

/** A metric's labels. */
export type Labels = Metric.Metric.AttributeSet

/** A label set's key: its labels sorted by name, so the same labels in any order are one key. */
export const labelKey = (labels: Labels): string =>
  Array.join(Array.map(Array.sort(Record.toEntries(labels), byName), ([k, v]) => `${k}=${v}`), "\u0001")

const byName: Order.Order<readonly [string, unknown]> = /*#__PURE__*/ Order.mapInput(Order.String, ([k]) => k)

/** Admits a bounded number of label sets a metric, folding the rest into `__other__`. */
export interface CardinalityGuard {
  /** The label sets a metric keeps. */
  readonly limit: number
  /** The labels to record under: these, if admitted (or seen before), else the same names all valued `__other__`. */
  readonly admit: (metric: string, labels: Labels) => Labels
  /** The label sets a metric has admitted. */
  readonly admitted: (metric: string) => number
  /** The records a metric folded into `__other__`. */
  readonly overflowed: (metric: string) => number
}

/** A guard admitting `limit` label sets a metric (256 unless given). */
export const cardinalityGuard = (limit: number = CARDINALITY): CardinalityGuard => {
  const seen = new Map<string, Set<string>>()
  const over = new Map<string, number>()
  return {
    limit,
    admit: (metric, labels) => {
      const key = labelKey(labels)
      const keys = seen.get(metric) ?? new Set<string>()
      if (keys.has(key)) return labels
      if (keys.size < limit) {
        keys.add(key)
        seen.set(metric, keys)
        return labels
      }
      over.set(metric, (over.get(metric) ?? 0) + 1)
      return Record.map(labels, () => OTHER)
    },
    admitted: (metric) => seen.get(metric)?.size ?? 0,
    overflowed: (metric) => over.get(metric) ?? 0
  }
}

/** A value recorded inside a span: what a bucket's exemplar is. */
export interface Exemplar {
  readonly value: number
  /** When it was recorded, nanoseconds since the epoch, as a decimal string (it outgrows a JSON number). */
  readonly timeUnixNano: string
  readonly traceId: string
  readonly spanId: string
  /** What else was known: labels not part of the metric's label set. */
  readonly attributes: Labels
}

/** One bucket's exemplar under one label set. */
export interface ExemplarRow {
  readonly labels: Labels
  /** The bucket's upper bound (`Infinity` for the last). */
  readonly le: number
  readonly exemplar: Exemplar
}

/** How a value is recorded. */
export interface RecordOptions {
  /** The label set the value is recorded under, past the guard. */
  readonly labels?: Labels | undefined
  /** What the exemplar alone carries (a diagram's name, a node count): no series grows from these. */
  readonly exemplar?: Labels | undefined
}

/** A histogram whose buckets keep exemplars. */
export interface ExemplarHistogram {
  readonly name: string
  readonly description: string | undefined
  /** The finite bucket bounds, ascending; the last bucket, past them, is `+Inf`. */
  readonly boundaries: ReadonlyArray<number>
  /** The histogram itself, unlabelled. */
  readonly metric: Metric.Histogram<number>
  /** Records a value: into the histogram, and as its bucket's exemplar when the fiber is inside a sampled span. */
  readonly record: (value: number, options?: RecordOptions) => Effect.Effect<void>
  /** Records a value against a fiber's context, outside an effect. */
  readonly recordUnsafe: (value: number, context: Context.Context<never>, options?: RecordOptions) => void
  /** Every bucket's exemplar, label set by label set. */
  readonly exemplars: () => ReadonlyArray<ExemplarRow>
  /** The exemplar of a label set's bucket. */
  readonly exemplarOf: (labels: Labels, le: number) => Exemplar | undefined
}

/** The bucket a value falls in: the first whose bound holds it, or the last (`+Inf`). */
export const bucketOf = (boundaries: ReadonlyArray<number>, value: number): number => {
  let from = 0
  let to = boundaries.length
  while (from < to) {
    const mid = (from + to) >>> 1
    if (value <= (boundaries[mid] ?? Infinity)) to = mid
    else from = mid + 1
  }
  return from
}

/**
 * The label set a value is recorded under: the metric attributes in effect (`Metric.CurrentMetricAttributes`, as a
 * metric's series has them) with `labels` over them. What the guard admits and exemplars are kept by, so both see the
 * series the histogram records into.
 */
const labelsIn = (context: Context.Context<never>, labels: Labels | undefined): Labels => {
  const ambient = Context.get(context, Metric.CurrentMetricAttributes)
  if (Record.isEmptyRecord(ambient)) return labels ?? {}
  return labels === undefined ? ambient : { ...ambient, ...labels }
}

/**
 * A histogram keeping exemplars, its label sets admitted by `guard` (a guard of its own unless given). A value is
 * recorded under the metric attributes in effect and its own labels; a bucket's exemplar is the largest value
 * recorded in it inside a sampled span (the tail outlier, the latest of equals), with that span's ids.
 */
export const exemplarHistogram = (name: string, options: {
  readonly boundaries: ReadonlyArray<number>
  readonly description?: string | undefined
  readonly guard?: CardinalityGuard | undefined
}): ExemplarHistogram => {
  const boundaries = Array.dedupe(Array.sort(Array.filter(options.boundaries, Number.isFinite), Order.Number))
  const metric = Metric.histogram(name, { boundaries, description: options.description })
  const guard = options.guard ?? cardinalityGuard()
  const labelled = new Map<string, Metric.Histogram<number>>()
  const kept = new Map<string, { readonly labels: Labels; readonly buckets: Array<Exemplar | undefined> }>()
  const metricOf = (labels: Labels, key: string): Metric.Histogram<number> => {
    if (key === "") return metric
    const known = labelled.get(key)
    if (known !== undefined) return known
    const made = Metric.withAttributes(metric, labels)
    labelled.set(key, made)
    return made
  }
  const recordUnsafe = (value: number, context: Context.Context<never>, recordOptions?: RecordOptions): void => {
    const labels = guard.admit(name, labelsIn(context, recordOptions?.labels))
    const key = labelKey(labels)
    metricOf(labels, key).updateUnsafe(value, context)
    const span = activeSpan(context)
    if (span === undefined || !span.sampled) return
    const row = kept.get(key) ?? { labels, buckets: Array.makeBy(boundaries.length + 1, () => undefined) }
    kept.set(key, row)
    const bucket = bucketOf(boundaries, value)
    const held = row.buckets[bucket]
    if (held !== undefined && value < held.value) return
    row.buckets[bucket] = {
      value,
      timeUnixNano: `${Context.get(context, Clock.Clock).currentTimeNanosUnsafe()}`,
      traceId: span.traceId,
      spanId: span.spanId,
      attributes: recordOptions?.exemplar ?? {}
    }
  }
  const exemplars = (): ReadonlyArray<ExemplarRow> =>
    Array.flatMap(
      Array.fromIterable(kept.values()),
      (row) =>
        Array.filterMap(row.buckets, (exemplar, i) =>
          exemplar === undefined
            ? Result.failVoid
            : Result.succeed({ labels: row.labels, le: boundaries[i] ?? Infinity, exemplar }))
    )
  return {
    name,
    description: options.description,
    boundaries,
    metric,
    recordUnsafe,
    record: (value, recordOptions) =>
      Effect.withFiber((fiber) => {
        recordUnsafe(value, fiber.context, recordOptions)
        return Effect.void
      }),
    exemplars,
    exemplarOf: (labels, le) => kept.get(labelKey(labels))?.buckets[bucketOf(boundaries, le)]
  }
}

// ── OpenMetrics ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A metric or label name as OpenMetrics spells it: letters, digits, `_` and `:`, not starting with a digit. */
export const metricName = (name: string): string => {
  const clean = String.replaceAll(name, /[^a-zA-Z0-9_:]/g, "_")
  return /^[0-9]/.test(clean) ? `_${clean}` : clean
}

const labelName = (name: string): string => String.replaceAll(metricName(name), ":", "_")

/** A label value, escaped. */
const escape = (value: string): string =>
  String.replaceAll(String.replaceAll(String.replaceAll(value, "\\", "\\\\"), "\"", "\\\""), "\n", "\\n")

/** A number as OpenMetrics prints it. */
const num = (n: number | bigint): string =>
  typeof n === "bigint" ? `${n}` : Number.isNaN(n) ? "NaN" : n === Infinity ? "+Inf" : n === -Infinity ? "-Inf" : `${n}`

/**
 * Labels in braces (empty when there are none), each name as OpenMetrics spells it and printed once (the first of
 * those that spell alike), then `own`, the sample's own label (`le`, `quantile`, `key`): a label of the metric's that
 * spells its name is printed as `exported_<name>`, as Prometheus renames a scraped label that clashes with its own.
 */
const braces = (labels: ReadonlyArray<readonly [string, string]>, own?: readonly [string, string]): string => {
  const seen = new Set<string>()
  if (own !== undefined) seen.add(own[0])
  const parts: Array<string> = []
  for (const [k, v] of labels) {
    const spelled = labelName(k)
    const name = spelled === own?.[0] ? `exported_${spelled}` : spelled
    if (seen.has(name)) continue
    seen.add(name)
    parts.push(`${name}="${escape(v)}"`)
  }
  if (own !== undefined) parts.push(`${own[0]}="${escape(own[1])}"`)
  return parts.length === 0 ? "" : `{${Array.join(parts, ",")}}`
}

/** The longest an exemplar's label set may print (OpenMetrics: 128 UTF-8 characters, names and values). */
const EXEMPLAR_LABELS = 128

/** A text's length as OpenMetrics counts it: in characters (code points), not UTF-16 units. */
const characters = (text: string): number => Array.fromIterable(text).length

/**
 * An exemplar after a bucket's sample: its trace and span, and the attributes that fit in 128 characters as printed
 * (each name as OpenMetrics spells it, its value's characters), in name order: one that spells `trace_id`, `span_id`
 * or a name already printed is left out.
 */
const exemplarText = (e: Exemplar): string => {
  const labels: Array<readonly [string, string]> = [["trace_id", e.traceId], ["span_id", e.spanId]]
  const seen = new Set(["trace_id", "span_id"])
  let size = 8 + characters(e.traceId) + 7 + characters(e.spanId)
  for (const [k, v] of Array.sort(Record.toEntries(e.attributes), byName)) {
    const name = labelName(k)
    const cost = name.length + characters(v)
    if (seen.has(name) || size + cost > EXEMPLAR_LABELS) continue
    seen.add(name)
    size += cost
    labels.push([name, v])
  }
  const seconds = Number(BigInt(e.timeUnixNano) / 1000n) / 1_000_000
  return ` # ${braces(labels)} ${num(e.value)} ${seconds}`
}

const labelsOf = (snapshot: Metric.Metric.Snapshot): ReadonlyArray<readonly [string, string]> =>
  Array.sort(Record.toEntries(snapshot.attributes ?? {}), byName)

/** One snapshot's samples, under its family's name. */
const samplesOf = (
  snapshot: Metric.Metric.Snapshot,
  family: string,
  exemplars: ExemplarHistogram | undefined
): ReadonlyArray<string> => {
  const labels = labelsOf(snapshot)
  switch (snapshot.type) {
    case "Counter":
      return [`${family}${snapshot.state.incremental ? "_total" : ""}${braces(labels)} ${num(snapshot.state.count)}`]
    case "Gauge":
      return [`${family}${braces(labels)} ${num(snapshot.state.value)}`]
    case "Frequency":
      return Array.map(
        Array.sort(Array.fromIterable(snapshot.state.occurrences), byName),
        ([key, n]) => `${family}_total${braces(labels, ["key", key])} ${n}`
      )
    case "Summary":
      return [
        ...Array.filterMap(
          snapshot.state.quantiles,
          ([q, v]) =>
            v === undefined
              ? Result.failVoid
              : Result.succeed(`${family}${braces(labels, ["quantile", `${q}`])} ${num(v)}`)
        ),
        `${family}_count${braces(labels)} ${snapshot.state.count}`,
        `${family}_sum${braces(labels)} ${num(snapshot.state.sum)}`
      ]
    case "Histogram": {
      const set = Record.fromEntries(labels)
      const bucket = (le: number, count: number): string => {
        const exemplar = exemplars?.exemplarOf(set, le)
        const line = `${family}_bucket${braces(labels, ["le", num(le)])} ${count}`
        return exemplar === undefined ? line : line + exemplarText(exemplar)
      }
      const finite = Array.filter(snapshot.state.buckets, ([le]) => Number.isFinite(le))
      return [
        ...Array.map(finite, ([le, count]) => bucket(le, count)),
        bucket(Infinity, snapshot.state.count),
        `${family}_count${braces(labels)} ${snapshot.state.count}`,
        `${family}_sum${braces(labels)} ${num(snapshot.state.sum)}`
      ]
    }
  }
}

/**
 * A snapshot's OpenMetrics type: a counter only when it never goes down (a frequency's counts, an incremental
 * counter); a counter that is not incremental (an up-down counter) is a gauge.
 */
const typeOf = (snapshot: Metric.Metric.Snapshot): string => {
  switch (snapshot.type) {
    case "Counter":
      return snapshot.state.incremental ? "counter" : "gauge"
    case "Frequency":
      return "counter"
    case "Gauge":
      return "gauge"
    case "Summary":
      return "summary"
    case "Histogram":
      return "histogram"
  }
}

/**
 * A snapshot's family name: its metric's name as OpenMetrics spells it, a counter's without the `_total` its samples
 * add (unless that leaves no name: a counter named `_total` is the family `_total`).
 */
const familyOf = (snapshot: Metric.Metric.Snapshot): string => {
  const name = metricName(snapshot.id)
  if (typeOf(snapshot) !== "counter") return name
  const bare = String.replace(name, /_total$/, "")
  return bare === "" ? name : bare
}

/**
 * Metric snapshots as the OpenMetrics text format: a family a metric name (counters' `_total` suffix their samples',
 * not their family's), its series one a label set, histogram buckets followed by their exemplars, `# EOF` last.
 */
export const openMetrics = (
  snapshots: ReadonlyArray<Metric.Metric.Snapshot>,
  histograms: ReadonlyArray<ExemplarHistogram> = []
): string => {
  const byFamily = Array.groupBy(snapshots, familyOf)
  const lines: Array<string> = []
  for (const [family, series] of Array.sort(Record.toEntries(byFamily), byName)) {
    const first = series[0]
    lines.push(`# TYPE ${family} ${typeOf(first)}`)
    if (first.description !== undefined) lines.push(`# HELP ${family} ${escape(first.description)}`)
    const exemplars = Array.findFirst(histograms, (h) => h.name === first.id)
    for (const snapshot of series) {
      lines.push(...samplesOf(snapshot, family, exemplars._tag === "Some" ? exemplars.value : undefined))
    }
  }
  lines.push("# EOF")
  return Array.join(lines, "\n") + "\n"
}

// ── OTLP/JSON ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** An OTLP attribute: a key and its string value. */
export interface OtlpAttribute {
  readonly key: string
  readonly value: { readonly stringValue: string }
}

const otlpAttributes = (labels: Labels | undefined): ReadonlyArray<OtlpAttribute> =>
  Array.map(Array.sort(Record.toEntries(labels ?? {}), byName), ([key, v]) => ({ key, value: { stringValue: v } }))

/** OTLP's cumulative temporality. */
const CUMULATIVE = 2

/** The time fields every point carries. */
interface Times {
  readonly startTimeUnixNano: string
  readonly timeUnixNano: string
}

/**
 * A double as OTLP/JSON holds it (protobuf's JSON mapping): a finite number as itself, `NaN` and the infinities as the
 * strings `"NaN"`, `"Infinity"` and `"-Infinity"`, which JSON has no number for (`JSON.stringify` would print `null`).
 */
const double = (n: number): number | string =>
  Number.isFinite(n) ? n : Number.isNaN(n) ? "NaN" : n > 0 ? "Infinity" : "-Infinity"

const valueOf = (n: number | bigint): { readonly asInt: string } | { readonly asDouble: number | string } =>
  typeof n === "bigint" ? { asInt: `${n}` } : { asDouble: double(n) }

/** A histogram point: per-bucket (not cumulative) counts, the finite bounds, and the exemplars its buckets keep. */
const histogramPoint = (
  snapshot: Extract<Metric.Metric.Snapshot, { readonly type: "Histogram" }>,
  times: Times,
  exemplars: ExemplarHistogram | undefined
) => {
  const finite = Array.filter(snapshot.state.buckets, ([le]) => Number.isFinite(le))
  const cumulative = [...Array.map(finite, ([, count]) => count), snapshot.state.count]
  const counts = Array.map(cumulative, (count, i) => `${count - (i === 0 ? 0 : cumulative[i - 1] ?? 0)}`)
  const set = snapshot.attributes ?? {}
  const kept = exemplars === undefined
    ? []
    : Array.filter(exemplars.exemplars(), (row) => labelKey(row.labels) === labelKey(set))
  return {
    attributes: otlpAttributes(snapshot.attributes),
    ...times,
    count: `${snapshot.state.count}`,
    sum: double(snapshot.state.sum),
    ...(snapshot.state.count > 0 ? { min: double(snapshot.state.min), max: double(snapshot.state.max) } : {}),
    bucketCounts: counts,
    explicitBounds: Array.map(finite, ([le]) => le),
    exemplars: Array.map(kept, ({ exemplar }) => ({
      timeUnixNano: exemplar.timeUnixNano,
      asDouble: double(exemplar.value),
      traceId: exemplar.traceId,
      spanId: exemplar.spanId,
      filteredAttributes: otlpAttributes(exemplar.attributes)
    }))
  }
}

/** One metric's OTLP/JSON form, its points one a label set. */
const otlpMetric = (
  series: ReadonlyArray<Metric.Metric.Snapshot>,
  times: Times,
  histograms: ReadonlyArray<ExemplarHistogram>
): Record<string, unknown> => {
  const first = series[0]
  const head = {
    name: first?.id ?? "",
    ...(first?.description === undefined ? {} : { description: first.description })
  }
  const points = Array.flatMap(series, (s): ReadonlyArray<Record<string, unknown>> => {
    const attributes = otlpAttributes(s.attributes)
    switch (s.type) {
      case "Counter":
      case "Gauge":
        return [{ attributes, ...times, ...valueOf(s.type === "Counter" ? s.state.count : s.state.value) }]
      case "Frequency":
        return Array.map(Array.fromIterable(s.state.occurrences), ([key, n]) => ({
          attributes: [...attributes, { key: "key", value: { stringValue: key } }],
          ...times,
          asInt: `${n}`
        }))
      case "Summary":
        return [{
          attributes,
          ...times,
          count: `${s.state.count}`,
          sum: double(s.state.sum),
          quantileValues: Array.filterMap(
            s.state.quantiles,
            ([quantile, value]) =>
              value === undefined ? Result.failVoid : Result.succeed({ quantile, value: double(value) })
          )
        }]
      case "Histogram": {
        const exemplars = Array.findFirst(histograms, (h) => h.name === s.id)
        return [histogramPoint(s, times, exemplars._tag === "Some" ? exemplars.value : undefined)]
      }
    }
  })
  switch (first?.type) {
    case "Counter":
      return {
        ...head,
        sum: { aggregationTemporality: CUMULATIVE, isMonotonic: first.state.incremental, dataPoints: points }
      }
    case "Frequency":
      return { ...head, sum: { aggregationTemporality: CUMULATIVE, isMonotonic: true, dataPoints: points } }
    case "Histogram":
      return { ...head, histogram: { aggregationTemporality: CUMULATIVE, dataPoints: points } }
    case "Summary":
      return { ...head, summary: { dataPoints: points } }
    default:
      return { ...head, gauge: { dataPoints: points } }
  }
}

/**
 * Metric snapshots as an OTLP/JSON export request (`resourceMetrics`): cumulative sums, gauges, summaries, and
 * histograms whose points carry their buckets' exemplars. Times are nanoseconds since the epoch, as decimal strings; a
 * double that is no finite number is a string (`"NaN"`, `"Infinity"`, `"-Infinity"`), as protobuf's JSON mapping has it.
 */
export const otlpJson = (
  snapshots: ReadonlyArray<Metric.Metric.Snapshot>,
  options: {
    readonly service: string
    readonly timeUnixNano: string
    readonly startTimeUnixNano?: string | undefined
    readonly histograms?: ReadonlyArray<ExemplarHistogram> | undefined
  }
): Record<string, unknown> => {
  const times: Times = {
    startTimeUnixNano: options.startTimeUnixNano ?? options.timeUnixNano,
    timeUnixNano: options.timeUnixNano
  }
  const byId = Array.groupBy(snapshots, (s) => s.id)
  return {
    resourceMetrics: [{
      resource: { attributes: [{ key: "service.name", value: { stringValue: options.service } }] },
      scopeMetrics: [{
        scope: { name: "effect-diagram" },
        metrics: Array.map(
          Array.sort(Record.toEntries(byId), byName),
          ([, series]) => otlpMetric(series, times, options.histograms ?? [])
        )
      }]
    }]
  }
}
