/**
 * JavaScriptCore's profiles (Bun's, Safari's) read as V8's, so whatever reads a `.cpuprofile` reads them too
 * (`./profiles.ts`, `Flame.stitchCpu`). Four forms, each told by its fields:
 *
 * - what `bun:jsc`'s `samplingProfilerStackTraces()` gives (`{ interval, traces }`), and what its `profile()` gives
 *   around it (`{ functions, bytecodes, stackTraces }`);
 * - Web Inspector's samples (`{ stackTraces }`, or `{ samples: { stackTraces } }` as its protocol sends them);
 * - a recording Web Inspector exported (`{ recording: { sampleStackTraces } }`);
 * - Safari's older call tree (`{ rootNodes }`), which says how long each function ran and not when.
 *
 * A trace is a moment (seconds) and its stack, the innermost frame first. One that says the bytes allocated there
 * (`bytes` or `size`), as a host that samples allocations can write, makes an allocation profile in place of a CPU one.
 *
 * Three things differ from V8. JSC takes no sample while nothing runs, so a gap much longer than its interval is idle
 * time and not the last function's. A frame of `bun:jsc` says the line sampled and not the one its function begins at,
 * so a function is told by its code's hash (`location`), and put at the first line of it sampled. And its clock is the
 * machine's, from boot, which is not the one Bun's `process.hrtime` gives a bundle's clock anchor (`engine: "jsc"`).
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import type { Allocation, CpuProfile, HeapSampling } from "./v8.ts"

const Frame = Schema.Struct({
  name: Schema.String,
  line: Schema.optionalKey(Schema.Finite),
  /** `bun:jsc`'s name for the file, and Web Inspector's. */
  sourceURL: Schema.optionalKey(Schema.String),
  url: Schema.optionalKey(Schema.String),
  sourceID: Schema.optionalKey(Schema.Union([Schema.Finite, Schema.String])),
  /** `#<hash>:<tier>:<bytecode>`: the hash is the function's. */
  location: Schema.optionalKey(Schema.String)
})
type Frame = typeof Frame.Type

const Frames = Schema.Array(Frame)

/** One sample: when (seconds), its stack (`frames` in `bun:jsc`, `stackFrames` in Web Inspector), and bytes, if any. */
const Trace = Schema.Struct({
  timestamp: Schema.optionalKey(Schema.Finite),
  frames: Schema.optionalKey(Frames),
  stackFrames: Schema.optionalKey(Frames),
  bytes: Schema.optionalKey(Schema.Finite),
  size: Schema.optionalKey(Schema.Finite)
})

const Sampled = Schema.Struct({
  /** Seconds between samples. */
  interval: Schema.optionalKey(Schema.Finite),
  traces: Schema.Array(Trace),
  /** The files by id: one with no `url` is a script of no file. */
  sources: Schema.optionalKey(Schema.Array(Schema.Struct({
    sourceID: Schema.Union([Schema.Finite, Schema.String]),
    url: Schema.optionalKey(Schema.String)
  })))
})
type Sampled = typeof Sampled.Type

interface CallNode {
  readonly functionName: string
  readonly url?: string
  readonly lineNumber?: number
  readonly calls?: ReadonlyArray<{ readonly totalTime: number }>
  readonly callInfo?: { readonly totalTime: number }
  readonly children?: ReadonlyArray<CallNode>
}

/** Safari's older call tree: each function's calls, or their sum, in seconds, its callees' with them. */
const CallNode: Schema.Codec<CallNode> = Schema.Struct({
  functionName: Schema.String,
  url: Schema.optionalKey(Schema.String),
  lineNumber: Schema.optionalKey(Schema.Finite),
  calls: Schema.optionalKey(Schema.Array(Schema.Struct({ totalTime: Schema.Finite }))),
  callInfo: Schema.optionalKey(Schema.Struct({ totalTime: Schema.Finite })),
  children: Schema.optionalKey(Schema.Array(Schema.suspend((): Schema.Codec<CallNode> => CallNode)))
})

const asSampled = Schema.decodeUnknownEffect(Sampled)
const asTree = Schema.decodeUnknownEffect(Schema.Struct({ rootNodes: Schema.Array(CallNode) }))

/** The samples a JSC profile holds, in whichever of its forms, as `bun:jsc`'s own: none when it is no such form. */
const sampledIn = (json: unknown): unknown => {
  if (!Predicate.isObject(json)) return undefined
  if (Predicate.hasProperty(json, "traces")) return json
  for (const key of ["stackTraces", "sampleStackTraces"] as const) {
    if (!Predicate.hasProperty(json, key)) continue
    const held = json[key]
    return Array.isArray(held) ? { traces: held } : held
  }
  const inner = Predicate.hasProperty(json, "samples")
    ? json.samples
    : Predicate.hasProperty(json, "recording")
    ? json.recording
    : undefined
  return Array.isArray(inner) ? { traces: inner } : sampledIn(inner)
}

/** Whether a profile's JSON is JSC's: V8's CPU profile has `nodes`, and samples that are their ids. */
export const isJsc = (json: unknown): boolean =>
  !Predicate.hasProperty(json, "nodes") && (Predicate.hasProperty(json, "rootNodes") || sampledIn(json) !== undefined)

// ── Frames as V8's ────────────────────────────────────────────────────────────────────────────────────────────────────

/** What JSC writes for a line there is none of. */
const NO_LINE = 0xffffffff

type CallFrame = CpuProfile["nodes"][number]["callFrame"]

/** Each frame as V8's call frame: one object for each function, at the first of its lines sampled. */
const framesOf = (sampled: Sampled): (frame: Frame) => CallFrame => {
  const urls = new Map(Array.map(sampled.sources ?? [], (s) => [`${s.sourceID}`, s.url] as const))
  const urlOf = (frame: Frame) => frame.sourceURL ?? frame.url ?? urls.get(`${frame.sourceID ?? ""}`) ?? ""
  const lineOf = (frame: Frame) => frame.line === undefined || frame.line === NO_LINE ? Infinity : frame.line
  // `#<nil>` is a host function's: it has no code, and its name is all there is.
  const hashOf = (frame: Frame) => /^#([^<:]+):/.exec(frame.location ?? "")?.[1]
  const keyOf = (frame: Frame) => `${frame.name}\n${urlOf(frame)}\n${hashOf(frame) ?? lineOf(frame)}`
  const first = new Map<string, number>()
  for (const trace of sampled.traces) {
    for (const frame of trace.frames ?? trace.stackFrames ?? []) {
      const key = keyOf(frame)
      first.set(key, Math.min(first.get(key) ?? Infinity, lineOf(frame)))
    }
  }
  const made = new Map<string, CallFrame>()
  return (frame) => {
    const key = keyOf(frame)
    const known = made.get(key)
    if (known !== undefined) return known
    const line = first.get(key) ?? Infinity
    // V8 counts lines from 0, and says -1 for none.
    const callFrame = { functionName: frame.name, url: urlOf(frame), lineNumber: line === Infinity ? -1 : line - 1 }
    made.set(key, callFrame)
    return callFrame
  }
}

/** A call tree grown a stack at a time, each node one function under one stack. */
interface Node {
  readonly id: number
  readonly callFrame: CallFrame
  readonly children: Map<CallFrame, Node>
  hits: number
  bytes: number
}

const treeOf = () => {
  const nodes: Array<Node> = []
  const add = (callFrame: CallFrame): Node => {
    const node = { id: nodes.length + 1, callFrame, children: new Map(), hits: 0, bytes: 0 }
    nodes.push(node)
    return node
  }
  const root = add({ functionName: "(root)", url: "", lineNumber: -1 })
  /** The node of a stack, its outermost frame first. */
  const at = (stack: ReadonlyArray<CallFrame>): Node => {
    let node = root
    for (const callFrame of stack) {
      const known = node.children.get(callFrame)
      const next = known ?? add(callFrame)
      if (known === undefined) node.children.set(callFrame, next)
      node = next
    }
    return node
  }
  return { nodes, root, at }
}

// ── Samples ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The seconds between samples where a profile does not say (JSC's own default). */
const INTERVAL = 0.001

/** A gap this many intervals long is time nothing ran in. */
const IDLE = 5

const IDLE_FRAME: CallFrame = { functionName: "(idle)", url: "", lineNumber: -1 }

const MICROS = 1_000_000

/** A trace's time, and its stack from the outermost frame in. */
interface Taken {
  readonly at: number | undefined
  readonly stack: ReadonlyArray<CallFrame>
  readonly bytes: number | undefined
}

const takenOf = (sampled: Sampled): ReadonlyArray<Taken> => {
  const frameOf = framesOf(sampled)
  return Array.map(sampled.traces, (trace) => ({
    at: trace.timestamp,
    stack: Array.map(Array.reverse(trace.frames ?? trace.stackFrames ?? []), frameOf),
    bytes: trace.bytes ?? trace.size
  }))
}

/** How long the samples usually are apart: what the profile says, else the middle gap, else JSC's own. */
const intervalOf = (said: number | undefined, times: ReadonlyArray<number>): number => {
  if (said !== undefined && said > 0) return said
  const gaps = Array.sort(
    Array.filter(Array.map(Array.drop(times, 1), (t, i) => t - (times[i] ?? t)), (gap) => gap > 0),
    Order.Number
  )
  return gaps[Math.floor(gaps.length / 2)] ?? INTERVAL
}

/** Samples of where the time went, as a V8 CPU profile: times in µs, idle time under its own frame. */
const cpuOf = (sampled: Sampled, taken: ReadonlyArray<Taken>): CpuProfile => {
  const spaced = sampled.interval !== undefined && sampled.interval > 0 ? sampled.interval : INTERVAL
  const ordered = Array.sort(
    Array.map(taken, (t, i) => ({ stack: t.stack, at: t.at ?? i * spaced })),
    Order.mapInput(Order.Number, (t: { readonly at: number }) => t.at)
  )
  const interval = intervalOf(sampled.interval, Array.map(ordered, (t) => t.at))
  const tree = treeOf()
  const samples: Array<number> = []
  const times: Array<number> = []
  const take = (stack: ReadonlyArray<CallFrame>, at: number) => {
    const node = tree.at(stack)
    node.hits += 1
    samples.push(node.id)
    times.push(at * MICROS)
  }
  Array.forEach(ordered, ({ at, stack }, i) => {
    take(stack, at)
    const next = ordered[i + 1]?.at
    if (next !== undefined && next - at > IDLE * interval) take([IDLE_FRAME], at + interval)
  })
  const startTime = times[0] ?? 0
  return {
    nodes: Array.map(tree.nodes, (node) => ({
      id: node.id,
      callFrame: node.callFrame,
      hitCount: node.hits,
      children: Array.map([...node.children.values()], (child) => child.id)
    })),
    startTime,
    endTime: (times[times.length - 1] ?? 0) + (times.length === 0 ? 0 : interval * MICROS),
    samples,
    timeDeltas: Array.map(times, (t, i) => t - (times[i - 1] ?? startTime)),
    engine: "jsc"
  }
}

/** Samples of what was allocated, as V8's sampling heap profile, with each allocation's time where the traces say it. */
const heapOf = (taken: ReadonlyArray<Taken>): HeapSampling => {
  const tree = treeOf()
  const allocations: Array<Allocation> = []
  for (const { at, bytes = 0, stack } of taken) {
    tree.at(stack).bytes += bytes
    const callFrame = stack[stack.length - 1]
    if (at !== undefined && callFrame !== undefined) allocations.push({ at: at * MICROS, bytes, callFrame })
  }
  type Head = HeapSampling["head"]
  const grown = (node: Node): Head => ({
    callFrame: node.callFrame,
    selfSize: node.bytes,
    children: Array.map([...node.children.values()], grown)
  })
  return { head: grown(tree.root), ...(allocations.length === taken.length ? { allocations } : {}), engine: "jsc" }
}

/**
 * Safari's older call tree as a CPU profile of no samples: each function's own milliseconds as its hits, as a profile
 * with no times counts them. It says how long and not when, so nothing lays it over spans.
 */
const cpuOfTree = (roots: ReadonlyArray<CallNode>): CpuProfile => {
  const tree = treeOf()
  const nodes: Array<CpuProfile["nodes"][number]> = []
  const totalOf = (node: CallNode): number =>
    node.callInfo?.totalTime ?? Number.sumAll(Array.map(node.calls ?? [], (call) => call.totalTime))
  let ids = tree.root.id
  const add = (node: CallNode): number => {
    const id = ++ids
    const callees = node.children ?? []
    const own = totalOf(node) - Number.sumAll(Array.map(callees, totalOf))
    const children = Array.map(callees, add)
    nodes.push({
      id,
      callFrame: { functionName: node.functionName, url: node.url ?? "", lineNumber: (node.lineNumber ?? 0) - 1 },
      hitCount: Math.max(0, own * 1000),
      children
    })
    return id
  }
  const children = Array.map(roots, add)
  const total = Number.sumAll(Array.map(roots, totalOf)) * MICROS
  return {
    nodes: [{ id: tree.root.id, callFrame: tree.root.callFrame, children }, ...nodes],
    startTime: 0,
    endTime: total,
    engine: "jsc"
  }
}

/** A JSC profile's JSON as V8's: a CPU profile, or an allocation profile where its traces say bytes. */
export const decodeJsc = (json: unknown): Effect.Effect<CpuProfile | HeapSampling, Schema.SchemaError> =>
  Predicate.hasProperty(json, "rootNodes")
    ? Effect.map(asTree(json), ({ rootNodes }) => cpuOfTree(rootNodes))
    : Effect.map(asSampled(sampledIn(json)), (sampled) => {
      const taken = takenOf(sampled)
      return Array.some(taken, (t) => t.bytes !== undefined) ? heapOf(taken) : cpuOf(sampled, taken)
    })
