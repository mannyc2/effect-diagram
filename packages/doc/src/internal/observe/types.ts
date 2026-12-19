/**
 * What the library says of its own work when asked, as data: the categories a sink takes (a bitmask, checked with one
 * `&` where the work is done), the sink itself, and every event's Schema, one tagged union. Plain code takes an
 * optional `sink` read once from `Observe.Current` at the Effect boundary it runs under, and makes an event only
 * behind `sink !== undefined && (sink.mask & CATEGORY) !== 0`: with no sink, the check is one comparison and nothing
 * is allocated.
 *
 * An event carries no time and no trace of its own: the sink stamps each as it takes it (`FlightRecorder`, by its
 * clock), and a sink bound to a span (`bind`) adds the span's trace and id, so plain code never reads a clock or a span.
 */
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/** Pass by pass geometry: each layout pass's and each fitting rung's boxes, for the scrubber and the slicer. */
export const PASS = 1
/** A look's rules matched, missed and overridden, by rule, and which rule gave a mark each property. */
export const MATCH = 2
/** Cache hits, misses, stores, evictions and clones: the visual's stage-1 cache, the solver's, the assets'. */
export const CACHE = 4
/** The kernel's time slices: units, wall time, the adaptive quantum, overruns. */
export const KERNEL = 8
/** Layout engines and solvers: rounds and their measure (crossings, stress, residual), detours and their tries. */
export const SOLVER = 16
/** Interactive work: drag frames, motion frames, board commits, event log syncs. */
export const INTERACTIVE = 32
/** Concurrency: fibers, pools and their waits, scopes and their finalizers. */
export const FIBER = 64
/** One wide event per unit of work: a draw, a commit, a session, a sync, a law's model. */
export const WIDE = 128
/** Log lines, each with the trace and span it was made in. */
export const LOG = 256
/** Nothing. */
export const NONE = 0
/** The always-on black box: cheap categories only, an event a slice, a frame or a unit of work at most. */
export const FLIGHT = KERNEL | INTERACTIVE | FIBER | WIDE | LOG
/** Every category. */
export const ALL = PASS | MATCH | CACHE | KERNEL | SOLVER | INTERACTIVE | FIBER | WIDE | LOG

/** The categories by name, as a host's flag names them (`--observe pass,match`). */
export const CATEGORIES = {
  pass: PASS,
  match: MATCH,
  cache: CACHE,
  kernel: KERNEL,
  solver: SOLVER,
  interactive: INTERACTIVE,
  fiber: FIBER,
  wide: WIDE,
  log: LOG,
  flight: FLIGHT,
  all: ALL,
  none: NONE
} as const

/** A category's name. */
export type CategoryName = keyof typeof CATEGORIES

/** The span an event was made in: its trace's id and its own. */
export interface Link {
  readonly trace: string
  readonly span: string
}

/**
 * Where events go: the categories it takes (`mask`) and the function that takes each. `emit` is called only for an
 * event of a category the mask holds, and never throws back into the work that made the event. A sink bound to a span
 * passes it as `link`. `now` is the sink's clock, in ms since the epoch: what it stamps what it keeps with (a
 * `TestClock`'s in tests). Plain code that times its own work reads `clockOf(sink)`, a duration clock: the sink's own
 * when it has one of its own, the live monotonic clock when it keeps the live clock or none.
 *
 * `freeze`, when it has one, stops it keeping what it is handed (a flight recorder's tail trigger), for `reason` when
 * told one: what `flightRecorderErrorReporter({ freeze: true })` calls on a failure. `emit` and `freeze` are called with no `this`; a
 * sink that wraps another (`bind`, `narrow`, `tee`) hands both on.
 */
export interface Sink {
  readonly mask: number
  readonly emit: (event: Event, link?: Link) => void
  readonly now?: (() => number) | undefined
  readonly freeze?: ((reason?: string) => void) | undefined
}

/**
 * The name of a span event that carries an `Event` (`ed.obs.DragFrame`): its attributes are the event's fields. A
 * host whose code has only a tracer says what it does so, on the span it runs in, and a tracer tap turns each back
 * into the event (`fromSpanEvent`). The library's own packages hand their events to the sink (`Current`) instead.
 */
export const SPAN_EVENT_PREFIX = "ed.obs."

/** Attributes as a log line, a wide event or a span holds them: each a string, a finite number or a boolean. */
export const Attrs = /*#__PURE__*/ Schema.Record(
  Schema.String,
  /*#__PURE__*/ Schema.Union([Schema.String, Schema.Finite, Schema.Boolean])
)
export type Attrs = typeof Attrs.Type

/**
 * A box a pass placed, in the drawing's pixels: a mark's, a part's or a group's id, and for a mark the part it draws
 * (its `part`, a JSON Pointer's tokens: `nodes/api`), which ties a mark back to the model.
 */
export const Box = /*#__PURE__*/ Schema.Struct({
  id: Schema.String,
  part: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  x: Schema.Finite,
  y: Schema.Finite,
  w: Schema.Finite,
  h: Schema.Finite
})
export type Box = typeof Box.Type

/** A line a pass routed: its id, and its points as `x, y` pairs in one list. */
export const Route = /*#__PURE__*/ Schema.Struct({
  id: Schema.String,
  points: /*#__PURE__*/ Schema.Array(Schema.Finite)
})
export type Route = typeof Route.Type

/** One JSON Patch operation, as a fitting rung's restatement holds it (RFC 6902). */
export const PatchOp = /*#__PURE__*/ Schema.Struct({
  op: /*#__PURE__*/ Schema.Literals(["add", "remove", "replace", "move", "copy", "test"]),
  path: Schema.String,
  from: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  value: /*#__PURE__*/ Schema.optionalKey(Schema.Json)
})
export type PatchOp = typeof PatchOp.Type

/**
 * Everything the library says of its work, one case a kind of thing it did. Each case is a category's
 * (`CATEGORY_OF`): a sink is handed a case only when its mask holds that category.
 */
export const Event = /*#__PURE__*/ Schema.TaggedUnion({
  /** A pass's boxes (and routes): a layout pass, a fitting rung's drawing, the visual's placement. */
  PassSnapshot: {
    stage: Schema.String,
    pass: Schema.Int,
    boxes: /*#__PURE__*/ Schema.Array(Box),
    routes: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(Route))
  },
  /** One rule's tally over a pass: the marks it matched, missed and lost to a later rule, and its cost. */
  MatchStat: {
    subsystem: Schema.String,
    rule: Schema.String,
    matched: Schema.Int,
    missed: Schema.Int,
    overridden: Schema.Int,
    ns: /*#__PURE__*/ Schema.optionalKey(Schema.Finite)
  },
  /** A rule's say over one property of one mark or part: applied, overridden by `by`, unhonored or missed. */
  RuleEval: {
    rule: Schema.String,
    target: Schema.String,
    property: Schema.String,
    outcome: /*#__PURE__*/ Schema.Literals(["applied", "overridden", "unhonored", "missed"]),
    by: /*#__PURE__*/ Schema.optionalKey(Schema.String)
  },
  /** A cache's answer: a hit, a miss, a store, an eviction, an invalidation or a clone of what it held. */
  CacheOp: {
    cache: Schema.String,
    op: /*#__PURE__*/ Schema.Literals(["hit", "miss", "store", "evict", "invalidate", "clone"]),
    key: /*#__PURE__*/ Schema.optionalKey(Schema.String),
    size: /*#__PURE__*/ Schema.optionalKey(Schema.Int)
  },
  /** One time slice of a run: the units it did, its wall time against the budget's, the quantum after it. */
  KernelSlice: {
    run: Schema.String,
    slice: Schema.Int,
    units: Schema.Int,
    ms: Schema.Finite,
    budgetMs: Schema.Finite,
    per: Schema.Int,
    overrun: Schema.Boolean,
    done: Schema.Boolean
  },
  /** A layout engine's round and its measure: crossings by sweep, stress by round, a solver's residual. */
  EngineRound: {
    engine: Schema.String,
    phase: Schema.String,
    round: Schema.Int,
    value: Schema.Finite,
    moved: /*#__PURE__*/ Schema.optionalKey(Schema.Int)
  },
  /** A line routed around obstacles: its tries, whether they ran out, and the rays it cast (`x1, y1, x2, y2` each). */
  DetourStep: {
    edge: Schema.String,
    tries: Schema.Int,
    exhausted: Schema.Boolean,
    obstacles: Schema.Int,
    rays: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(Schema.Finite))
  },
  /** A fitting rung: the form tried at a width, how it came out, its scale and the restatement it made. */
  FitRung: {
    rung: Schema.Int,
    form: Schema.String,
    width: Schema.Finite,
    outcome: /*#__PURE__*/ Schema.Literals(["tried", "fits", "over", "chosen", "reused", "failed"]),
    scale: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    patch: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(PatchOp))
  },
  /** A drag's frame: where the pointer is, the render cost's moving average against its budget, the feel's state. */
  DragFrame: {
    session: Schema.String,
    phase: Schema.String,
    x: Schema.Finite,
    y: Schema.Finite,
    ewmaMs: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    budgetMs: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    state: /*#__PURE__*/ Schema.optionalKey(Schema.String)
  },
  /** A motion frame: its time since the last against the budget, the frames dropped, the drift from the clock. */
  MotionFrame: {
    source: Schema.String,
    frame: Schema.Int,
    dtMs: Schema.Finite,
    budgetMs: Schema.Finite,
    dropped: Schema.Int,
    driftMs: Schema.Finite,
    interrupted: /*#__PURE__*/ Schema.optionalKey(Schema.Boolean)
  },
  /** A board's commit: its attempt and retries, how it came out, the conflicts and binding rounds it took. */
  BoardCommit: {
    attempt: Schema.Int,
    retries: Schema.Int,
    outcome: /*#__PURE__*/ Schema.Literals(["committed", "refused", "conflict", "rebased"]),
    conflicts: Schema.Int,
    rounds: Schema.Int,
    ms: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    reason: /*#__PURE__*/ Schema.optionalKey(Schema.String)
  },
  /** An event log's write, push, pull, replay, compaction or rejection: its entries, clock skew and lag. */
  EventLogSync: {
    op: /*#__PURE__*/ Schema.Literals(["write", "push", "pull", "replay", "compact", "reject"]),
    entries: Schema.Int,
    skewMs: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    lagMs: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    conflicts: /*#__PURE__*/ Schema.optionalKey(Schema.Int),
    ms: /*#__PURE__*/ Schema.optionalKey(Schema.Finite)
  },
  /** A pool's counts at a moment, and what happened then: a lease and its wait, a worker set up or let go. */
  PoolSample: {
    pool: Schema.String,
    op: /*#__PURE__*/ Schema.Literals(["sample", "acquire", "release", "invalidate", "setup", "transfer", "clone"]),
    idle: Schema.Int,
    used: Schema.Int,
    acquiring: Schema.Int,
    pending: Schema.Int,
    max: Schema.Int,
    waitMs: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    bytes: /*#__PURE__*/ Schema.optionalKey(Schema.Int)
  },
  /** A fiber began, ended, waited on something (`on`), went on, died, spun or deadlocked. */
  FiberEvent: {
    fiber: Schema.String,
    op: /*#__PURE__*/ Schema.Literals(["start", "end", "block", "unblock", "defect", "spin", "deadlock"]),
    parent: /*#__PURE__*/ Schema.optionalKey(Schema.String),
    on: /*#__PURE__*/ Schema.optionalKey(Schema.String),
    exit: /*#__PURE__*/ Schema.optionalKey(Schema.String)
  },
  /**
   * A scope opened or closed: how long it was open, the finalizers it ran, how it closed. `id` tells one scope from
   * another of the same name (`trackScope` gives each its own), so a close is paired with its own open.
   */
  ScopeEvent: {
    scope: Schema.String,
    id: /*#__PURE__*/ Schema.optionalKey(Schema.String),
    op: /*#__PURE__*/ Schema.Literals(["open", "close"]),
    ms: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    finalizers: /*#__PURE__*/ Schema.optionalKey(Schema.Int),
    exit: /*#__PURE__*/ Schema.optionalKey(Schema.String)
  },
  /** A log line, at its level, with the fiber that made it, its annotations and the cause it was logged with. */
  LogLine: {
    level: Schema.String,
    message: Schema.String,
    fiber: /*#__PURE__*/ Schema.optionalKey(Schema.String),
    annotations: /*#__PURE__*/ Schema.optionalKey(Attrs),
    cause: /*#__PURE__*/ Schema.optionalKey(Schema.String)
  },
  /** A failure or a defect an error reporter was told of. */
  Failure: {
    severity: Schema.String,
    tag: Schema.String,
    message: Schema.String,
    defect: Schema.Boolean,
    fiber: /*#__PURE__*/ Schema.optionalKey(Schema.String)
  },
  /** One unit of work in one event: a draw, a commit, a drag session, a sync, a law's model, and all it knows. */
  WideEvent: {
    unit: Schema.String,
    ms: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
    ok: Schema.Boolean,
    fields: Attrs
  }
})
export type Event = typeof Event.Type
export type Tag = Event["_tag"]

/**
 * `Event`'s cases told apart by tag: `matchEvent` (exhaustive), and a guard for each case the observe modules test.
 * Each is taken from the proxy once, here.
 */
const { $is: isEventOf, $match: eventMatch } = /*#__PURE__*/ Data.taggedEnum<Event>()
export const matchEvent: Data.TaggedEnum.Constructor<Event>["$match"] = eventMatch
export const isPassSnapshot = /*#__PURE__*/ isEventOf("PassSnapshot")
export const isMatchStat = /*#__PURE__*/ isEventOf("MatchStat")
export const isRuleEval = /*#__PURE__*/ isEventOf("RuleEval")
export const isCacheOp = /*#__PURE__*/ isEventOf("CacheOp")
export const isScopeEvent = /*#__PURE__*/ isEventOf("ScopeEvent")
export const isWideEvent = /*#__PURE__*/ isEventOf("WideEvent")

/** The category each case of `Event` is in. */
export const CATEGORY_OF: { readonly [K in Tag]: number } = {
  PassSnapshot: PASS,
  MatchStat: MATCH,
  RuleEval: MATCH,
  CacheOp: CACHE,
  KernelSlice: KERNEL,
  EngineRound: SOLVER,
  DetourStep: SOLVER,
  FitRung: PASS,
  DragFrame: INTERACTIVE,
  MotionFrame: INTERACTIVE,
  BoardCommit: INTERACTIVE,
  EventLogSync: INTERACTIVE,
  PoolSample: FIBER,
  FiberEvent: FIBER,
  ScopeEvent: FIBER,
  LogLine: LOG,
  Failure: WIDE,
  WideEvent: WIDE
}

/** The category of an event's case (`CATEGORY_OF`'s), through `matchEvent` hoisted with a constant case a category. */
export const categoryOf: (event: Event) => number = /*#__PURE__*/ matchEvent(
  /*#__PURE__*/ Record.map(CATEGORY_OF, (category) => () => category)
)

/** An event as a sink kept it: its number in the order taken, when (ms since the epoch), its span, and itself. */
export const Entry = /*#__PURE__*/ Schema.Struct({
  seq: Schema.Int,
  at: Schema.Finite,
  trace: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  span: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  event: Event
})
export type Entry = typeof Entry.Type

/** An event a span was given, so many ms in: a log line made inside it is one. */
export const SpanEvent = /*#__PURE__*/ Schema.Struct({ name: Schema.String, ms: Schema.Finite, attrs: Attrs })
export type SpanEvent = typeof SpanEvent.Type

/**
 * A span that ended, as a trace bundle and the dev tools' span log hold it: its name, trace, id and parent; when it
 * began (ms since the epoch) and how many ms it took; whether it ended without a failure; its attributes and events;
 * the spans it links to (a drag's render to the pointer batch that asked for it), each with what the link was given
 * (`ed.link` names its kind: what `toPerfetto` calls its arrow); and the fiber it ran on.
 */
export const SpanData = /*#__PURE__*/ Schema.Struct({
  name: Schema.String,
  trace: Schema.String,
  id: Schema.String,
  parent: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  start: Schema.Finite,
  ms: Schema.Finite,
  ok: Schema.Boolean,
  attrs: Attrs,
  events: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(SpanEvent)),
  links: /*#__PURE__*/ Schema.optionalKey(
    /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({
      trace: Schema.String,
      span: Schema.String,
      attrs: /*#__PURE__*/ Schema.optionalKey(Attrs)
    }))
  ),
  fiber: /*#__PURE__*/ Schema.optionalKey(Schema.String)
})
export type SpanData = typeof SpanData.Type

/**
 * A span that has begun and not ended, or a moment a host marks in a run: where a run that hangs stopped, which no
 * `SpanData` says. Its ids, its parent's, its name, when it began (ms since the epoch), the fiber it runs on (`#12`),
 * the part of the library it is of (`subsystemOf`), and its attributes so far.
 */
export const BreadcrumbRecord = /*#__PURE__*/ Schema.Struct({
  traceId: Schema.String,
  spanId: Schema.String,
  parentSpanId: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  name: Schema.String,
  startMs: Schema.Finite,
  fiberId: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  subsystem: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  attributes: Attrs
})
export type BreadcrumbRecord = typeof BreadcrumbRecord.Type

/**
 * A metric's value at a moment (ms since the epoch), with its tags: a counter's or a gauge's reading, or one value a
 * histogram, summary or frequency holds. With `traceId` and `spanId`, an exemplar: the span that value was recorded in.
 */
export const MetricRecord = /*#__PURE__*/ Schema.Struct({
  name: Schema.String,
  kind: /*#__PURE__*/ Schema.Literals(["counter", "gauge", "histogram", "summary", "frequency"]),
  value: Schema.Finite,
  tags: /*#__PURE__*/ Schema.Record(Schema.String, Schema.String),
  timestampMs: Schema.Finite,
  traceId: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  spanId: /*#__PURE__*/ Schema.optionalKey(Schema.String)
})
export type MetricRecord = typeof MetricRecord.Type

/**
 * A run's trace in one value: the spans that ended, the events the sink kept, how many it could not keep, what the run
 * was (`meta`: the command, the seed, the type), and, when there are any, the spans still open (`breadcrumbs`) and the
 * metrics' values a host recorded (`metrics`). What the exporters (`toPerfetto`, `toSpeedscope`), the
 * slicer and the dev tools' workbench read.
 */
export const TraceBundle = /*#__PURE__*/ Schema.Struct({
  version: /*#__PURE__*/ Schema.Literal(1),
  service: Schema.String,
  run: Schema.String,
  started: Schema.Finite,
  spans: /*#__PURE__*/ Schema.Array(SpanData),
  entries: /*#__PURE__*/ Schema.Array(Entry),
  dropped: Schema.Int,
  meta: /*#__PURE__*/ Schema.optionalKey(Attrs),
  breadcrumbs: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(BreadcrumbRecord)),
  metrics: /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Schema.Array(MetricRecord))
})
export type TraceBundle = typeof TraceBundle.Type

/** An entry as one line of JSON, and back. */
export const EntryJson = /*#__PURE__*/ Schema.fromJsonString(Entry)
/** A trace bundle as JSON text, and back. */
export const TraceBundleJson = /*#__PURE__*/ Schema.fromJsonString(TraceBundle)

// ── Span events ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** An event as a span event: `ed.obs.<Tag>`, its fields the attributes, a record field's entries as `<field>.<key>`. */
export interface SpanEventForm {
  readonly name: string
  readonly attributes: Readonly<Record<string, unknown>>
}

/** Whether a value is a plain record (not a list): a field `toSpanEvent` flattens. */
const isRecordField = (u: unknown): u is Readonly<Record<string, unknown>> => Predicate.isObject(u) && !Array.isArray(u)

/**
 * An event as the span event code with a tracer and no sink records instead (`SPAN_EVENT_PREFIX`). A field
 * that is `undefined` is left out, as the event's codec leaves out an optional field that is absent.
 */
export const toSpanEvent = (event: Event): SpanEventForm => {
  const fields: { readonly [key: string]: unknown } = event
  const attributes: Record<string, unknown> = {}
  for (const [key, value] of Record.toEntries(fields)) {
    if (key === "_tag" || value === undefined) continue
    if (isRecordField(value)) {
      for (const [inner, v] of Record.toEntries(value)) if (v !== undefined) attributes[`${key}.${inner}`] = v
    } else attributes[key] = value
  }
  return { name: SPAN_EVENT_PREFIX + event._tag, attributes }
}

const decodeEventOption = /*#__PURE__*/ Schema.decodeUnknownOption(Event)

/**
 * A record with no prototype: a key such as `__proto__` or `constructor` is a key like any other in it, never the
 * prototype's setter or a value it inherits. The codec reads it as it reads any record, and makes plain ones.
 */
const bare = (): Record<string, unknown> => Object.create(null)

/**
 * The event a span event records (`toSpanEvent`), or `undefined` when it records none: a name without the prefix, or
 * attributes that are not the case's fields. An attribute that is `undefined` is left out; a wide event with no
 * `fields.*` attribute had none (`{}`, which leaves no attribute).
 */
export const fromSpanEvent = (name: string, attributes: Readonly<Record<string, unknown>>): Event | undefined => {
  if (!String.startsWith(name, SPAN_EVENT_PREFIX)) return undefined
  const tag = String.slice(name, SPAN_EVENT_PREFIX.length)
  const fields = bare()
  const records = new Map<string, Record<string, unknown>>()
  for (const [key, value] of Record.toEntries(attributes)) {
    if (value === undefined) continue
    const dot = Option.getOrUndefined(String.indexOf(key, "."))
    if (dot === undefined) {
      fields[key] = value
      continue
    }
    const outer = String.slice(key, 0, dot)
    const record = records.get(outer) ?? bare()
    record[String.slice(key, dot + 1)] = value
    records.set(outer, record)
  }
  for (const [outer, record] of records) fields[outer] = record
  if (tag === "WideEvent" && fields["fields"] === undefined) fields["fields"] = bare()
  fields["_tag"] = tag
  return Option.getOrUndefined(decodeEventOption(fields))
}

// ── A bundle as lines ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * One line of a bundle written as it happens (NDJSON): a header saying what the run is, each span, entry, breadcrumb and
 * metric as it comes, and a footer counting what was lost. A reader takes them in any order, the header's fields defaulting.
 */
export const BundleLine = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.TaggedStruct("Header", {
    version: /*#__PURE__*/ Schema.Literal(1),
    service: Schema.String,
    run: Schema.String,
    started: Schema.Finite,
    meta: /*#__PURE__*/ Schema.optionalKey(Attrs)
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Span", { span: SpanData }),
  /*#__PURE__*/ Schema.TaggedStruct("Entry", { entry: Entry }),
  /*#__PURE__*/ Schema.TaggedStruct("Breadcrumb", { breadcrumb: BreadcrumbRecord }),
  /*#__PURE__*/ Schema.TaggedStruct("Metric", { metric: MetricRecord }),
  /*#__PURE__*/ Schema.TaggedStruct("Footer", { dropped: Schema.Int })
])
export type BundleLine = typeof BundleLine.Type

/** A bundle line's kinds, matched by tag; taken from the proxy once, here. */
const { $match: matchLine } = /*#__PURE__*/ Data.taggedEnum<BundleLine>()

export const BundleLineJson = /*#__PURE__*/ Schema.fromJsonString(BundleLine)

/** A bundle as its lines: the header, the spans, the entries, the breadcrumbs, the metrics, the footer. */
export const linesOf = (bundle: TraceBundle): ReadonlyArray<BundleLine> => [
  {
    _tag: "Header",
    version: 1,
    service: bundle.service,
    run: bundle.run,
    started: bundle.started,
    ...(bundle.meta === undefined ? {} : { meta: bundle.meta })
  },
  ...Array.map(bundle.spans, (span): BundleLine => ({ _tag: "Span", span })),
  ...Array.map(bundle.entries, (entry): BundleLine => ({ _tag: "Entry", entry })),
  ...Array.map(bundle.breadcrumbs ?? [], (breadcrumb): BundleLine => ({ _tag: "Breadcrumb", breadcrumb })),
  ...Array.map(bundle.metrics ?? [], (metric): BundleLine => ({ _tag: "Metric", metric })),
  { _tag: "Footer", dropped: bundle.dropped }
]

/**
 * The bundle its lines say: the last header's run (an unnamed one without, started at the first thing it holds), every
 * span, entry, breadcrumb and metric, the drops summed.
 */
export const bundleOfLines = (lines: Iterable<BundleLine>): TraceBundle => {
  const last: { header?: Extract<BundleLine, { readonly _tag: "Header" }> } = {}
  const spans: Array<SpanData> = []
  const entries: Array<Entry> = []
  const breadcrumbs: Array<BreadcrumbRecord> = []
  const metrics: Array<MetricRecord> = []
  let dropped = 0
  const take = matchLine({
    Header: (line) => {
      last.header = line
    },
    Span: (line) => {
      spans.push(line.span)
    },
    Entry: (line) => {
      entries.push(line.entry)
    },
    Breadcrumb: (line) => {
      breadcrumbs.push(line.breadcrumb)
    },
    Metric: (line) => {
      metrics.push(line.metric)
    },
    Footer: (line) => {
      dropped += line.dropped
    }
  })
  for (const line of lines) take(line)
  const header = last.header
  const started = header?.started ?? Math.min(
    Array.reduce(spans, Infinity, (least, s) => Math.min(least, s.start)),
    Array.reduce(entries, Infinity, (least, e) => Math.min(least, e.at)),
    Array.reduce(breadcrumbs, Infinity, (least, b) => Math.min(least, b.startMs)),
    Array.reduce(metrics, Infinity, (least, m) => Math.min(least, m.timestampMs))
  )
  return {
    version: 1,
    service: header?.service ?? "unknown",
    run: header?.run ?? "unknown",
    started: Number.isFinite(started) ? started : 0,
    spans,
    entries,
    dropped,
    ...(header?.meta === undefined ? {} : { meta: header.meta }),
    ...(breadcrumbs.length === 0 ? {} : { breadcrumbs }),
    ...(metrics.length === 0 ? {} : { metrics })
  }
}
