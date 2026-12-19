/**
 * A run's spans as swimlanes: a lane for each part of the library (`Observe.subsystemOf`) and fiber, its spans at their
 * times from the run's first, the spans that began and never ended (`TraceBundle.breadcrumbs`) marked where they began,
 * and the links between spans (a drag's render to its pointer batch, a worker to its caller, a sync to its commit).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/** The most spans the swimlanes hold: the linked and the failed, then the longest. */
export const LANE_SPANS = 1_500

/** The most spans still open the swimlanes hold: the last begun, where a run that hangs stopped. */
export const LANE_OPEN = 200

/** The most flows the swimlanes hold. */
export const FLOWS = 1_000

/** A lane's span: its name and id, its time in ms from the lanes' `origin`, and its row, so none covers another. */
export const LaneSpan = Schema.Struct({
  id: Schema.String,
  trace: Schema.String,
  parent: Schema.optionalKey(Schema.String),
  name: Schema.String,
  startMs: Schema.Finite,
  endMs: Schema.Finite,
  ok: Schema.Boolean,
  open: Schema.Boolean,
  row: Schema.Int
})
export type LaneSpan = typeof LaneSpan.Type

/** A part of the library on a fiber: its spans, and how many rows they take. */
export const Lane = Schema.Struct({
  subsystem: Schema.String,
  fiber: Schema.String,
  rows: Schema.Int,
  spans: Schema.Array(LaneSpan)
})
export type Lane = typeof Lane.Type

/** A span's place in the lanes: its lane's index, and its own in that lane. */
const At = Schema.Struct({ lane: Schema.Int, span: Schema.Int })
type At = typeof At.Type

/**
 * What one span handed another: a link, named by the kind it was given (`render.worker`, `eventlog.outbox`,
 * `drag.pointer`), or a parent on another fiber than its child's (`fork`).
 */
export const Flow = Schema.Struct({ from: At, to: At, label: Schema.String })
export type Flow = typeof Flow.Type

/** The swimlanes: when they begin (ms since the epoch), how long they are, the lanes, the flows, and what was left out. */
export const Swimlanes = Schema.Struct({
  origin: Schema.Finite,
  ms: Schema.Finite,
  lanes: Schema.Array(Lane),
  flows: Schema.Array(Flow),
  more: Schema.Int
})
export type Swimlanes = typeof Swimlanes.Type

/** A span, ended or open, as the lanes read it. */
interface Item {
  readonly key: string
  readonly parent: string | undefined
  readonly links: Observe.SpanData["links"]
  readonly subsystem: string
  readonly fiber: string
  readonly span: Omit<LaneSpan, "row">
}

const keyOf = (trace: string, span: string): string => `${trace}\n${span}`

/** The part of the library a span is of, as its name says it; `host` for a span that is not the library's. */
const partOf = (name: string, said: unknown): string =>
  Predicate.isString(said) && String.isNonEmpty(said) ? said : Observe.subsystemOf(name) ?? "host"

const endedOf = (origin: number) => (s: Observe.SpanData): Item => ({
  key: keyOf(s.trace, s.id),
  parent: s.parent === undefined ? undefined : keyOf(s.trace, s.parent),
  links: s.links,
  subsystem: partOf(s.name, s.attrs["subsystem"]),
  fiber: s.fiber ?? "main",
  span: {
    id: s.id,
    trace: s.trace,
    ...(s.parent === undefined ? {} : { parent: s.parent }),
    name: s.name,
    startMs: s.start - origin,
    endMs: s.start - origin + s.ms,
    ok: s.ok,
    open: false
  }
})

/** A span still open: it lasts until the run's end. */
const openOf = (origin: number, ms: number) => (b: Observe.BreadcrumbRecord): Item => ({
  key: keyOf(b.traceId, b.spanId),
  parent: b.parentSpanId === undefined ? undefined : keyOf(b.traceId, b.parentSpanId),
  links: undefined,
  subsystem: b.subsystem ?? partOf(b.name, b.attributes["subsystem"]),
  fiber: b.fiberId ?? "main",
  span: {
    id: b.spanId,
    trace: b.traceId,
    ...(b.parentSpanId === undefined ? {} : { parent: b.parentSpanId }),
    name: b.name,
    startMs: b.startMs - origin,
    endMs: ms,
    ok: true,
    open: true
  }
})

/** The spans the lanes show: those a link joins and those that failed, then the longest, `LANE_SPANS` in all. */
const chosen = (spans: ReadonlyArray<Observe.SpanData>): ReadonlyArray<Observe.SpanData> => {
  if (spans.length <= LANE_SPANS) return spans
  const linked = new Set(Array.flatMap(spans, (s) =>
    s.links === undefined || s.links.length === 0
      ? []
      : [keyOf(s.trace, s.id), ...Array.map(s.links, (l) => keyOf(l.trace, l.span))]))
  const matters = (s: Observe.SpanData) => linked.has(keyOf(s.trace, s.id)) || !s.ok
  const first = Order.combine(
    Order.mapInput(Order.Number, (s: Observe.SpanData) => (matters(s) ? 0 : 1)),
    Order.flip(Order.mapInput(Order.Number, (s: Observe.SpanData) => s.ms))
  )
  return Array.take(Array.sort(spans, first), LANE_SPANS)
}

const earliest = Order.combine(
  Order.mapInput(Order.Number, (i: Item) => i.span.startMs),
  Order.flip(Order.mapInput(Order.Number, (i: Item) => i.span.endMs))
)

/** A lane's spans each given the first row free when it begins, so a child is drawn under its parent. */
const inRows = (items: ReadonlyArray<Item>): { readonly rows: number; readonly spans: ReadonlyArray<LaneSpan> } => {
  const ends: Array<number> = []
  const spans = Array.map(items, ({ span }): LaneSpan => {
    const free = Array.findFirstIndex(ends, (end) => end <= span.startMs)
    const row = Option.getOrElse(free, () => ends.length)
    ends[row] = span.endMs
    return { ...span, row }
  })
  return { rows: ends.length, spans }
}

/** The kind a link was given: `ed.link`'s, else `drag.<kind>` for a drag's own (`drag.link`), else `link`. */
const labelOf = (attrs: Observe.Attrs | undefined): string => {
  const kind = attrs?.["ed.link"]
  if (Predicate.isString(kind) && String.isNonEmpty(kind)) return kind
  const drag = attrs?.["drag.link"]
  return Predicate.isString(drag) && String.isNonEmpty(drag) ? `drag.${drag}` : "link"
}

/** The flows between the spans the lanes hold: each link, then each parent whose child is on another fiber. */
const flowsOf = (items: ReadonlyArray<Item>, at: ReadonlyMap<string, At>): ReadonlyArray<Flow> => {
  const fiberOf = new Map(Array.map(items, (i) => [i.key, i.fiber] as const))
  const flow = (from: string, to: string, label: string): ReadonlyArray<Flow> => {
    const a = at.get(from)
    const b = at.get(to)
    return a === undefined || b === undefined || from === to ? [] : [{ from: a, to: b, label }]
  }
  const links = Array.flatMap(
    items,
    (i) => Array.flatMap(i.links ?? [], (l) => flow(keyOf(l.trace, l.span), i.key, labelOf(l.attrs)))
  )
  const forks = Array.flatMap(
    items,
    (i) => i.parent === undefined || fiberOf.get(i.parent) === i.fiber ? [] : flow(i.parent, i.key, "fork")
  )
  return [...links, ...forks]
}

const latestBegun = Order.flip(Order.mapInput(Order.Number, (b: Observe.BreadcrumbRecord) => b.startMs))

const byPart = Order.combine(
  Order.mapInput(Order.String, (l: ReadonlyArray<Item>) => l[0]?.subsystem ?? ""),
  Order.mapInput(Order.Number, (l: ReadonlyArray<Item>) => l[0]?.span.startMs ?? 0)
)

/** A bundle's swimlanes: the parts of the library in order, the fibers of each as they began. */
export const swimlanes = (bundle: Observe.TraceBundle): Swimlanes => {
  // A bundle written as it goes tells each span as it begins, and again once it ends: only those that never did are open.
  const ended = new Set(Array.map(bundle.spans, (s) => keyOf(s.trace, s.id)))
  const unended = Array.filter(bundle.breadcrumbs ?? [], (b) => !ended.has(keyOf(b.traceId, b.spanId)))
  const starts = [...Array.map(bundle.spans, (s) => s.start), ...Array.map(unended, (b) => b.startMs)]
  if (starts.length === 0) return { origin: bundle.started, ms: 0, lanes: [], flows: [], more: 0 }
  const origin = Array.reduce(starts, Infinity, (least, t) => Math.min(least, t))
  const end = Math.max(
    Array.reduce(starts, origin, (most, t) => Math.max(most, t)),
    Array.reduce(bundle.spans, origin, (most, s) => Math.max(most, s.start + s.ms)),
    Array.reduce(bundle.entries, origin, (most, e) => Math.max(most, e.at))
  )
  const spans = chosen(bundle.spans)
  const open = Array.take(Array.sort(unended, latestBegun), LANE_OPEN)
  const items = Array.sort(
    [...Array.map(spans, endedOf(origin)), ...Array.map(open, openOf(origin, end - origin))],
    earliest
  )
  const grouped = Array.sort(
    Record.values(Array.groupBy(items, (i) => `${i.subsystem}\n${i.fiber}`)),
    byPart
  )
  const at = new Map(
    Array.flatMap(grouped, (lane, l) => Array.map(lane, (item, s) => [item.key, { lane: l, span: s }] as const))
  )
  const flows = flowsOf(items, at)
  return {
    origin,
    ms: end - origin,
    lanes: Array.map(grouped, (lane): Lane => ({
      subsystem: lane[0].subsystem,
      fiber: lane[0].fiber,
      ...inRows(lane)
    })),
    flows: Array.take(flows, FLOWS),
    more: bundle.spans.length - spans.length + unended.length - open.length
  }
}
