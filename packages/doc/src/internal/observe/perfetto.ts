/**
 * A trace bundle in the open formats the trace viewers read, as plain values a host writes as JSON:
 *
 * - `toPerfetto`: the Chrome trace event format (Perfetto, chrome://tracing). Each part of the library (`subsystemOf`)
 *   is a process, and each fiber that ran its spans a thread of it. Each span is a complete event (`X`) on its fiber's
 *   track, its own events (a log line in it) instants there; a span's links are flow arrows (`s` inside the linked
 *   span, at its last moment before this one starts; `f` at this span's start), so a drag's render points back at the
 *   pointer batch that asked for it; kernel slices, pool counts, motion frames, drag cost, cache hit rates and metric
 *   readings are counter tracks (`C`); fitting rungs, detours, commits, syncs, failures, scopes, passes and wide
 *   events are instants (`i`) on the track of the span they were made in, and so is each span still open, where it
 *   began.
 * - `toSpeedscope`: speedscope's evented profiles, one a lane, its frames the span names: a flamegraph of where a
 *   run's time went, span by span.
 *
 * A lane holds spans that nest: each span goes on the first lane whose open span holds it, so concurrent spans of one
 * trace get lanes of their own and every lane is a proper stack. A span is known by its trace and its id together (an
 * id is unique only in its trace), and a negative length is read as none.
 */
import * as Array from "effect/Array"
import * as Match from "effect/Match"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { isCacheOp } from "./cases.ts"
import { partOf } from "./subsystem.ts"
import { type Entry, type Event, type MetricRecord, type SpanData, type TraceBundle } from "./types.ts"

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
interface Lanes {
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

// ── Processes and threads ─────────────────────────────────────────────────────────────────────────────────────────────

/** A process and a thread of it: where a trace viewer draws an event. */
interface Track {
  readonly pid: number
  readonly tid: number
}

/** The host's own process: spans no part of the library made, and the first thread of it, the counters'. */
const HOST: Track = { pid: 1, tid: 0 }

/** The parts of the library, each with a process id of its own from 2 up, the same in every trace; others follow. */
const PARTS = [
  "draw",
  "scene",
  "text",
  "layout",
  "render",
  "drag",
  "board",
  "motion",
  "morph",
  "cli",
  "agent",
  "testing",
  "dev"
]

/** Fibers in the order they were made: `#9` before `#12`, and what ran on none said first. */
const byFiber = /*#__PURE__*/ Order.combine(
  /*#__PURE__*/ Order.mapInput(Order.Number, (fiber: string) => fiber.length),
  Order.String
)

/** Where everything in a bundle goes, and the events that name each process and thread. */
interface Tracks {
  readonly names: ReadonlyArray<PerfettoEvent>
  /** A span's track, ended or open: by its trace and id, or its id alone when no trace is told; the host's for none. */
  readonly of: (trace: string | undefined, id: string | undefined) => Track
}

/** A name or a sort index of a process or a thread. */
const named = (name: string, track: Track, args: Record<string, string | number>): PerfettoEvent => ({
  name,
  cat: "__metadata",
  ph: "M",
  ts: 0,
  ...track,
  args
})

/** A thread's name: its fiber's, and which of its lanes this is when its spans did not all nest. */
const threadName = (part: string, fiber: string, lane: number): string => {
  if (fiber !== "") return lane === 0 ? `fiber ${fiber}` : `fiber ${fiber} (${lane + 1})`
  return part === "" && lane === 0 ? "lane 0 (events)" : `lane ${lane}`
}

/** What one thread group holds: the spans a fiber ran in a part, and those it still has open. */
interface Group {
  readonly spans: Array<SpanData>
  readonly open: Array<SpanData>
}

/** A bundle's spans, ended and open, by the part of the library they are of (`""`, the host's) and then by fiber. */
const grouped = (bundle: TraceBundle): Map<string, Map<string, Group>> => {
  const parts = new Map<string, Map<string, Group>>([["", new Map([["", { spans: [], open: [] }]])]])
  const groupOf = ({ attrs, fiber = "", name }: SpanData): Group => {
    const part = partOf(name, attrs) ?? ""
    const fibers = parts.get(part) ?? new Map<string, Group>()
    parts.set(part, fibers)
    const group = fibers.get(fiber) ?? { spans: [], open: [] }
    fibers.set(fiber, group)
    return group
  }
  for (const span of bundle.spans) groupOf(span).spans.push(span)
  for (const span of bundle.breadcrumbs ?? []) groupOf(span).open.push(span)
  return parts
}

/**
 * The tracks of a bundle: a process for each part of the library its spans are of, and the host's; in each, a thread
 * for each fiber, and more for a fiber whose spans there do not nest (`lanesOf`), so a track is always a proper stack.
 * A thread's id is its own in the whole trace, as some viewers know a thread by its id alone.
 */
const tracksOf = (bundle: TraceBundle): Tracks => {
  const parts = grouped(bundle)
  const others = Array.sort(Array.filter(parts.keys(), (p) => p !== "" && !Array.contains(PARTS, p)), Order.String)
  const ordered = Array.filter(["", ...PARTS, ...others], (part) => parts.has(part))
  const said = bundle.meta?.["process"]
  const host = Predicate.isString(said) && String.isNonEmpty(said) ? said : bundle.service
  const names: Array<PerfettoEvent> = []
  const byKey = new Map<string, Track>()
  const byId = new Map<string, Track>()
  const put = (trace: string, id: string, track: Track) => {
    byKey.set(spanKey(trace, id), track)
    byId.set(id, track)
  }
  let next = HOST.tid
  for (const part of ordered) {
    const known = PARTS.indexOf(part)
    const pid = part === "" ? HOST.pid : HOST.pid + 1 + (known >= 0 ? known : PARTS.length + others.indexOf(part))
    names.push(
      named("process_name", { pid, tid: next }, { name: part === "" ? host : part }),
      named("process_sort_index", { pid, tid: next }, { sort_index: pid })
    )
    for (
      const [fiber, group] of Array.sort(
        parts.get(part) ?? [],
        Order.mapInput(byFiber, ([f]: [string, Group]) => f)
      )
    ) {
      const { laneOf, lanes } = lanesOf(group.spans)
      const first = next
      next += Math.max(1, lanes)
      for (let tid = first; tid < next; tid++) {
        names.push(
          named("thread_name", { pid, tid }, { name: threadName(part, fiber, tid - first) }),
          named("thread_sort_index", { pid, tid }, { sort_index: tid })
        )
      }
      for (const span of group.spans) {
        put(span.trace, span.id, { pid, tid: first + (laneOf(span.trace, span.id) ?? 0) })
      }
      for (const span of group.open) put(span.trace, span.id, { pid, tid: first })
    }
  }
  return {
    names,
    of: (trace, id) =>
      (id === undefined ? undefined : trace === undefined ? byId.get(id) : byKey.get(spanKey(trace, id))) ?? HOST
  }
}

// ── Events ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Microseconds from `origin` (ms), to the nanosecond. */
const micros = (ms: number, origin: number): number => Number.round((ms - origin) * 1000, 3)

/** A counter track's name and values at an event. */
type Counter = { readonly name: string; readonly args: Record<string, number> }

/** A counter track's values for an event, or none: the cases a timeline shows as a level that changes. */
const counterOf: (e: Event) => Counter | undefined = /*#__PURE__*/ Match.type<Event>().pipe(
  /*#__PURE__*/ Match.tag(
    "KernelSlice",
    (e): Counter => ({ name: `kernel ${e.run}`, args: { units: e.units, ms: e.ms, per: e.per } })
  ),
  /*#__PURE__*/ Match.tag("MotionFrame", (e): Counter => ({
    name: `motion ${e.source}`,
    args: { dtMs: e.dtMs, dropped: e.dropped, driftMs: e.driftMs }
  })),
  /*#__PURE__*/ Match.tag(
    "DragFrame",
    (e): Counter | undefined =>
      e.ewmaMs === undefined ? undefined : { name: `drag ${e.session}`, args: { ewmaMs: e.ewmaMs } }
  ),
  /*#__PURE__*/ Match.tag(
    "EngineRound",
    (e): Counter => ({ name: `${e.engine} ${e.phase}`, args: { value: e.value } })
  ),
  /*#__PURE__*/ Match.orElse(() => undefined)
)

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
const nameOf: (e: Event) => string = /*#__PURE__*/ Match.type<Event>().pipe(
  /*#__PURE__*/ Match.tag("FitRung", (e) => `fit ${e.form} ${e.outcome}`),
  /*#__PURE__*/ Match.tag("DetourStep", (e) => `detour ${e.edge}${e.exhausted ? " exhausted" : ""}`),
  /*#__PURE__*/ Match.tag("PassSnapshot", (e) => `pass ${e.stage} #${e.pass}`),
  /*#__PURE__*/ Match.tag("WideEvent", (e) => `${e.unit}${e.ok ? "" : " FAILED"}`),
  /*#__PURE__*/ Match.tag("BoardCommit", (e) => `commit ${e.outcome}`),
  /*#__PURE__*/ Match.tag("EventLogSync", (e) => `eventlog ${e.op}`),
  /*#__PURE__*/ Match.tag("CacheOp", (e) => `${e.cache} ${e.op}`),
  /*#__PURE__*/ Match.tag("Failure", (e) => `${e.defect ? "defect" : "failure"} ${e.tag}`),
  /*#__PURE__*/ Match.tag("ScopeEvent", (e) => `scope ${e.scope} ${e.op}`),
  /*#__PURE__*/ Match.tag("FiberEvent", (e) => `fiber ${e.fiber} ${e.op}`),
  /*#__PURE__*/ Match.tag("LogLine", (e) => `${e.level} ${e.message}`),
  /*#__PURE__*/ Match.tag("MatchStat", (e) => `${e.subsystem} ${e.rule}`),
  /*#__PURE__*/ Match.tag("RuleEval", (e) => `${e.rule} ${e.outcome}`),
  /*#__PURE__*/ Match.orElse((e) => e._tag)
)

/** What a span's event is given: its ids and its attributes. */
const spanArgs = ({ attrs, id, parent, trace }: SpanData): Record<string, Schema.Json> => ({
  trace,
  id,
  ...(parent === undefined ? {} : { parent }),
  ...attrs
})

/** Each span as a complete event on its track, and each of its own events as an instant there, so many ms in. */
const spanEvents = (spans: ReadonlyArray<SpanData>, tracks: Tracks, origin: number): ReadonlyArray<PerfettoEvent> => {
  const out: Array<PerfettoEvent> = []
  for (const span of spans) {
    const track = tracks.of(span.trace, span.id)
    out.push({
      name: span.name,
      cat: span.ok ? "span" : "span,failed",
      ph: "X",
      ts: micros(span.start, origin),
      dur: Math.max(0, Number.round(span.ms * 1000, 3)),
      ...track,
      args: spanArgs(span)
    })
    // A span that waited for a pool's lease says what the pool held then: a sample of the pool's counters.
    const { idle, pending, pool, used } = span.attrs
    if (
      Predicate.isString(pool) && Predicate.isNumber(idle) && Predicate.isNumber(used) && Predicate.isNumber(pending)
    ) {
      const args = { idle, used, pending }
      out.push({ name: `pool ${pool}`, cat: "counter", ph: "C", ts: micros(span.start, origin), ...track, args })
    }
    for (const told of span.events ?? []) {
      const ts = micros(span.start + told.ms, origin)
      out.push({ name: told.name, cat: "span.event", ph: "i", s: "t", ts, ...track, args: { ...told.attrs } })
    }
  }
  return out
}

/** A nanosecond in microseconds, the finest a trace event's time is written to. */
const NANO = 0.001

/** A flow arrow's name and category: the kind its link was given (`ed.link`), else `flow`. */
const flowName = (attrs: SpanData["attrs"] | undefined): string => {
  const kind = attrs?.["ed.link"]
  return Predicate.isString(kind) && String.isNonEmpty(kind) ? kind : "flow"
}

/**
 * Each link to another span of the bundle as a flow arrow: from inside the linked span, at its last moment before the linking span starts (and never
 * before its own start: Perfetto binds an `s` to the slice open at its time, and a slice's end is past it), to the
 * linking span's start. A link to a span the bundle does not hold makes none.
 */
const flowEvents = (spans: ReadonlyArray<SpanData>, tracks: Tracks, origin: number): ReadonlyArray<PerfettoEvent> => {
  const byKey = new Map(Array.map(spans, (s) => [spanKey(s.trace, s.id), s] as const))
  const out: Array<PerfettoEvent> = []
  let id = 0
  for (const span of spans) {
    for (const link of span.links ?? []) {
      const from = byKey.get(spanKey(link.trace, link.span))
      if (from === undefined || from === span) continue
      id++
      const first = micros(from.start, origin)
      const last = Math.max(first, Number.round(micros(endOf(from), origin) - NANO, 3))
      const ts = Number.clamp(micros(span.start, origin), { minimum: first, maximum: last })
      const name = flowName(link.attrs)
      out.push(
        { name, cat: name, ph: "s", ts, ...tracks.of(from.trace, from.id), id },
        { name, cat: name, ph: "f", bp: "e", ts: micros(span.start, origin), ...tracks.of(span.trace, span.id), id }
      )
    }
  }
  return out
}

/** Each entry as a counter's value (the host's), or an instant on the track of the span it was made in. */
const entryEvents = (
  entries: ReadonlyArray<Entry>,
  tracks: Tracks,
  origin: number,
  skip: ReadonlySet<string>
): ReadonlyArray<PerfettoEvent> => {
  const out: Array<PerfettoEvent> = []
  const hits = new Map<string, { hit: number; miss: number }>()
  for (const entry of entries) {
    const e = entry.event
    if (skip.has(e._tag)) continue
    const ts = micros(entry.at, origin)
    const counter = counterOf(e)
    if (counter !== undefined) {
      out.push({ name: counter.name, cat: "counter", ph: "C", ts, ...HOST, args: counter.args })
      continue
    }
    if (isCacheOp(e) && (e.op === "hit" || e.op === "miss")) {
      const tally = hits.get(e.cache) ?? { hit: 0, miss: 0 }
      tally[e.op]++
      hits.set(e.cache, tally)
      const rate = tally.hit / (tally.hit + tally.miss)
      out.push({ name: `cache ${e.cache} hit rate`, cat: "counter", ph: "C", ts, ...HOST, args: { rate } })
      continue
    }
    const track = tracks.of(entry.trace, entry.span)
    out.push({ name: nameOf(e), cat: e._tag, ph: "i", s: "t", ts, ...track, args: argsOf(e) })
  }
  return out
}

/** A span still open as an instant where it began, on its fiber's track. */
const openEvent = (span: SpanData, tracks: Tracks, origin: number): PerfettoEvent => ({
  name: span.name,
  cat: "breadcrumb",
  ph: "i",
  s: "t",
  ts: micros(span.start, origin),
  ...tracks.of(span.trace, span.id),
  args: spanArgs(span)
})

/** A metric's reading as a counter's value: a track for each of its tag sets, its tags in order. */
const metricEvent = (metric: MetricRecord, origin: number): PerfettoEvent => {
  const tags = Array.map(
    Array.sort(Record.toEntries(metric.tags), Order.mapInput(Order.String, ([key]: [string, string]) => key)),
    ([key, value]) => `${key}=${value}`
  )
  return {
    name: `metric ${metric.name}${tags.length === 0 ? "" : `{${Array.join(tags, ",")}}`}`,
    cat: "counter",
    ph: "C",
    ts: micros(metric.timestampMs, origin),
    ...HOST,
    args: { value: metric.value }
  }
}

/** The bundle's earliest time: its start, or that of anything it holds. */
const originOf = (bundle: TraceBundle): number => {
  let origin = bundle.started
  for (const span of [...bundle.spans, ...bundle.breadcrumbs ?? []]) origin = Math.min(origin, span.start)
  for (const entry of bundle.entries) origin = Math.min(origin, entry.at)
  for (const metric of bundle.metrics ?? []) origin = Math.min(origin, metric.timestampMs)
  return origin
}

/**
 * A bundle as a Chrome trace (`traceEvents`, microseconds from the bundle's earliest time), its events in order of
 * time after the names of its processes and threads. A process is a part of the library (`subsystemOf`), or the host
 * (`meta.process`, else the service), which has the counters; a thread is a fiber. Spans are on their fiber's thread
 * with their own events, links are flow arrows named by their `ed.link`, entries and metric readings are counters and
 * instants, and a span still open is an instant where it began (`breadcrumb`). `otherData` is what the run was
 * (`meta`), then what the bundle holds, which `meta` cannot hide.
 */
export const toPerfetto = (bundle: TraceBundle, options?: ExportOptions): PerfettoTrace => {
  const tracks = tracksOf(bundle)
  const origin = originOf(bundle)
  const breadcrumbs = bundle.breadcrumbs ?? []
  const metrics = bundle.metrics ?? []
  const skip = new Set<string>(options?.skip ?? ["RuleEval"])
  const events = [
    ...spanEvents(bundle.spans, tracks, origin),
    ...flowEvents(bundle.spans, tracks, origin),
    ...entryEvents(bundle.entries, tracks, origin, skip),
    ...Array.map(breadcrumbs, (span) => openEvent(span, tracks, origin)),
    ...Array.map(metrics, (metric) => metricEvent(metric, origin))
  ]
  return {
    traceEvents: [...tracks.names, ...Array.sort(events, Order.mapInput(Order.Number, (e: PerfettoEvent) => e.ts))],
    displayTimeUnit: "ms",
    otherData: {
      ...bundle.meta,
      service: bundle.service,
      run: bundle.run,
      started: bundle.started,
      spans: bundle.spans.length,
      entries: bundle.entries.length,
      dropped: bundle.dropped,
      ...(breadcrumbs.length === 0 ? {} : { breadcrumbs: breadcrumbs.length }),
      ...(metrics.length === 0 ? {} : { metrics: metrics.length })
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
