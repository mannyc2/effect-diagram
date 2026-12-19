/**
 * Where a run's time went, by span: a flame graph of the spans (`flamegraph`, `folded`, `flameSvg`), the difference
 * between two (`differential`), the chain of spans that set the run's length (`criticalPath`), and V8's and JSC's
 * profiles laid over the spans: a CPU profile's samples, each to the span it was taken in (`stitchCpu`, and as a flame
 * graph `cpuFlame`), a sampling heap profile's allocations under the spans that made them (`stitchAlloc`) and by
 * function (`heapTop`).
 *
 * A span's place in the graph is its stack: its name under its parent's, up to a span whose parent the spans do not
 * hold. Spans of one name under one stack merge into one node, so a node's `total` is the sum of its spans' times and
 * its `self` the sum of their own: each span's time outside all of its children, the union of their intervals taken
 * so that children running at once are not counted twice. Times are in milliseconds.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Graph from "effect/Graph"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as String from "effect/String"

/** A node of a flame graph (ms): its spans' time, their own, how many they are, its children, and in a differential its change. */
export interface FlameNode {
  readonly name: string
  readonly total: number
  readonly self: number
  readonly count: number
  readonly children: ReadonlyArray<FlameNode>
  readonly delta?: number
}

/** What a flame graph's `total` and `self` count: milliseconds, or bytes allocated. */
export type Unit = "ms" | "bytes"

type SpanData = Observe.SpanData

const keyOf = (trace: string, id: string): string => `${trace}\u0000${id}`

/** A span's time (ms): none for a negative one, which a clock that stepped back can record. */
const msOf = (span: SpanData): number => Math.max(0, span.ms)

const endOf = (span: SpanData): number => span.start + msOf(span)

/**
 * The spans as a forest: each span's parent (when the spans hold it) and children, and the roots. A walk from the
 * roots visits each span once, so parents that make a cycle are cut where the walk first meets the cycle.
 */
interface Forest {
  readonly spans: ReadonlyArray<SpanData>
  readonly parent: ReadonlyArray<number | undefined>
  readonly children: ReadonlyArray<ReadonlyArray<number>>
  readonly depth: ReadonlyArray<number>
  readonly roots: ReadonlyArray<number>
  readonly byKey: ReadonlyMap<string, number>
}

const forestOf = (spans: ReadonlyArray<SpanData>): Forest => {
  const byKey = new Map<string, number>()
  Array.forEach(spans, (span, i) => byKey.set(keyOf(span.trace, span.id), i))
  const said = Array.map(spans, (span, i) => {
    const p = span.parent === undefined ? undefined : byKey.get(keyOf(span.trace, span.parent))
    return p === i ? undefined : p
  })
  const told: Array<Array<number>> = Array.map(spans, () => [])
  Array.forEach(said, (p, i) => {
    if (p !== undefined) told[p]?.push(i)
  })
  const parent: Array<number | undefined> = Array.map(spans, () => undefined)
  const children: Array<Array<number>> = Array.map(spans, () => [])
  const depth: Array<number> = Array.map(spans, () => 0)
  const roots: Array<number> = []
  const visited = new Set<number>()
  const visit = (root: number): void => {
    roots.push(root)
    visited.add(root)
    const queue = [root]
    for (let q = 0; q < queue.length; q++) {
      const at = queue[q] ?? root
      for (const child of told[at] ?? []) {
        if (visited.has(child)) continue
        visited.add(child)
        parent[child] = at
        children[at]?.push(child)
        depth[child] = (depth[at] ?? 0) + 1
        queue.push(child)
      }
    }
  }
  Array.forEach(said, (p, i) => {
    if (p === undefined) visit(i)
  })
  Array.forEach(spans, (_, i) => {
    if (!visited.has(i)) visit(i)
  })
  return { spans, parent, children, depth, roots, byKey }
}

/** A span's own time: its interval less the union of its children's, each clipped to it. */
const selfOf = (forest: Forest, i: number): number => {
  const span = forest.spans[i]
  if (span === undefined) return 0
  const from = span.start
  const to = endOf(span)
  const parts = Array.sort(
    Array.flatMap(forest.children[i] ?? [], (c) => {
      const child = forest.spans[c]
      if (child === undefined) return []
      const lo = Math.max(from, child.start)
      const hi = Math.min(to, endOf(child))
      return hi > lo ? [{ lo, hi }] : []
    }),
    Order.mapInput(Order.Number, (p: { readonly lo: number }) => p.lo)
  )
  let covered = 0
  let reach = from
  for (const part of parts) {
    if (part.hi <= reach) continue
    covered += part.hi - Math.max(part.lo, reach)
    reach = part.hi
  }
  return Math.max(0, msOf(span) - covered)
}

interface Builder {
  readonly name: string
  total: number
  self: number
  count: number
  readonly children: Map<string, Builder>
}

const builder = (name: string): Builder => ({ name, total: 0, self: 0, count: 0, children: new Map() })

const childOf = (parent: Builder, name: string): Builder => {
  const known = parent.children.get(name)
  if (known !== undefined) return known
  const made = builder(name)
  parent.children.set(name, made)
  return made
}

/** The biggest first, then by name. */
const byTotal = Order.combine(
  Order.flip(Order.mapInput(Order.Number, (n: FlameNode) => n.total)),
  Order.mapInput(Order.String, (n: FlameNode) => n.name)
)

const freeze = (b: Builder): FlameNode => ({
  name: b.name,
  total: b.total,
  self: b.self,
  count: b.count,
  children: Array.sort(Array.map([...b.children.values()], freeze), byTotal)
})

/**
 * The spans' flame graph, under a root named `all`. Spans of one name under one stack merge into one node, which sums
 * their times (`total`), their own times (`self`) and their number (`count`). The root's total is the sum of the root
 * spans' times, its count the number of spans, and its self 0. Children come the biggest first. A span of negative time
 * (a clock that stepped back) counts as none.
 */
export const flamegraph = (spans: ReadonlyArray<SpanData>): FlameNode => {
  const forest = forestOf(spans)
  const root = builder("all")
  const stack: Array<{ readonly span: number; readonly under: Builder }> = Array.map(
    forest.roots,
    (span) => ({ span, under: root })
  )
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    const span = forest.spans[next.span]
    if (span === undefined) continue
    const node = childOf(next.under, span.name)
    node.total += msOf(span)
    node.self += selfOf(forest, next.span)
    node.count++
    for (const child of forest.children[next.span] ?? []) stack.push({ span: child, under: node })
  }
  root.total = Number.sumAll(Array.map([...root.children.values()], (c) => c.total))
  root.count = spans.length
  return freeze(root)
}

/** A name as one frame of a folded stack: no `;`, which separates frames, and no line breaks. */
const frameName = (name: string): string => String.replace(String.replace(name, /;/g, ","), /[\r\n]+/g, " ")

/**
 * The spans as Brendan Gregg's folded stacks: one line a stack, `a;b;c <µs>`, sorted, for `flamegraph.pl`, speedscope
 * and inferno. Exclusive (the default) gives each stack its own time, as those tools expect. Inclusive gives each stack
 * its total. Times are whole microseconds; a stack that rounds to 0 is left out.
 */
export const folded = (spans: ReadonlyArray<SpanData>, mode: "inclusive" | "exclusive" = "exclusive"): string =>
  foldedFlame(flamegraph(spans), { mode })

/** A flame graph as folded stacks (`folded`): whole microseconds for one of time, whole bytes for one of bytes. */
export const foldedFlame = (
  root: FlameNode,
  options?: { readonly mode?: "inclusive" | "exclusive" | undefined; readonly unit?: Unit | undefined }
): string => {
  const scale = options?.unit === "bytes" ? 1 : 1000
  const lines: Array<string> = []
  const stack: Array<{ readonly node: FlameNode; readonly path: string }> = Array.map(
    root.children,
    (node) => ({ node, path: frameName(node.name) })
  )
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    const { node, path } = next
    const amount = Math.round((options?.mode === "inclusive" ? node.total : node.self) * scale)
    if (amount > 0) lines.push(`${path} ${amount}`)
    for (const child of node.children) stack.push({ node: child, path: `${path};${frameName(child.name)}` })
  }
  return Array.join(Array.sort(lines, Order.String), "\n")
}

// ── The critical path ─────────────────────────────────────────────────────────────────────────────────────────────────

/** A span on the critical path: its id, name, start (ms since the epoch) and time, and the part of it on the path. */
export interface PathStep {
  readonly id: string
  readonly name: string
  readonly start: number
  readonly ms: number
  readonly self: number
}

/** The critical path: its length (ms, from its earliest point to the latest end) and its spans, by start. */
export interface CriticalPath {
  readonly ms: number
  readonly steps: ReadonlyArray<PathStep>
}

type Tie = "child" | "link"

/** The spans as a graph: an edge from each span to each of its children, and from each span linked to, to the linker. */
const spanGraph = (forest: Forest): Graph.DirectedGraph<number, Tie> =>
  Graph.directed<number, Tie>((graph) => {
    for (let i = 0; i < forest.spans.length; i++) Graph.addNode(graph, i)
    Array.forEach(forest.parent, (p, i) => {
      if (p !== undefined) Graph.addEdge(graph, p, i, "child")
    })
    Array.forEach(forest.spans, (span, i) => {
      for (const link of span.links ?? []) {
        const target = forest.byKey.get(keyOf(link.trace, link.span))
        if (target !== undefined && target !== i) Graph.addEdge(graph, target, i, "link")
      }
    })
    return undefined
  })

/** The spans a span's edges of one kind reach: its children (outgoing) or the spans it links to (incoming). */
const tiedTo = (graph: Graph.DirectedGraph<number, Tie>, node: number, tie: Tie): ReadonlyArray<number> => {
  const outgoing = tie === "child"
  const edges = outgoing ? Graph.outgoingEdges(graph, node) : Graph.incomingEdges(graph, node)
  return Array.flatMap(edges, (index) =>
    Option.match(Graph.getEdge(graph, index), {
      onNone: () => [],
      onSome: (edge) => edge.data === tie ? [outgoing ? edge.target : edge.source] : []
    }))
}

/** Of the candidates not yet on the path, the one whose time at or before `t` is the latest. */
const latest = (
  candidates: ReadonlyArray<number>,
  entered: ReadonlySet<number>,
  timeOf: (i: number) => number | undefined
): { readonly node: number; readonly t: number } | undefined => {
  let best: { readonly node: number; readonly t: number } | undefined
  for (const node of candidates) {
    const t = entered.has(node) ? undefined : timeOf(node)
    if (t !== undefined && (best === undefined || t > best.t)) best = { node, t }
  }
  return best
}

/** Where the walk starts: the span that ends last, the outermost of those that end together. */
const lastToEnd = (forest: Forest): number | undefined => {
  let best: number | undefined
  Array.forEach(forest.spans, (span, i) => {
    const known = best === undefined ? undefined : forest.spans[best]
    if (
      known === undefined || endOf(span) > endOf(known) ||
      (endOf(span) === endOf(known) && (forest.depth[i] ?? 0) < (forest.depth[best ?? i] ?? 0))
    ) best = i
  })
  return best
}

/**
 * Whether the walk, out of a span's own time, follows the link to the span that caused it (which ended at `causeT`)
 * rather than going back up into the parent: when there is no parent, or when the cause ended once the parent had
 * begun and later than the parent's last child before then. A cause that ended before the parent began did not hold
 * the span up; the parent, which had yet to start it, did.
 */
const followsLink = (
  causeT: number,
  parent: SpanData | undefined,
  sibling: { readonly t: number } | undefined
): boolean => parent === undefined || (causeT >= parent.start && (sibling === undefined || causeT > sibling.t))

/**
 * The run's critical path. It is a walk back in time over the spans' graph (`effect/Graph`), whose edges run from a
 * parent to each child and from a span linked to, to the span that links to it. The walk starts at the latest end and,
 * in a span, steps into the child that ended last before the time reached. Out of children, the span's own time is on
 * the path back to its start. From there the walk follows the link to the span that caused it, if that span ended
 * after the parent began and later than the parent's last child before then; otherwise it goes back up into the
 * parent. Each span is entered once. Time spent waiting between a span linked to and its linker belongs to no step,
 * so the steps' `self` sum to `ms` less those waits. A span of negative time counts as none.
 */
export const criticalPath = (spans: ReadonlyArray<SpanData>): CriticalPath => {
  const forest = forestOf(spans)
  const first = lastToEnd(forest)
  if (first === undefined) return { ms: 0, steps: [] }
  const graph = spanGraph(forest)
  const span = (i: number): SpanData | undefined => forest.spans[i]
  const onPath = new Map<number, number>()
  const credit = (i: number, ms: number) => onPath.set(i, (onPath.get(i) ?? 0) + Math.max(0, ms))
  const entered = new Set<number>([first])
  const finish = Option.match(Option.fromUndefinedOr(span(first)), { onNone: () => 0, onSome: endOf })
  let node = first
  let t = finish
  for (;;) {
    const here = span(node)
    if (here === undefined) break
    t = Math.min(t, endOf(here))
    const before = (i: number) => {
      const s = span(i)
      return s !== undefined && endOf(s) <= t ? endOf(s) : undefined
    }
    const child = latest(tiedTo(graph, node, "child"), entered, before)
    if (child !== undefined) {
      credit(node, t - child.t)
      entered.add(child.node)
      node = child.node
      t = child.t
      continue
    }
    credit(node, t - here.start)
    t = Math.min(t, here.start)
    const startAt = t
    const cause = latest(tiedTo(graph, node, "link"), entered, (i) => {
      const s = span(i)
      return s !== undefined && s.start < startAt ? Math.min(endOf(s), startAt) : undefined
    })
    const up = forest.parent[node]
    const sibling = up === undefined ? undefined : latest(tiedTo(graph, up, "child"), entered, before)
    if (cause !== undefined && followsLink(cause.t, up === undefined ? undefined : span(up), sibling)) {
      entered.add(cause.node)
      node = cause.node
      t = cause.t
      continue
    }
    if (up === undefined) break
    onPath.set(up, onPath.get(up) ?? 0)
    entered.add(up)
    node = up
  }
  const steps = Array.flatMap([...onPath], ([i, self]): ReadonlyArray<PathStep> => {
    const s = span(i)
    return s === undefined ? [] : [{ id: s.id, name: s.name, start: s.start, ms: msOf(s), self }]
  })
  return {
    ms: finish - t,
    steps: Array.sort(
      steps,
      Order.combine(
        Order.mapInput(Order.Number, (s: PathStep) => s.start),
        Order.mapInput(Order.String, (s: PathStep) => s.id)
      )
    )
  }
}

// ── V8 profiles over spans ────────────────────────────────────────────────────────────────────────────────────────────

interface CallFrame {
  readonly functionName: string
  readonly url: string
  readonly lineNumber: number
}

/**
 * A V8 CPU profile (`.cpuprofile`): the call tree's nodes, the node each sample was taken in and the times between
 * (µs). A profile that took no samples may leave `samples` and `timeDeltas` out.
 */
export interface CpuProfile {
  readonly nodes: ReadonlyArray<
    { readonly id: number; readonly callFrame: CallFrame; readonly children?: ReadonlyArray<number> }
  >
  readonly startTime: number
  readonly endTime: number
  readonly samples?: ReadonlyArray<number>
  readonly timeDeltas?: ReadonlyArray<number>
  /** `jsc` for one JavaScriptCore took (`./jsc.ts`). */
  readonly engine?: "jsc"
}

/** A span's CPU samples: how many, their time (ms), and the functions they were taken in, the most sampled first. */
export interface SpanSamples {
  readonly span: string
  readonly name: string
  readonly samples: number
  readonly ms: number
  readonly top: ReadonlyArray<{ readonly fn: string; readonly samples: number }>
}

/**
 * The key of a bundle's `meta` that holds the spans' clock (ms since the epoch) at the moment the run read both
 * clocks: the wall half of the clock anchor, which ties a CPU profile's times to the spans'.
 */
export const CLOCK_WALL_MS = "clock.wallMs"

/**
 * The key of a bundle's `meta` that holds the profiler's clock (µs) at the same moment: the clock a `.cpuprofile`'s
 * `startTime` and samples count in, V8's monotonic clock (`process.hrtime.bigint() / 1000n`).
 */
export const CLOCK_MONOTONIC_US = "clock.monotonicUs"

/**
 * What to add to a CPU profile's times (ms) to put them on the spans' clock, by the clock anchor a bundle's `meta`
 * holds (`CLOCK_WALL_MS` less `CLOCK_MONOTONIC_US` in ms); `undefined` when it holds no anchor, or half of one, or one
 * that is not a pair of finite numbers.
 */
export const clockOffsetMs = (meta: Observe.Attrs | undefined): number | undefined => {
  const wall = meta?.[CLOCK_WALL_MS]
  const monotonic = meta?.[CLOCK_MONOTONIC_US]
  return Predicate.isNumber(wall) && Predicate.isNumber(monotonic) && globalThis.Number.isFinite(wall) &&
      globalThis.Number.isFinite(monotonic)
    ? wall - monotonic / 1000
    : undefined
}

/** How many functions a span's samples name. */
const TOP_FUNCTIONS = 10

/**
 * A call frame as one name: the function (`(anonymous)` when it has none) and where, `file:line` (1-based), or the
 * file alone when V8 knows no line (a negative `lineNumber`).
 */
const frameOf = (frame: CallFrame): string => {
  const name = frame.functionName === "" ? "(anonymous)" : frame.functionName
  if (frame.url === "") return name
  const file = Array.last(String.split(frame.url, "/")).pipe(Option.getOrElse(() => frame.url))
  return frame.lineNumber < 0 ? `${name} ${file}` : `${name} ${file}:${frame.lineNumber + 1}`
}

/** A moment a profiler took: when (ms, on the spans' clock), and the function it was taken in. */
interface Moment {
  readonly at: number
  readonly fn: string
}

interface Sample extends Moment {
  readonly us: number
}

/**
 * The profile's samples, in time order: each at its time (ms, by `offsetMs`), lasting until the next one's (the last
 * until the profile's end). V8's deltas can be negative, so the times are put in order before the gaps are measured.
 */
const samplesOf = (profile: CpuProfile, offsetMs: number): ReadonlyArray<Sample> => {
  const fnOf = new Map(Array.map(profile.nodes, (node) => [node.id, frameOf(node.callFrame)] as const))
  const deltas = profile.timeDeltas ?? []
  const taken: Array<{ readonly time: number; readonly fn: string }> = []
  let time = profile.startTime
  Array.forEach(profile.samples ?? [], (id, i) => {
    time += deltas[i] ?? 0
    taken.push({ time, fn: fnOf.get(id) ?? "(unknown)" })
  })
  const inOrder = Array.sort(taken, Order.mapInput(Order.Number, (s: { readonly time: number }) => s.time))
  return Array.map(inOrder, (s, i): Sample => ({
    at: s.time / 1000 + offsetMs,
    us: Math.max(0, (inOrder[i + 1]?.time ?? profile.endTime) - s.time),
    fn: s.fn
  }))
}

/** Of the spans open, the innermost: the deepest, then the one begun last, then the first given. */
const innermost = (forest: Forest, open: ReadonlyArray<number>): number | undefined =>
  Array.reduce(open, undefined, (best: number | undefined, i) => {
    if (best === undefined) return i
    const d = (forest.depth[i] ?? 0) - (forest.depth[best] ?? 0)
    const s = (forest.spans[i]?.start ?? 0) - (forest.spans[best]?.start ?? 0)
    return d > 0 || (d === 0 && (s > 0 || (s === 0 && i < best))) ? i : best
  })

interface Tally {
  samples: number
  us: number
  readonly fns: Map<string, number>
}

/** When a profile began and ended, by its own clock (µs), and whose it is. */
interface Taken {
  readonly startTime: number
  readonly endTime: number
  readonly engine?: "jsc"
}

/**
 * Where a profile's times go on the spans' clock: the offset given, the bundle's anchor, or the earliest span's start.
 * The anchor is read by `process.hrtime`, which Bun counts from its own start and JSC's profiler does not: it is passed
 * over for a JSC profile it would put wholly before or after the spans.
 */
const offsetOf = (
  spans: ReadonlyArray<SpanData>,
  profile: Taken,
  options: StitchOptions | undefined
): number => {
  const given = options?.offsetMs
  if (given !== undefined && globalThis.Number.isFinite(given)) return given
  const anchored = clockOffsetMs(options?.meta)
  const earliest = Array.reduce(spans, Infinity, (least, s) => Math.min(least, s.start))
  const meets = (offset: number) =>
    profile.endTime / 1000 + offset >= earliest &&
    profile.startTime / 1000 + offset <= Array.reduce(spans, -Infinity, (most, s) => Math.max(most, endOf(s)))
  if (anchored !== undefined && (profile.engine !== "jsc" || meets(anchored))) return anchored
  return (globalThis.Number.isFinite(earliest) ? earliest : 0) - profile.startTime / 1000
}

/** How `stitchCpu` puts a profile on the spans' clock: an offset (ms), or the `meta` of the spans' bundle. */
export interface StitchOptions {
  readonly offsetMs?: number | undefined
  readonly meta?: Observe.Attrs | undefined
}

/** The rows of the spans that took samples, the most time first. */
const rowsOf = (spans: ReadonlyArray<SpanData>, tallies: ReadonlyMap<number, Tally>): ReadonlyArray<SpanSamples> => {
  const rows = Array.flatMap([...tallies], ([i, tally]): ReadonlyArray<SpanSamples> => {
    const span = spans[i]
    if (span === undefined) return []
    const top = Array.sort(
      Array.map([...tally.fns], ([fn, samples]) => ({ fn, samples })),
      Order.combine(
        Order.flip(Order.mapInput(Order.Number, (f: SpanSamples["top"][number]) => f.samples)),
        Order.mapInput(Order.String, (f: SpanSamples["top"][number]) => f.fn)
      )
    )
    return [{
      span: span.id,
      name: span.name,
      samples: tally.samples,
      ms: tally.us / 1000,
      top: Array.take(top, TOP_FUNCTIONS)
    }]
  })
  return Array.sort(
    rows,
    Order.combine(
      Order.flip(Order.mapInput(Order.Number, (r: SpanSamples) => r.ms)),
      Order.combine(
        Order.flip(Order.mapInput(Order.Number, (r: SpanSamples) => r.samples)),
        Order.mapInput(Order.String, (r: SpanSamples) => r.span)
      )
    )
  )
}

/** A sample's time (µs) in a span: until the next sample, or the span's end. */
const usIn = (sample: Sample, span: SpanData): number => Math.min(sample.us, (endOf(span) - sample.at) * 1000)

/**
 * Each moment, in time order, told with the innermost span open at it (`start ≤ t < end`), or with none outside every
 * span.
 */
const eachIn = <A extends Moment>(
  forest: Forest,
  moments: ReadonlyArray<A>,
  tell: (moment: A, span: number | undefined) => void
): void => {
  const { spans } = forest
  const order = Array.sort(
    Array.map(spans, (_, i) => i),
    Order.mapInput(Order.Number, (i: number) => spans[i]?.start ?? 0)
  )
  let open: ReadonlyArray<number> = []
  let next = 0
  for (const moment of moments) {
    const begun: Array<number> = []
    for (; next < order.length && (spans[order[next] ?? 0]?.start ?? Infinity) <= moment.at; next++) {
      begun.push(order[next] ?? 0)
    }
    open = Array.filter([...open, ...begun], (i) => {
      const s = spans[i]
      return s !== undefined && endOf(s) > moment.at
    })
    tell(moment, innermost(forest, open))
  }
}

/**
 * A CPU profile laid over the spans: each sample goes to the innermost span open at its time (`start ≤ t < end`), and
 * each span that took samples gets a row, the most time first. A sample lasts until the next, as V8 takes them, and
 * counts to its span only up to the span's end. The profile's clock is not the spans': an offset (ms) is added to its
 * times. It is `options.offsetMs` when given; else the clock anchor in `options.meta`, the spans' bundle's `meta`
 * (`CLOCK_WALL_MS` and `CLOCK_MONOTONIC_US`), when it holds one; else the offset that lines the profile's start up with
 * the earliest span's. Samples outside every span are left out, and a profile with no samples gives no rows.
 */
export const stitchCpu = (
  spans: ReadonlyArray<SpanData>,
  profile: CpuProfile,
  options?: StitchOptions
): ReadonlyArray<SpanSamples> => {
  const forest = forestOf(spans)
  const tallies = new Map<number, Tally>()
  eachIn(forest, samplesOf(profile, offsetOf(spans, profile, options)), (sample, at) => {
    const span = at === undefined ? undefined : spans[at]
    if (at === undefined || span === undefined) return
    const tally = tallies.get(at) ?? { samples: 0, us: 0, fns: new Map() }
    tally.samples++
    tally.us += usIn(sample, span)
    tally.fns.set(sample.fn, (tally.fns.get(sample.fn) ?? 0) + 1)
    tallies.set(at, tally)
  })
  return rowsOf(spans, tallies)
}

// ── Profiles as flame graphs of the spans ─────────────────────────────────────────────────────────────────────────────

/** The frame a profile's samples outside every span are under. */
export const OUTSIDE = "(outside spans)"

/** The names of a span and those above it, the outermost first. */
const stackOf = (forest: Forest, span: number): ReadonlyArray<string> => {
  const names: Array<string> = []
  for (let i: number | undefined = span; i !== undefined; i = forest.parent[i]) names.push(forest.spans[i]?.name ?? "")
  return Array.reverse(names)
}

/** Adds an amount sampled in `fn` under a stack of spans: to the whole of each frame above it, and to its own. */
const addTo = (root: Builder, stack: ReadonlyArray<string>, fn: string, amount: number): void => {
  let node = root
  node.total += amount
  node.count++
  for (const name of [...stack, fn]) {
    node = childOf(node, name)
    node.total += amount
    node.count++
  }
  node.self += amount
}

/**
 * A CPU profile as a flame graph of the spans (ms): each span's samples under its stack, the functions they were taken
 * in under it (`stitchCpu` says the same a row a span), and those outside every span under `OUTSIDE`. A node's `count`
 * is its samples.
 */
export const cpuFlame = (
  spans: ReadonlyArray<SpanData>,
  profile: CpuProfile,
  options?: StitchOptions
): FlameNode => {
  const forest = forestOf(spans)
  const root = builder("all")
  eachIn(forest, samplesOf(profile, offsetOf(spans, profile, options)), (sample, at) => {
    const span = at === undefined ? undefined : spans[at]
    if (at === undefined || span === undefined) addTo(root, [OUTSIDE], sample.fn, sample.us / 1000)
    else addTo(root, stackOf(forest, at), sample.fn, usIn(sample, span) / 1000)
  })
  return freeze(root)
}

/** The part of the library a function's file is of: `packages/layout/src/...`, or the package installed. */
const partAt = (url: string): string | undefined =>
  /(?:\/packages\/|@effect-diagram\/)([\w-]+)\/(?:src|dist)\//.exec(url)?.[1]

/** Whether a frame is a library module's own body: what runs under it loads the module, in no span's work. */
const isLoading = (frame: CallFrame): boolean =>
  frame.functionName === "" && frame.lineNumber === 0 && partAt(frame.url) !== undefined

/** A name to compare a function with a span by: its last part, in one case, with nothing but letters and digits. */
const plainName = (name: string): string =>
  String.toLowerCase(String.replace(
    Option.getOrElse(Array.last(String.split(name, /[/.\s]/)), () => name),
    /[^A-Za-z0-9]/g,
    ""
  ))

/**
 * The spans a frame of a stack goes under, from the flame graph's node its callers reached: the nearest below whose span
 * is named as the function is (`layout` is `effect-diagram/layout`'s), else the nearest of the part of the library the
 * function's file is of. None when it names none, so it stays with its callers.
 */
const reached = (
  from: FlameNode,
  frame: CallFrame
): { readonly node: FlameNode; readonly stack: ReadonlyArray<string> } | undefined => {
  const name = plainName(frame.functionName)
  const part = partAt(frame.url)
  let ofPart: { readonly node: FlameNode; readonly stack: ReadonlyArray<string> } | undefined
  // Breadth first, each node's children the biggest first: the nearest, then the one that took the most time.
  const queue: Array<{ readonly node: FlameNode; readonly stack: ReadonlyArray<string> }> = [{ node: from, stack: [] }]
  for (let q = 0; q < queue.length; q++) {
    const at = queue[q]
    if (at === undefined) break
    for (const node of at.node.children) {
      const found = { node, stack: [...at.stack, node.name] }
      if (frame.functionName === node.name || (name.length > 2 && name === plainName(node.name))) return found
      if (ofPart === undefined && part !== undefined && Observe.subsystemOf(node.name) === part) ofPart = found
      queue.push(found)
    }
  }
  return part !== undefined && Observe.subsystemOf(from.name) === part ? undefined : ofPart
}

/** An allocation profile over the spans: its flame graph (bytes), how many bytes went under a span, and by what. */
export interface StitchedAlloc {
  readonly root: FlameNode
  readonly bytes: number
  readonly attributed: number
  /** `time`: each allocation in the span open when it was made. `name`: by the functions on its stack. */
  readonly by: "time" | "name"
}

/**
 * A heap profile's allocations as a flame graph of the spans, in bytes: under each stack of spans the functions that
 * allocated, and what no span is found for under `OUTSIDE`. A node's `count` is the places sampled in it.
 *
 * Where the allocations have times (`HeapProfile.allocations`, a JSC profile's) each goes to the innermost span open at
 * its time, put on the spans' clock as `stitchCpu` puts a CPU profile's. V8's have none, so they go by name: each
 * stack's functions, from the outermost, step down the spans' own flame graph wherever one is named as a span is or is
 * of that span's part of the library (`reached`), and a module loading goes under none. That tells which kind of span
 * allocated and not which one of them, and of two stacks that fit it takes the nearest, then the one that took the
 * most time.
 */
export const stitchAlloc = (
  spans: ReadonlyArray<SpanData>,
  profile: HeapProfile,
  options?: StitchOptions
): StitchedAlloc => {
  const root = builder("all")
  const kept = { attributed: 0 }
  const add = (stack: ReadonlyArray<string>, frame: CallFrame, bytes: number) => {
    addTo(root, stack.length === 0 ? [OUTSIDE] : stack, frameOf(frame), bytes)
    if (stack.length > 0) kept.attributed += bytes
  }
  const { allocations } = profile
  if (allocations !== undefined && allocations.length > 0) {
    const forest = forestOf(spans)
    const times = Array.map(allocations, (a) => a.at)
    const offset = offsetOf(spans, {
      startTime: Array.reduce(times, Infinity, Math.min),
      endTime: Array.reduce(times, -Infinity, Math.max),
      ...(profile.engine === undefined ? {} : { engine: profile.engine })
    }, options)
    const moments = Array.sort(
      Array.map(allocations, (a) => ({ ...a, at: a.at / 1000 + offset, fn: "" })),
      Order.mapInput(Order.Number, (a: Moment) => a.at)
    )
    eachIn(forest, moments, (a, at) => add(at === undefined ? [] : stackOf(forest, at), a.callFrame, a.bytes))
    return { root: freeze(root), bytes: root.total, attributed: kept.attributed, by: "time" }
  }
  interface Step {
    readonly node: HeapNode
    readonly at: FlameNode
    readonly stack: ReadonlyArray<string>
    readonly loading: boolean
  }
  const walk: Array<Step> = [{ node: profile.head, at: flamegraph(spans), stack: [], loading: false }]
  for (let step = walk.pop(); step !== undefined; step = walk.pop()) {
    const loading = step.loading || isLoading(step.node.callFrame)
    const found = loading ? undefined : reached(step.at, step.node.callFrame)
    const at = found?.node ?? step.at
    const stack = found === undefined ? step.stack : [...step.stack, ...found.stack]
    if (step.node.selfSize > 0) add(stack, step.node.callFrame, step.node.selfSize)
    for (const node of step.node.children) walk.push({ node, at, stack, loading })
  }
  return { root: freeze(root), bytes: root.total, attributed: kept.attributed, by: "name" }
}

// ── A heap profile by function ────────────────────────────────────────────────────────────────────────────────────────

/** A V8 sampling heap profile (`.heapprofile`): its call tree, from the root; a JSC one's, with its allocations' times. */
export interface HeapProfile {
  readonly head: HeapNode
  readonly allocations?: ReadonlyArray<
    { readonly at: number; readonly bytes: number; readonly callFrame: CallFrame }
  >
  readonly engine?: "jsc"
}

/** A frame of a heap profile's call tree: the bytes sampled as allocated in it, and the frames it called. */
export interface HeapNode {
  readonly callFrame: CallFrame
  readonly selfSize: number
  readonly children: ReadonlyArray<HeapNode>
}

interface HeapRow {
  readonly fn: string
  readonly url: string
  selfBytes: number
  totalBytes: number
}

/**
 * A heap profile's top `n` (20) functions by the bytes allocated in them (`selfBytes`). `totalBytes` counts those
 * allocated in them or below them, each byte once however many times the function recurs on its stack (its outermost
 * call's subtree). The root frame (`(root)`) is not a function.
 */
export const heapTop = (
  profile: HeapProfile,
  n: number = 20
): ReadonlyArray<
  { readonly fn: string; readonly url: string; readonly selfBytes: number; readonly totalBytes: number }
> => {
  const rows = new Map<string, HeapRow>()
  const onStack = new Map<string, number>()
  interface Frame {
    readonly node: HeapNode
    readonly key: string
    readonly outermost: boolean
    next: number
    bytes: number
  }
  const enter = (node: HeapNode): Frame => {
    const frame = node.callFrame
    const key = `${frame.functionName}\u0000${frame.url}\u0000${frame.lineNumber}`
    const depth = onStack.get(key) ?? 0
    onStack.set(key, depth + 1)
    const row = rows.get(key) ??
      {
        fn: frame.functionName === "" ? "(anonymous)" : frame.functionName,
        url: frame.url,
        selfBytes: 0,
        totalBytes: 0
      }
    row.selfBytes += node.selfSize
    rows.set(key, row)
    return { node, key, outermost: depth === 0, next: 0, bytes: node.selfSize }
  }
  const stack: Array<Frame> = [enter(profile.head)]
  for (let top = stack[stack.length - 1]; top !== undefined; top = stack[stack.length - 1]) {
    const child = top.node.children[top.next]
    if (child !== undefined) {
      top.next++
      stack.push(enter(child))
      continue
    }
    stack.pop()
    onStack.set(top.key, (onStack.get(top.key) ?? 1) - 1)
    if (top.outermost) {
      const row = rows.get(top.key)
      if (row !== undefined) row.totalBytes += top.bytes
    }
    const up = stack[stack.length - 1]
    if (up !== undefined) up.bytes += top.bytes
  }
  const ranked = Array.sort(
    Array.filter([...rows.values()], (row) => row.fn !== "(root)"),
    Order.combine(
      Order.flip(Order.mapInput(Order.Number, (r: HeapRow) => r.selfBytes)),
      Order.combine(
        Order.flip(Order.mapInput(Order.Number, (r: HeapRow) => r.totalBytes)),
        Order.mapInput(Order.String, (r: HeapRow) => `${r.fn}\u0000${r.url}`)
      )
    )
  )
  return Array.map(Array.take(ranked, Math.max(0, n)), (r) => ({ ...r }))
}

// ── Differential flame graphs ─────────────────────────────────────────────────────────────────────────────────────────

const diffNode = (name: string, a: FlameNode | undefined, b: FlameNode | undefined): FlameNode => {
  const names: Array<string> = []
  const seen = new Set<string>()
  for (const child of [...(b?.children ?? []), ...(a?.children ?? [])]) {
    if (seen.has(child.name)) continue
    seen.add(child.name)
    names.push(child.name)
  }
  const find = (node: FlameNode | undefined, child: string) =>
    Option.getOrUndefined(Array.findFirst(node?.children ?? [], (c) => c.name === child))
  return {
    name,
    total: b?.total ?? 0,
    self: b?.self ?? 0,
    count: b?.count ?? 0,
    children: Array.sort(Array.map(names, (child) => diffNode(child, find(a, child), find(b, child))), byTotal),
    delta: (b?.total ?? 0) - (a?.total ?? 0)
  }
}

/**
 * Two flame graphs' difference over the union of their stacks: each node's `total`, `self` and `count` are `b`'s (0
 * where only `a` has the stack), and its `delta` is `b.total − a.total`, positive where `b` took longer.
 */
export const differential = (a: FlameNode, b: FlameNode): FlameNode => diffNode(b.name, a, b)

// ── SVG ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

const ROW = 18
const PAD = 10
const TITLE = 24
const CHAR = 7

/**
 * The characters XML 1.0 does not allow, which no escape can carry: the C0 controls but tab, line feed and carriage
 * return, U+FFFE and U+FFFF, and a surrogate not in a pair.
 */
// oxlint-disable-next-line no-control-regex
const NOT_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDFFF]/gu

/** Text as SVG holds it: the characters XML does not allow left out, and `&`, `<`, `>` and both quotes escaped. */
const escape = (text: string): string =>
  pipe(
    text,
    String.replace(NOT_XML, ""),
    String.replace(/&/g, "&amp;"),
    String.replace(/</g, "&lt;"),
    String.replace(/>/g, "&gt;"),
    String.replace(/"/g, "&quot;"),
    String.replace(/'/g, "&#39;")
  )

const fixed = (x: number): number => Number.round(x, 2)

/** A stable hash of a name (FNV-1a), for its colour. */
const hash = (name: string): number => {
  let h = 0x811c9dc5
  for (let i = 0; i < name.length; i++) {
    h = Math.imul(h ^ Option.getOrElse(String.charCodeAt(name, i), () => 0), 0x01000193) >>> 0
  }
  return h
}

/** A node's colour: warm, by its name; in a differential, red as `b` got slower and blue as it got faster. */
const colourOf = (node: FlameNode, differential: boolean, scale: number): string => {
  if (!differential) {
    const h = hash(node.name)
    return `hsl(${h % 50},${70 + (h >>> 8) % 25}%,${55 + (h >>> 16) % 15}%)`
  }
  const r = scale > 0 ? Number.clamp((node.delta ?? 0) / scale, { minimum: -1, maximum: 1 }) : 0
  const fade = Math.round(235 - 190 * Math.abs(r))
  return r > 0 ? `rgb(255,${fade},${fade})` : r < 0 ? `rgb(${fade},${fade},255)` : "rgb(235,235,235)"
}

interface Placed {
  readonly node: FlameNode
  readonly x: number
  readonly w: number
  readonly depth: number
}

/**
 * Every node wide enough to see, placed: the root across the width, each node's children side by side under it. A
 * child of no time (or less, which a hand-made graph can hold) takes no width and moves the next one along by none.
 */
const place = (root: FlameNode, width: number): ReadonlyArray<Placed> => {
  const placed: Array<Placed> = []
  const stack: Array<Placed> = [{ node: root, x: PAD, w: width - 2 * PAD, depth: 0 }]
  for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
    placed.push(at)
    const sum = Number.sumAll(Array.map(at.node.children, (c) => Math.max(0, c.total)))
    const span = Math.max(at.node.total, sum)
    if (span <= 0) continue
    let x = at.x
    for (const child of at.node.children) {
      if (child.total <= 0) continue
      const w = (at.w * child.total) / span
      if (w >= 0.1) stack.push({ node: child, x, w, depth: at.depth + 1 })
      x += w
    }
  }
  return placed
}

const BYTES = ["B", "kB", "MB", "GB"] as const

/** An amount as a tooltip prints it: milliseconds, or bytes in the unit that keeps it under a thousand. */
export const amountText = (value: number, unit: Unit = "ms"): string => {
  if (unit === "ms") return `${fixed(value)} ms`
  const size = Math.abs(value)
  const step = size < 1000 ? 0 : Math.min(BYTES.length - 1, Math.floor(Math.log10(size) / 3))
  return `${fixed(value / 1000 ** step)} ${BYTES[step]}`
}

/** A node's tooltip: its name, amount and share of the root's, its own, what it counts, and in a differential its change. */
const tooltip = (
  node: FlameNode,
  root: FlameNode,
  differential: boolean,
  unit: Unit,
  counts: string
): string => {
  const share = root.total > 0 ? ` (${fixed((node.total / root.total) * 100)}%)` : ""
  const delta = node.delta ?? 0
  const change = differential ? `, ${delta > 0 ? "+" : ""}${amountText(delta, unit)}` : ""
  return `${node.name}\n${amountText(node.total, unit)}${share}, self ${
    amountText(node.self, unit)
  }, ${node.count} ${counts}(s)${change}`
}

/** A node's label: its name, cut with `..` to the width it has, or none when fewer than three characters fit. */
const labelOf = (name: string, w: number): string => {
  const fits = Math.floor((w - 6) / CHAR)
  if (fits < 3) return ""
  return name.length <= fits ? name : `${String.slice(name, 0, fits - 2)}..`
}

/**
 * A flame graph as a self-contained SVG icicle (no scripts, no external assets): the root on top, each node's children
 * under it, widths by time, a `<title>` tooltip on each. Children that ran at once and sum past their parent share its
 * width. A differential colours each node red as `b` got slower and blue as it got faster, deepest at the greatest
 * change below the root (the root's is the sum of all of them, and would pale the rest). The `<svg>` is of class
 * `ed-flame` and its stylesheet is scoped to it, so an SVG put inline in a page styles nothing else there.
 */
export const flameSvg = (
  node: FlameNode,
  options?: {
    readonly width?: number
    readonly title?: string
    readonly differential?: boolean
    /** What the graph counts (`ms` unless given): how each tooltip prints it. */
    readonly unit?: Unit
    /** What a node's `count` counts (`span` unless given), as each tooltip names it. */
    readonly counts?: "span" | "sample"
  }
): string => {
  const width = Math.max(2 * PAD + 1, options?.width ?? 1200)
  const differential = options?.differential ?? false
  const placed = place(node, width)
  const rows = Array.reduce(placed, 0, (most, p) => Math.max(most, p.depth + 1))
  const head = options?.title === undefined ? 0 : TITLE
  const height = head + 2 * PAD + rows * ROW
  const below = Array.reduce(placed, 0, (most, p) => p.depth > 0 ? Math.max(most, Math.abs(p.node.delta ?? 0)) : most)
  const scale = below > 0 ? below : Math.abs(node.delta ?? 0)
  const bars = Array.map(placed, (p) => {
    const y = head + PAD + p.depth * ROW
    const label = labelOf(p.node.name, p.w)
    return `<g><title>${
      escape(tooltip(p.node, node, differential, options?.unit ?? "ms", options?.counts ?? "span"))
    }</title><rect x="${fixed(p.x)}" y="${y}" width="${fixed(p.w)}" height="${ROW - 1}" rx="2" fill="${
      colourOf(p.node, differential, scale)
    }"/>${label === "" ? "" : `<text x="${fixed(p.x + 3)}" y="${y + ROW - 5}">${escape(label)}</text>`}</g>`
  })
  const title = options?.title === undefined
    ? ""
    : `<text class="title" x="${width / 2}" y="${PAD + 12}" text-anchor="middle">${escape(options.title)}</text>`
  return Array.join([
    `<svg xmlns="http://www.w3.org/2000/svg" class="ed-flame" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    "<style>.ed-flame text{font:12px ui-monospace,Menlo,Consolas,monospace;fill:#111;pointer-events:none}" +
    ".ed-flame .title{font-size:15px;font-weight:600}.ed-flame rect{stroke:#fff;stroke-width:.5}</style>",
    `<rect width="${width}" height="${height}" fill="#fafafa" stroke="none"/>`,
    title,
    ...bars,
    "</svg>"
  ], "\n")
}
