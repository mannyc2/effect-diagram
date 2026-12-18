/**
 * A trace bundle in the open formats the trace viewers read, as plain values a host writes as JSON:
 *
 * - `toPerfetto`: the Chrome trace event format (Perfetto, chrome://tracing). Each span is a complete event (`X`) on a
 *   lane where spans nest, its own events (a log line in it) instants on its lane; a span's links are flow arrows (`s`
 *   inside the linked span, at its last moment before this one starts; `f` at this span's start), so a drag's render
 *   points back at the pointer batch that asked for it; kernel slices, pool counts, motion frames, drag cost and cache
 *   hit rates are counter tracks (`C`); fitting rungs, detours, commits, syncs, failures, scopes, passes and wide
 *   events are instants (`i`) on the lane of the span they were made in.
 * - `toSpeedscope`: speedscope's evented profiles, one a lane, its frames the span names: a flamegraph of where a
 *   run's time went, span by span.
 *
 * A lane holds spans that nest: each span goes on the first lane whose open span holds it, so concurrent spans of one
 * trace get lanes of their own and every lane is a proper stack. A span is known by its trace and its id together (an
 * id is unique only in its trace), and a negative length is read as none.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import type { Entry, Event, SpanData, TraceBundle } from "./types.ts"

/** One Chrome trace event: microseconds from the trace's start. */
export const PerfettoEvent = /*#__PURE__*/ Schema.Struct({
  name: Schema.String,
  cat: Schema.String,
  ph: /*#__PURE__*/ Schema.Literals(["X", "i", "C", "s", "f", "M"]),
  ts: Schema.Finite,
  dur: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
  pid: Schema.Int,
  tid: Schema.Int,
  id: /*#__PURE__*/ Schema.optionalKey(Schema.Int),
  bp: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Literal("e")),
  s: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Literals(["g", "p", "t"])),
  args: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Record(Schema.String, Schema.Json))
})
export type PerfettoEvent = typeof PerfettoEvent.Type

/** A Chrome trace file: its events, and what the run was. */
export const PerfettoTrace = /*#__PURE__*/ Schema.Struct({
  traceEvents: /*#__PURE__*/ Schema.Array(PerfettoEvent),
  displayTimeUnit: /*#__PURE__*/ Schema.Literal("ms"),
  otherData: /*#__PURE__*/ Schema.Record(Schema.String, Schema.Json)
})
export type PerfettoTrace = typeof PerfettoTrace.Type

/** The one process a bundle's lanes are threads of. */
const PID = 1

/** How a bundle is exported. */
export interface ExportOptions {
  /** The cases left out: per-mark rule decisions are many and say little on a timeline (`RuleEval`, unless given). */
  readonly skip?: ReadonlyArray<Event["_tag"]> | undefined
}

/** A span's end, in ms since the epoch: its start, for a span whose length is negative (a clock that stepped back). */
const endOf = (span: SpanData): number => span.start + Math.max(0, span.ms)

/**
 * How far past its parent's end a child's may read and still nest: two microseconds. A span's start is kept to the
 * microsecond (cut, not rounded) and its length to the nanosecond, and at the epoch's scale a double holds a time in ms
 * to a quarter of a microsecond, so a child that ends with its parent can read up to about 1.5 µs past it.
 */
const NESTED = 0.002

/** A span's key: its trace and its id, as an id is unique only in its trace. */
const spanKey = (trace: string, id: string): string => `${trace}\u0000${id}`

/** Spans by start, the longer first where two start together, so a parent comes before its children. */
const byStart = /*#__PURE__*/ Order.combine(
  /*#__PURE__*/ Order.mapInput(Order.Number, (s: SpanData) => s.start),
  /*#__PURE__*/ Order.flip(/*#__PURE__*/ Order.mapInput(Order.Number, (s: SpanData) => s.ms))
)

/** Each span's lane, and how many lanes. */
export interface Lanes {
  /** Each span's lane by its id alone: where two traces hold a span of one id, the later's. */
  readonly lane: Map<string, number>
  readonly lanes: number
  /** A span's lane by its trace and its id. */
  readonly laneOf: (trace: string, id: string) => number | undefined
}

/**
 * The lane of each span and how many lanes: a span goes on the first lane whose innermost open span holds it (after
 * the spans that ended before it are closed; held to within `NESTED`), else on a new lane.
 */
export const lanesOf = (spans: ReadonlyArray<SpanData>): Lanes => {
  const stacks: Array<Array<SpanData>> = []
  const lane = new Map<string, number>()
  const traced = new Map<string, number>()
  for (const span of Array.sort(spans, byStart)) {
    let placed = -1
    for (let i = 0; i < stacks.length && placed < 0; i++) {
      const stack = stacks[i] ?? []
      while (stack.length > 0 && endOf(stack[stack.length - 1] ?? span) <= span.start) stack.pop()
      const top = stack[stack.length - 1]
      if (top === undefined || endOf(span) <= endOf(top) + NESTED) placed = i
    }
    if (placed < 0) {
      placed = stacks.length
      stacks.push([])
    }
    stacks[placed]?.push(span)
    lane.set(span.id, placed)
    traced.set(spanKey(span.trace, span.id), placed)
  }
  return { lane, lanes: stacks.length, laneOf: (trace, id) => traced.get(spanKey(trace, id)) }
}

/** Microseconds from `origin` (ms), to the nanosecond. */
const micros = (ms: number, origin: number): number => Number.round((ms - origin) * 1000, 3)

/** A counter track's values for an event, or none: the cases a timeline shows as a level that changes. */
const counterOf = (e: Event): { readonly name: string; readonly args: Record<string, number> } | undefined => {
  switch (e._tag) {
    case "KernelSlice":
      return { name: `kernel ${e.run}`, args: { units: e.units, ms: e.ms, per: e.per } }
    case "PoolSample":
      return {
        name: `pool ${e.pool}`,
        args: { idle: e.idle, used: e.used, pending: e.pending, acquiring: e.acquiring }
      }
    case "MotionFrame":
      return { name: `motion ${e.source}`, args: { dtMs: e.dtMs, dropped: e.dropped, driftMs: e.driftMs } }
    case "DragFrame":
      return e.ewmaMs === undefined ? undefined : { name: `drag ${e.session}`, args: { ewmaMs: e.ewmaMs } }
    case "EngineRound":
      return { name: `${e.engine} ${e.phase}`, args: { value: e.value } }
    default:
      return undefined
  }
}

/** Whether a value is JSON: an event's fields all are, but a case's fields are read as unknowns. */
const isJson = /*#__PURE__*/ Schema.is(Schema.Json)

/** An event's fields as an instant's arguments: every field but the tag, a pass's boxes counted, not listed. */
const argsOf = (e: Event): Record<string, Schema.Json> => {
  const fields: { readonly [key: string]: unknown } = e
  const out: Record<string, Schema.Json> = {}
  for (const [key, value] of Record.toEntries(fields)) {
    if (key === "_tag") continue
    if (key === "boxes" || key === "routes" || key === "rays") {
      out[key] = Array.isArray(value) ? value.length : 0
      continue
    }
    if (isJson(value)) out[key] = value
  }
  return out
}

/** An instant's name: the case and what it is about. */
const nameOf = (e: Event): string => {
  switch (e._tag) {
    case "FitRung":
      return `fit ${e.form} ${e.outcome}`
    case "DetourStep":
      return `detour ${e.edge}${e.exhausted ? " exhausted" : ""}`
    case "PassSnapshot":
      return `pass ${e.stage} #${e.pass}`
    case "WideEvent":
      return `${e.unit}${e.ok ? "" : " FAILED"}`
    case "BoardCommit":
      return `commit ${e.outcome}`
    case "EventLogSync":
      return `eventlog ${e.op}`
    case "CacheOp":
      return `${e.cache} ${e.op}`
    case "Failure":
      return `${e.defect ? "defect" : "failure"} ${e.tag}`
    case "ScopeEvent":
      return `scope ${e.scope} ${e.op}`
    case "FiberEvent":
      return `fiber ${e.fiber} ${e.op}`
    case "LogLine":
      return `${e.level} ${e.message}`
    case "MatchStat":
      return `${e.subsystem} ${e.rule}`
    case "RuleEval":
      return `${e.rule} ${e.outcome}`
    default:
      return e._tag
  }
}

/** Each span as a complete event on its lane, and each of its own events as an instant there, so many ms in. */
const spanEvents = (spans: ReadonlyArray<SpanData>, lanes: Lanes, origin: number): ReadonlyArray<PerfettoEvent> => {
  const out: Array<PerfettoEvent> = []
  for (const span of spans) {
    const tid = lanes.laneOf(span.trace, span.id) ?? 0
    out.push({
      name: span.name,
      cat: span.ok ? "span" : "span,failed",
      ph: "X",
      ts: micros(span.start, origin),
      dur: Math.max(0, Number.round(span.ms * 1000, 3)),
      pid: PID,
      tid,
      args: {
        trace: span.trace,
        id: span.id,
        ...(span.parent === undefined ? {} : { parent: span.parent }),
        ...span.attrs
      }
    })
    for (const told of span.events ?? []) {
      const ts = micros(span.start + told.ms, origin)
      out.push({ name: told.name, cat: "span.event", ph: "i", s: "t", ts, pid: PID, tid, args: { ...told.attrs } })
    }
  }
  return out
}

/** A nanosecond in microseconds, the finest a trace event's time is written to. */
const NANO = 0.001

/**
 * Each link as a flow arrow: from inside the linked span, at its last moment before the linking span starts (and never
 * before its own start: Perfetto binds an `s` to the slice open at its time, and a slice's end is past it), to the
 * linking span's start.
 */
const flowEvents = (spans: ReadonlyArray<SpanData>, lanes: Lanes, origin: number): ReadonlyArray<PerfettoEvent> => {
  const byKey = new Map(Array.map(spans, (s) => [spanKey(s.trace, s.id), s] as const))
  const out: Array<PerfettoEvent> = []
  let id = 0
  for (const span of spans) {
    for (const link of span.links ?? []) {
      const from = byKey.get(spanKey(link.trace, link.span))
      if (from === undefined) continue
      id++
      const first = micros(from.start, origin)
      const last = Math.max(first, Number.round(micros(endOf(from), origin) - NANO, 3))
      const ts = Number.clamp(micros(span.start, origin), { minimum: first, maximum: last })
      const tid = lanes.laneOf(from.trace, from.id) ?? 0
      out.push(
        { name: "link", cat: "flow", ph: "s", ts, pid: PID, tid, id },
        {
          name: "link",
          cat: "flow",
          ph: "f",
          bp: "e",
          ts: micros(span.start, origin),
          pid: PID,
          tid: lanes.laneOf(span.trace, span.id) ?? 0,
          id
        }
      )
    }
  }
  return out
}

/** The lane of the span an entry was made in: by its trace and span, or its span alone when it names no trace. */
const laneOfEntry = (lanes: Lanes, entry: Entry): number =>
  entry.span === undefined
    ? 0
    : (entry.trace === undefined ? lanes.lane.get(entry.span) : lanes.laneOf(entry.trace, entry.span)) ?? 0

/** Each entry as a counter's value or an instant, on the lane of the span it was made in. */
const entryEvents = (
  entries: ReadonlyArray<Entry>,
  lanes: Lanes,
  origin: number,
  skip: ReadonlySet<string>
): ReadonlyArray<PerfettoEvent> => {
  const out: Array<PerfettoEvent> = []
  const hits = new Map<string, { hit: number; miss: number }>()
  for (const entry of entries) {
    const e = entry.event
    if (skip.has(e._tag)) continue
    const ts = micros(entry.at, origin)
    const tid = laneOfEntry(lanes, entry)
    const counter = counterOf(e)
    if (counter !== undefined) {
      out.push({ name: counter.name, cat: "counter", ph: "C", ts, pid: PID, tid: 0, args: counter.args })
      continue
    }
    if (e._tag === "CacheOp" && (e.op === "hit" || e.op === "miss")) {
      const tally = hits.get(e.cache) ?? { hit: 0, miss: 0 }
      tally[e.op]++
      hits.set(e.cache, tally)
      const rate = tally.hit / (tally.hit + tally.miss)
      out.push({ name: `cache ${e.cache} hit rate`, cat: "counter", ph: "C", ts, pid: PID, tid: 0, args: { rate } })
      continue
    }
    out.push({ name: nameOf(e), cat: e._tag, ph: "i", s: "t", ts, pid: PID, tid, args: argsOf(e) })
  }
  return out
}

/** The bundle's earliest time: its start, its spans' and its entries'. */
const originOf = (bundle: TraceBundle): number => {
  let origin = bundle.started
  for (const span of bundle.spans) origin = Math.min(origin, span.start)
  for (const entry of bundle.entries) origin = Math.min(origin, entry.at)
  return origin
}

/**
 * A bundle as a Chrome trace (`traceEvents`, microseconds from the bundle's earliest time): spans on nesting lanes
 * with their own events, links as flow arrows, entries as counters and instants, and a name for the process and each
 * lane. `otherData` is what the run was (`meta`), then what the bundle holds, which `meta` cannot hide.
 */
export const toPerfetto = (bundle: TraceBundle, options?: ExportOptions): PerfettoTrace => {
  const placed = lanesOf(bundle.spans)
  const lanes = placed.lanes
  const origin = originOf(bundle)
  const skip = new Set<string>(options?.skip ?? ["RuleEval"])
  const meta: Array<PerfettoEvent> = [
    { name: "process_name", cat: "__metadata", ph: "M", ts: 0, pid: PID, tid: 0, args: { name: bundle.service } },
    ...Array.makeBy(Math.max(1, lanes), (i): PerfettoEvent => ({
      name: "thread_name",
      cat: "__metadata",
      ph: "M",
      ts: 0,
      pid: PID,
      tid: i,
      args: { name: i === 0 ? "lane 0 (events)" : `lane ${i}` }
    }))
  ]
  const events = [
    ...spanEvents(bundle.spans, placed, origin),
    ...flowEvents(bundle.spans, placed, origin),
    ...entryEvents(bundle.entries, placed, origin, skip)
  ]
  return {
    traceEvents: [...meta, ...Array.sort(events, Order.mapInput(Order.Number, (e: PerfettoEvent) => e.ts))],
    displayTimeUnit: "ms",
    otherData: {
      ...bundle.meta,
      service: bundle.service,
      run: bundle.run,
      started: bundle.started,
      spans: bundle.spans.length,
      entries: bundle.entries.length,
      dropped: bundle.dropped
    }
  }
}

// ── Speedscope ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Speedscope's file: its frames, shared by its evented profiles. */
export const SpeedscopeFile = /*#__PURE__*/ Schema.Struct({
  $schema: /*#__PURE__*/ Schema.Literal("https://www.speedscope.app/file-format-schema.json"),
  name: Schema.String,
  exporter: Schema.String,
  activeProfileIndex: Schema.Int,
  shared: /*#__PURE__*/ Schema.Struct({
    frames: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({ name: Schema.String }))
  }),
  profiles: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({
    type: /*#__PURE__*/ Schema.Literal("evented"),
    name: Schema.String,
    unit: /*#__PURE__*/ Schema.Literal("milliseconds"),
    startValue: Schema.Finite,
    endValue: Schema.Finite,
    events: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({
      type: /*#__PURE__*/ Schema.Literals(["O", "C"]),
      frame: Schema.Int,
      at: Schema.Finite
    }))
  }))
})
export type SpeedscopeFile = typeof SpeedscopeFile.Type
type Profile = SpeedscopeFile["profiles"][number]
type Opening = Profile["events"][number]

/**
 * One lane's spans (by start) as an evented profile: each opens at its start and closes at its end, children inside
 * parents, never before the last event (a child that reads a little past its parent's end closes it there too).
 */
const profileOf = (
  name: string,
  spans: ReadonlyArray<SpanData>,
  frameOf: (name: string) => number,
  origin: number
): Profile => {
  const events: Array<Opening> = []
  const open: Array<SpanData> = []
  let last = 0
  const close = (until: number) => {
    while (open.length > 0) {
      const top = open[open.length - 1]
      if (top === undefined || endOf(top) > until) break
      open.pop()
      last = Math.max(last, endOf(top) - origin)
      events.push({ type: "C", frame: frameOf(top.name), at: last })
    }
  }
  for (const span of spans) {
    close(span.start)
    open.push(span)
    last = Math.max(last, span.start - origin)
    events.push({ type: "O", frame: frameOf(span.name), at: last })
  }
  close(Infinity)
  return { type: "evented", name, unit: "milliseconds", startValue: 0, endValue: last, events }
}

/**
 * A bundle as speedscope's evented profiles, one a lane, each named for its first root span. A bundle of no spans is
 * one empty profile, so the profile it says is active is there.
 */
export const toSpeedscope = (bundle: TraceBundle): SpeedscopeFile => {
  const placed = lanesOf(bundle.spans)
  const frames: Array<{ readonly name: string }> = []
  const index = new Map<string, number>()
  const frameOf = (name: string): number => {
    const known = index.get(name)
    if (known !== undefined) return known
    index.set(name, frames.length)
    frames.push({ name })
    return frames.length - 1
  }
  let origin = bundle.started
  for (const span of bundle.spans) origin = Math.min(origin, span.start)
  // `Array.makeBy` makes at least one: a bundle of no spans is one lane, empty.
  const byLane = Array.makeBy(Math.max(1, placed.lanes), (): Array<SpanData> => [])
  for (const span of Array.sort(bundle.spans, byStart)) byLane[placed.laneOf(span.trace, span.id) ?? 0]?.push(span)
  const profiles = Array.map(
    byLane,
    (spans, i) => profileOf(`lane ${i}: ${spans[0]?.name ?? ""}`, spans, frameOf, origin)
  )
  return {
    $schema: "https://www.speedscope.app/file-format-schema.json",
    name: `${bundle.service} ${bundle.run}`,
    exporter: "effect-diagram/Observe",
    activeProfileIndex: 0,
    shared: { frames },
    profiles
  }
}
