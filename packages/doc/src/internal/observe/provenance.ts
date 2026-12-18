/**
 * Reading what a sink kept: why a mark is where it is and looks as it does (`slice`), how each pass moved the boxes
 * (`passFrames`, `geometryDiff`), which look rules and caches did the work (`matchStats`), which scopes never closed
 * (`openScopes`), and whether a trace says what a test expects of it (`assertTrace`). Pure functions over entries, so a
 * browser, a test and the dev tools all read a recording the same way.
 *
 * The slice is a backward walk over a causal graph (`effect/Graph`) made from the entries: a model part is drawn as
 * marks, a fitting rung lays out the passes after it, an engine's rounds converge to the pass they end in, a pass
 * places its boxes, a look rule styles the marks it matched, a detour routes its line, and a draw holds all of its
 * own. From the mark asked about, the walk follows every edge back to the draw and the model's parts.
 */
import * as Array from "effect/Array"
import * as Graph from "effect/Graph"
import * as JsonPointer from "effect/JsonPointer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { type Attrs, Box, type Entry, type Event, type Tag } from "./types.ts"

// ── The causal slice ──────────────────────────────────────────────────────────────────────────────────────────────────

/** What a node of the causal graph is. */
export const StepKind = /*#__PURE__*/ Schema.Literals([
  "mark",
  "part",
  "rule",
  "fit",
  "pass",
  "engine",
  "detour",
  "cache",
  "draw"
])
export type StepKind = typeof StepKind.Type

/** One cause in a slice: what it is, its label, the entry it came from, how many edges from the target, and its facts. */
export const Step = /*#__PURE__*/ Schema.Struct({
  node: Schema.Int,
  kind: StepKind,
  label: Schema.String,
  seq: /*#__PURE__*/ Schema.optionalKey(Schema.Int),
  depth: Schema.Int,
  detail: /*#__PURE__*/ Schema.Record(
    Schema.String,
    /*#__PURE__*/ Schema.Union([Schema.String, Schema.Finite, Schema.Boolean])
  )
})
export type Step = typeof Step.Type

/** An edge of a slice: from a cause to what it caused, and why. */
export const SliceEdge = /*#__PURE__*/ Schema.Struct({ from: Schema.Int, to: Schema.Int, why: Schema.String })
export type SliceEdge = typeof SliceEdge.Type

/**
 * A mark's or a part's causes: every step back from it, the nearest first, the edges between them, and the slice as a
 * Mermaid flowchart. `found` is false when no entry names the target.
 */
export const CausalSlice = /*#__PURE__*/ Schema.Struct({
  target: Schema.String,
  found: Schema.Boolean,
  steps: /*#__PURE__*/ Schema.Array(Step),
  edges: /*#__PURE__*/ Schema.Array(SliceEdge),
  more: Schema.Int,
  mermaid: Schema.String
})
export type CausalSlice = typeof CausalSlice.Type

interface Node {
  readonly key: string
  readonly kind: StepKind
  readonly label: string
  readonly seq: number | undefined
  readonly detail: Attrs
}

/**
 * The causal graph being made: its nodes by key, so a mark named twice is one node; why each edge is there, each
 * reason once; and each part's node by the text that named it, so a part named again is not read again.
 */
interface Building {
  readonly graph: Graph.MutableDirectedGraph<Node, string>
  readonly byKey: Map<string, Graph.NodeIndex>
  readonly whys: Map<string, Set<string>>
  readonly parts: Map<string, Graph.NodeIndex>
}

const nodeOf = (b: Building, node: Node): Graph.NodeIndex => {
  const known = b.byKey.get(node.key)
  if (known !== undefined) return known
  const made = Graph.addNode(b.graph, node)
  b.byKey.set(node.key, made)
  return made
}

const edgeKey = (from: Graph.NodeIndex, to: Graph.NodeIndex): string => `${from}>${to}`

/** An edge from a cause to what it caused, once: each other reason for the same pair is kept beside the first, once. */
const edge = (b: Building, from: Graph.NodeIndex, to: Graph.NodeIndex, why: string): void => {
  if (from === to) return
  const key = edgeKey(from, to)
  const known = b.whys.get(key)
  if (known === undefined) {
    Graph.addEdge(b.graph, from, to, why)
    b.whys.set(key, new Set([why]))
  } else {
    known.add(why)
  }
}

// ── Parts, as JSON Pointers ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * A part key's tokens: its collection, and its id, all after the first `/` as the model keys it (`nodes/a/b` is
 * `nodes` and `a/b`). A mark's `part` is a part key; one with no `/` is one token.
 */
const keyTokens = (key: string): ReadonlyArray<string> =>
  key === "" ? [] : Option.match(String.indexOf(key, "/"), {
    onNone: () => [key],
    onSome: (slash) => [String.slice(key, 0, slash), String.slice(key, slash + 1)]
  })

/** A JSON Pointer's tokens, each unescaped as RFC 6901 has it: `/nodes/a~1b/label` is `nodes`, `a/b` and `label`. */
const pointerTokens = (pointer: string): ReadonlyArray<string> =>
  Array.map(String.split(String.slice(pointer, 1), "/"), JsonPointer.unescapeToken)

/** The tokens a text names a part by: a JSON Pointer's (`/nodes/a`), else a part key's (`nodes/a`). */
const tokensOf = (text: string): ReadonlyArray<string> =>
  String.startsWith(text, "/") ? pointerTokens(text) : keyTokens(text)

/** Tokens as a JSON Pointer, each escaped as RFC 6901 has it: `nodes`, `a/b` is `/nodes/a~1b`. */
const pointerOf = (tokens: ReadonlyArray<string>): string =>
  Array.join(Array.map(tokens, (token) => `/${JsonPointer.escapeToken(token)}`), "")

/** A part's node key: `part:` and its JSON Pointer, each token escaped, so a part has one key however it is named. */
const partKey = (pointer: string): string => `part:${pointer}`

/**
 * A part's node, by a JSON Pointer or a part key, and the parts that hold it (`/nodes/api/label` is in `/nodes/api`,
 * in `/nodes`), each holding the next.
 */
const partOf = (b: Building, text: string): Graph.NodeIndex => {
  const known = b.parts.get(text)
  if (known !== undefined) return known
  let up: Graph.NodeIndex | undefined
  let at = ""
  for (const token of tokensOf(text)) {
    at = `${at}/${JsonPointer.escapeToken(token)}`
    const here = nodeOf(b, { key: partKey(at), kind: "part", label: at, seq: undefined, detail: {} })
    if (up !== undefined) edge(b, up, here, "holds")
    up = here
  }
  const made = up ?? nodeOf(b, { key: partKey(""), kind: "part", label: "/", seq: undefined, detail: {} })
  b.parts.set(text, made)
  return made
}

const markOf = (b: Building, id: string): Graph.NodeIndex =>
  nodeOf(b, { key: `mark:${id}`, kind: "mark", label: id, seq: undefined, detail: {} })

/** An entry's own node: one per entry, keyed by its sequence number. */
const entryNode = (b: Building, entry: Entry, kind: StepKind, label: string, detail: Attrs): Graph.NodeIndex =>
  nodeOf(b, { key: `${kind}:${entry.seq}`, kind, label, seq: entry.seq, detail })

/**
 * What the graph builder carries from one entry to the next within one span, a draw's own: concurrent draws sharing a
 * sink each keep their own, and a draw's wide event ends it.
 */
interface Scope {
  /** The last pass of each stage, which the next one of that stage refines. */
  readonly lastPass: Map<string, Graph.NodeIndex>
  /** The engines' last rounds since the last pass, which converge to the next. */
  readonly engines: Map<string, Graph.NodeIndex>
  /** The passes since the last rung: `Fit` says a rung once it has laid it out, so they are the next rung's layout. */
  pending: Array<Graph.NodeIndex>
  /** The passes each rung of the ladder laid out, by rung, for a rung said again (`chosen` after `fits`). */
  readonly laid: Map<number, ReadonlyArray<Graph.NodeIndex>>
  /** The rung chosen, while the next pass is not the next ladder's: the draw's own passes come from its drawing. */
  chosen: Graph.NodeIndex | undefined
  /** The span's draw-level members (its rungs and passes), for the draw that ends it. */
  readonly members: Array<Graph.NodeIndex>
}

/** Each span's scope, by span (`""` for the entries of none). */
type Walk = Map<string, Scope>

const scopeOf = (walk: Walk, entry: Entry): Scope => {
  const key = entry.span ?? ""
  const known = walk.get(key)
  if (known !== undefined) return known
  const made: Scope = {
    lastPass: new Map(),
    engines: new Map(),
    pending: [],
    laid: new Map(),
    chosen: undefined,
    members: []
  }
  walk.set(key, made)
  return made
}

/** A draw's own passes (`draw/pass`, `draw/paint`): the fitted scene and the painted one, after the fitting is done. */
const DRAWN = "draw/"

/** The passes no rung claimed since the chosen one: laid out from its drawing. */
const settle = (b: Building, scope: Scope): void => {
  if (scope.chosen === undefined || scope.pending.length === 0) return
  for (const pass of scope.pending) edge(b, scope.chosen, pass, "laid out")
  scope.pending = []
}

const addPass = (b: Building, scope: Scope, entry: Entry, e: Case<"PassSnapshot">): void => {
  const pass = entryNode(b, entry, "pass", `${e.stage} #${e.pass}`, {
    stage: e.stage,
    pass: e.pass,
    boxes: e.boxes.length
  })
  scope.members.push(pass)
  const before = scope.lastPass.get(e.stage)
  if (before !== undefined) edge(b, before, pass, "refined by")
  scope.lastPass.set(e.stage, pass)
  scope.pending.push(pass)
  if (String.startsWith(e.stage, DRAWN)) settle(b, scope)
  for (const engine of scope.engines.values()) edge(b, engine, pass, "converged to")
  scope.engines.clear()
  for (const box of e.boxes) {
    const mark = markOf(b, box.id)
    edge(b, pass, mark, `placed at ${round(box.x)},${round(box.y)} ${round(box.w)}x${round(box.h)}`)
    if (box.part !== undefined) edge(b, partOf(b, box.part), mark, "drawn as")
  }
}

const round = (n: number): number => Number.round(n, 1)

type Case<T extends Tag> = Extract<Event, { readonly _tag: T }>

/**
 * A fitting rung, said once it is laid out (`Fit`): it laid out the passes since the last rung, or, said again with
 * none since (`chosen` after `fits`), the passes it laid out then. A rung after the chosen one starts the next ladder.
 */
const addRung = (b: Building, scope: Scope, entry: Entry, e: Case<"FitRung">): void => {
  const fit = entryNode(b, entry, "fit", `rung ${e.rung} ${e.form} @${round(e.width)} ${e.outcome}`, {
    form: e.form,
    width: e.width,
    outcome: e.outcome,
    ...(e.scale === undefined ? {} : { scale: e.scale }),
    ...(e.patch === undefined ? {} : { patch: Array.join(Array.map(e.patch, (op) => `${op.op} ${op.path}`), "; ") })
  })
  scope.members.push(fit)
  if (scope.chosen !== undefined) scope.laid.clear()
  if (scope.pending.length > 0) {
    scope.laid.set(e.rung, scope.pending)
    scope.pending = []
  }
  for (const pass of scope.laid.get(e.rung) ?? []) edge(b, fit, pass, "laid out")
  scope.chosen = e.outcome === "chosen" ? fit : undefined
  for (const op of e.patch ?? []) edge(b, fit, partOf(b, op.path), `restated (${op.op})`)
}

const addRound = (b: Building, scope: Scope, entry: Entry, e: Case<"EngineRound">): void => {
  const key = `${e.engine}/${e.phase}`
  const engine = entryNode(b, entry, "engine", `${key} round ${e.round} = ${round(e.value)}`, {
    engine: e.engine,
    phase: e.phase,
    round: e.round,
    value: e.value
  })
  const before = scope.engines.get(key)
  if (before !== undefined) edge(b, before, engine, "next round")
  scope.engines.set(key, engine)
}

const addRule = (b: Building, e: Case<"RuleEval">): void => {
  if (e.outcome === "missed") return
  const rule = nodeOf(b, { key: `rule:${e.rule}`, kind: "rule", label: e.rule, seq: undefined, detail: {} })
  edge(b, rule, markOf(b, e.target), `${e.property} ${e.outcome}${e.by === undefined ? "" : ` by ${e.by}`}`)
}

const addDetour = (b: Building, entry: Entry, e: Case<"DetourStep">): void => {
  const detour = entryNode(b, entry, "detour", `detour ${e.edge}: ${e.tries} tries`, {
    tries: e.tries,
    exhausted: e.exhausted,
    obstacles: e.obstacles
  })
  edge(b, detour, markOf(b, e.edge), e.exhausted ? "routed (tries ran out)" : "routed")
}

const addCache = (b: Building, entry: Entry, e: Case<"CacheOp">): void => {
  if (e.key === undefined) return
  const cache = entryNode(b, entry, "cache", `${e.cache} ${e.op}`, { cache: e.cache, op: e.op })
  edge(b, cache, markOf(b, e.key), e.op === "hit" || e.op === "clone" ? "reused" : e.op)
}

/** A draw's wide event ends its span's scope: it holds the rungs and passes the span held, and the next starts afresh. */
const addDraw = (b: Building, walk: Walk, entry: Entry, e: Case<"WideEvent">): void => {
  if (e.unit !== "draw") return
  const draw = entryNode(b, entry, "draw", `draw ${globalThis.String(e.fields["type"] ?? "")}`, e.fields)
  const key = entry.span ?? ""
  const scope = walk.get(key)
  if (scope === undefined) return
  settle(b, scope)
  for (const member of scope.members) edge(b, draw, member, "drew")
  walk.delete(key)
}

/** Adds one entry's nodes and edges. */
const addEntry = (b: Building, walk: Walk, entry: Entry): void => {
  const e = entry.event
  switch (e._tag) {
    case "PassSnapshot":
      return addPass(b, scopeOf(walk, entry), entry, e)
    case "FitRung":
      return addRung(b, scopeOf(walk, entry), entry, e)
    case "EngineRound":
      return addRound(b, scopeOf(walk, entry), entry, e)
    case "RuleEval":
      return addRule(b, e)
    case "DetourStep":
      return addDetour(b, entry, e)
    case "CacheOp":
      return addCache(b, entry, e)
    case "WideEvent":
      return addDraw(b, walk, entry, e)
    default:
      return
  }
}

/** A recording's causal graph: the graph, its nodes by key, and why each edge is there. */
interface Built {
  readonly graph: Graph.DirectedGraph<Node, string>
  readonly byKey: ReadonlyMap<string, Graph.NodeIndex>
  readonly whys: ReadonlyMap<string, ReadonlySet<string>>
}

/** The causal graph of a recording; the passes of a draw the recording holds no end of are its chosen rung's too. */
const causalGraph = (entries: ReadonlyArray<Entry>): Built => {
  const byKey = new Map<string, Graph.NodeIndex>()
  const whys = new Map<string, Set<string>>()
  const walk: Walk = new Map()
  const graph = Graph.directed<Node, string>((mutable) => {
    const b: Building = { graph: mutable, byKey, whys, parts: new Map() }
    for (const entry of entries) addEntry(b, walk, entry)
    for (const scope of walk.values()) settle(b, scope)
    return undefined
  })
  return { graph, byKey, whys }
}

/**
 * Where a slice starts: the mark of that id, and the part it names, as a JSON Pointer (`/nodes/a`, its tokens unescaped
 * as RFC 6901 has them) or as a part key (`nodes/a`), with the marks the part is drawn as. So `nodes/a` and `/nodes/a`
 * start alike from a node's part and its marks.
 */
const startsOf = (built: Built, target: string): ReadonlyArray<Graph.NodeIndex> => {
  const starts: Array<Graph.NodeIndex> = []
  const add = (index: Graph.NodeIndex | undefined) => {
    if (index !== undefined && !Array.contains(starts, index)) starts.push(index)
  }
  add(built.byKey.get(`mark:${target}`))
  const part = built.byKey.get(partKey(pointerOf(tokensOf(target))))
  if (part === undefined) return starts
  add(part)
  for (const next of Graph.neighborsDirected(built.graph, part, "outgoing")) {
    if (Option.exists(Graph.getNode(built.graph, next), (node) => node.kind === "mark")) add(next)
  }
  return starts
}

/** The most steps a slice shows: the rest are counted (`more`). */
export const SLICE_STEPS = 200

/** A node's name in Mermaid. */
const mermaidId = (index: number): string => `n${index}`

/**
 * A label as Mermaid quotes it: a double quote as a single one, a bar as its entity (`#124;`, so it cannot end an edge's
 * label), and line breaks as spaces (a Mermaid statement is one line).
 */
const quoted = (label: string): string =>
  `"${String.replace(String.replace(String.replace(label, /"/g, "'"), /\|/g, "#124;"), /[\r\n]+/g, " ")}"`

/** The causes of `starts`, breadth first against the edges: each node once, at its fewest edges from a start. */
const causesOf = (
  graph: Graph.DirectedGraph<Node, string>,
  starts: ReadonlyArray<Graph.NodeIndex>
): { readonly queue: ReadonlyArray<Graph.NodeIndex>; readonly depth: ReadonlyMap<Graph.NodeIndex, number> } => {
  const depth = new Map<Graph.NodeIndex, number>(Array.map(starts, (s) => [s, 0] as const))
  const queue = [...starts]
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]
    if (at === undefined) continue
    const here = depth.get(at) ?? 0
    for (const cause of Graph.neighborsDirected(graph, at, "incoming")) {
      if (depth.has(cause)) continue
      depth.set(cause, here + 1)
      queue.push(cause)
    }
  }
  return { queue, depth }
}

const sliceOf = (built: Built, target: string, limit: number): CausalSlice => {
  const { graph, whys } = built
  const starts = startsOf(built, target)
  if (starts.length === 0) return { target, found: false, steps: [], edges: [], more: 0, mermaid: "flowchart RL" }
  const { depth, queue } = causesOf(graph, starts)
  const kept = Array.take(queue, Math.max(1, limit))
  const inSlice = new Set(kept)
  const steps = Array.flatMap(kept, (index): ReadonlyArray<Step> =>
    Option.match(Graph.getNode(graph, index), {
      onNone: () => [],
      onSome: (node) => [{
        node: index,
        kind: node.kind,
        label: node.label,
        ...(node.seq === undefined ? {} : { seq: node.seq }),
        depth: depth.get(index) ?? 0,
        detail: node.detail
      }]
    }))
  const edges: Array<SliceEdge> = []
  for (const index of kept) {
    for (const cause of Graph.neighborsDirected(graph, index, "incoming")) {
      if (!inSlice.has(cause)) continue
      edges.push({ from: cause, to: index, why: Array.join(whys.get(edgeKey(cause, index)) ?? [], "; ") })
    }
  }
  const mermaid = Array.join(
    [
      "flowchart RL",
      ...Array.map(steps, (s) => `  ${mermaidId(s.node)}[${quoted(`${s.kind}: ${s.label}`)}]`),
      ...Array.map(edges, (e) => `  ${mermaidId(e.from)} -->|${quoted(e.why)}| ${mermaidId(e.to)}`)
    ],
    "\n"
  )
  return { target, found: true, steps, edges, more: queue.length - kept.length, mermaid }
}

/**
 * A recording's causal graph, made once (`causalIndex`), to slice as many targets from as asked (`slice`), each
 * without making the graph again: what a report that slices every mark it lists slices from.
 */
export class CausalIndex {
  private readonly built: Built
  constructor(entries: ReadonlyArray<Entry>) {
    this.built = causalGraph(entries)
  }
  /** Every cause of `target` the recording holds, as `slice` gives them. */
  slice(target: string, limit: number = SLICE_STEPS): CausalSlice {
    return sliceOf(this.built, target, limit)
  }
}

/**
 * A recording's causal graph, made once: hand it to `slice` in place of the entries to slice many targets from one
 * recording, the graph made once for all of them (`Observe.slice(index, id)` for each mark a report lists).
 */
export const causalIndex = (entries: ReadonlyArray<Entry>): CausalIndex => new CausalIndex(entries)

/**
 * Every cause of `target` (a mark's id, or a part as a JSON Pointer or a part key) the recording holds, back to the
 * draw and the model: a breadth-first walk against the causal graph's edges, the nearest causes first, at most `limit`
 * steps (`SLICE_STEPS`). A part's slice starts from the part and the marks it is drawn as, so `/nodes/a` and
 * `nodes/a` both reach a node's marks, passes, rules, rungs and draw. `from` is the recording's entries, or its
 * graph made once (`causalIndex`) when slicing many targets.
 */
export const slice = (
  from: ReadonlyArray<Entry> | CausalIndex,
  target: string,
  limit: number = SLICE_STEPS
): CausalSlice => (from instanceof CausalIndex ? from : new CausalIndex(from)).slice(target, limit)

// ── Geometry, pass by pass ────────────────────────────────────────────────────────────────────────────────────────────

/** A box's move from one pass to the next. */
export const Moved = /*#__PURE__*/ Schema.Struct({
  id: Schema.String,
  dx: Schema.Finite,
  dy: Schema.Finite,
  dw: Schema.Finite,
  dh: Schema.Finite
})
export type Moved = typeof Moved.Type

/** How a pass's boxes differ from the last's: those moved or resized, added and removed, and the JSON Patch between. */
export const GeometryDiff = /*#__PURE__*/ Schema.Struct({
  moved: /*#__PURE__*/ Schema.Array(Moved),
  added: /*#__PURE__*/ Schema.Array(Schema.String),
  removed: /*#__PURE__*/ Schema.Array(Schema.String),
  patch: /*#__PURE__*/ Schema.Array(Schema.Json)
})
export type GeometryDiff = typeof GeometryDiff.Type

/** Boxes by id, the form `geometryDiff`'s patch is taken over. */
const Geometry = /*#__PURE__*/ Schema.Record(Schema.String, Box)

const geometryDiffer = /*#__PURE__*/ Schema.toDifferJsonPatch(Geometry)

/** Below this a coordinate has not moved: a hundredth of a pixel. */
const STILL = 0.01

/** Boxes by id: a `Map`, so an id an object has already (`toString`, `constructor`, `__proto__`) is a box's like any. */
const byId = (boxes: ReadonlyArray<Box>): Map<string, Box> => new Map(Array.map(boxes, (box) => [box.id, box] as const))

/** Boxes by id as the patch is taken over: each its own property, `__proto__` too (`Record.fromEntries`). */
const geometryOf = (boxes: ReadonlyMap<string, Box>): Record<string, Box> => Record.fromEntries(boxes)

/**
 * How `after`'s boxes differ from `before`'s: each box moved or resized by more than a hundredth of a pixel with its
 * `(dx, dy, dw, dh)`, the ids added and removed, and the JSON Patch (`Schema.toDifferJsonPatch`) from one to the other.
 */
export const geometryDiff = (before: ReadonlyArray<Box>, after: ReadonlyArray<Box>): GeometryDiff => {
  const from = byId(before)
  const to = byId(after)
  const moved: Array<Moved> = []
  const added: Array<string> = []
  for (const box of to.values()) {
    const was = from.get(box.id)
    if (was === undefined) {
      added.push(box.id)
      continue
    }
    const d = { id: box.id, dx: box.x - was.x, dy: box.y - was.y, dw: box.w - was.w, dh: box.h - was.h }
    if (Math.abs(d.dx) > STILL || Math.abs(d.dy) > STILL || Math.abs(d.dw) > STILL || Math.abs(d.dh) > STILL) {
      moved.push(d)
    }
  }
  const removed = Array.filter(Array.fromIterable(from.keys()), (id) => !to.has(id))
  return { moved, added, removed, patch: geometryDiffer.diff(geometryOf(from), geometryOf(to)) }
}

/** A pass as the scrubber shows it: the pass, its boxes and routes, and each box's move from the last pass of its stage. */
export const PassFrame = /*#__PURE__*/ Schema.Struct({
  seq: Schema.Int,
  at: Schema.Finite,
  span: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  stage: Schema.String,
  pass: Schema.Int,
  boxes: /*#__PURE__*/ Schema.Array(Box),
  routes: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({
    id: Schema.String,
    points: /*#__PURE__*/ Schema.Array(Schema.Finite)
  })),
  moved: /*#__PURE__*/ Schema.Array(Moved)
})
export type PassFrame = typeof PassFrame.Type

/** Every pass snapshot a recording holds, in order, each with its boxes' moves from the last pass of its stage. */
export const passFrames = (entries: ReadonlyArray<Entry>): ReadonlyArray<PassFrame> => {
  const last = new Map<string, ReadonlyArray<Box>>()
  return Array.flatMap(entries, (entry): ReadonlyArray<PassFrame> => {
    const e = entry.event
    if (e._tag !== "PassSnapshot") return []
    const key = `${entry.span ?? ""}|${e.stage}`
    const before = last.get(key)
    last.set(key, e.boxes)
    return [{
      seq: entry.seq,
      at: entry.at,
      ...(entry.span === undefined ? {} : { span: entry.span }),
      stage: e.stage,
      pass: e.pass,
      boxes: e.boxes,
      routes: e.routes ?? [],
      moved: before === undefined ? [] : geometryDiff(before, e.boxes).moved
    }]
  })
}

// ── Match stats ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** A rule's work over a recording: its tallies summed, and its decisions by outcome. */
export const RuleRow = /*#__PURE__*/ Schema.Struct({
  subsystem: Schema.String,
  rule: Schema.String,
  passes: Schema.Int,
  matched: Schema.Int,
  missed: Schema.Int,
  overridden: Schema.Int,
  ns: Schema.Finite,
  applied: Schema.Int,
  lost: Schema.Int,
  unhonored: Schema.Int
})
export type RuleRow = typeof RuleRow.Type

/** A cache's answers over a recording, and its hit rate (hits over hits and misses). */
export const CacheRow = /*#__PURE__*/ Schema.Struct({
  cache: Schema.String,
  hit: Schema.Int,
  miss: Schema.Int,
  store: Schema.Int,
  evict: Schema.Int,
  invalidate: Schema.Int,
  clone: Schema.Int,
  hitRate: Schema.Finite
})
export type CacheRow = typeof CacheRow.Type

/** The match-stats leaderboards: the rules that matched the most first, the caches that answered the most first. */
export const MatchStats = /*#__PURE__*/ Schema.Struct({
  rules: /*#__PURE__*/ Schema.Array(RuleRow),
  caches: /*#__PURE__*/ Schema.Array(CacheRow)
})
export type MatchStats = typeof MatchStats.Type

type RuleTally = { -readonly [K in keyof RuleRow]: RuleRow[K] }
type CacheTally = { -readonly [K in keyof CacheRow]: CacheRow[K] }

const ruleTally = (subsystem: string, rule: string): RuleTally => ({
  subsystem,
  rule,
  passes: 0,
  matched: 0,
  missed: 0,
  overridden: 0,
  ns: 0,
  applied: 0,
  lost: 0,
  unhonored: 0
})

const cacheTally = (cache: string): CacheTally => ({
  cache,
  hit: 0,
  miss: 0,
  store: 0,
  evict: 0,
  invalidate: 0,
  clone: 0,
  hitRate: 0
})

const tallyOf = <T>(map: Map<string, T>, key: string, make: () => T): T => {
  const known = map.get(key)
  if (known !== undefined) return known
  const made = make()
  map.set(key, made)
  return made
}

/** The match-stats leaderboards of a recording: the look's rules (and any subsystem's) and every cache. */
export const matchStats = (entries: ReadonlyArray<Entry>): MatchStats => {
  const rules = new Map<string, RuleTally>()
  const caches = new Map<string, CacheTally>()
  for (const { event: e } of entries) {
    if (e._tag === "MatchStat") {
      const row = tallyOf(rules, `${e.subsystem}\u0000${e.rule}`, () => ruleTally(e.subsystem, e.rule))
      row.passes++
      row.matched += e.matched
      row.missed += e.missed
      row.overridden += e.overridden
      row.ns += e.ns ?? 0
    } else if (e._tag === "RuleEval") {
      const row = tallyOf(rules, `look\u0000${e.rule}`, () => ruleTally("look", e.rule))
      if (e.outcome === "applied") row.applied++
      else if (e.outcome === "overridden") row.lost++
      else if (e.outcome === "unhonored") row.unhonored++
    } else if (e._tag === "CacheOp") {
      tallyOf(caches, e.cache, () => cacheTally(e.cache))[e.op]++
    }
  }
  const cacheRows = Array.map([...caches.values()], (c): CacheRow => ({
    ...c,
    hitRate: c.hit + c.miss === 0 ? 0 : Number.round(c.hit / (c.hit + c.miss), 4)
  }))
  return {
    rules: Array.sort(
      [...rules.values()],
      Order.combine(
        Order.flip(Order.mapInput(Order.Number, (r: RuleRow) => r.matched + r.applied)),
        Order.mapInput(Order.String, (r: RuleRow) => r.rule)
      )
    ),
    caches: Array.sort(
      cacheRows,
      Order.combine(
        Order.flip(Order.mapInput(Order.Number, (c: CacheRow) => c.hit + c.miss + c.store)),
        Order.mapInput(Order.String, (c: CacheRow) => c.cache)
      )
    )
  }
}

// ── Scopes ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A scope that opened and did not close within the recording. */
export const OpenScope = /*#__PURE__*/ Schema.Struct({
  scope: Schema.String,
  id: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  seq: Schema.Int,
  at: Schema.Finite,
  span: /*#__PURE__*/ Schema.optionalKey(Schema.String)
})
export type OpenScope = typeof OpenScope.Type

/**
 * Which of the scopes open under one name in one span a close is of: the one opened nearest the time the close says it
 * opened (its time less how long it was open), the latest of those as near; the latest opened when it says not.
 */
const closedOne = (open: ReadonlyArray<OpenScope>, opened: number | undefined): number => {
  let best = open.length - 1
  if (opened === undefined) return best
  let gap = Math.abs((open[best]?.at ?? Infinity) - opened)
  for (let i = best - 1; i >= 0; i--) {
    const here = Math.abs((open[i]?.at ?? Infinity) - opened)
    if (here < gap) {
      best = i
      gap = here
    }
  }
  return best
}

/** The open scope a scope event's entry says began. */
const openedBy = (entry: Entry, e: Case<"ScopeEvent">): OpenScope => ({
  scope: e.scope,
  ...(e.id === undefined ? {} : { id: e.id }),
  seq: entry.seq,
  at: entry.at,
  ...(entry.span === undefined ? {} : { span: entry.span })
})

/**
 * The scopes a recording saw open and never close (`trackScope`'s events): leaks, or work still running. A close
 * carrying the scope's `id` closes that scope, wherever it was filed. One without (a recording made before ids) is
 * matched among the opens of its name in its span, by the time it says the scope opened: parallel scopes of one name,
 * in one span or many, each close their own.
 */
export const openScopes = (entries: ReadonlyArray<Entry>): ReadonlyArray<OpenScope> => {
  const open = new Map<string, Array<OpenScope>>()
  const byId = new Map<string, OpenScope>()
  for (const entry of entries) {
    const e = entry.event
    if (e._tag !== "ScopeEvent") continue
    if (e.id !== undefined) {
      if (e.op === "open") byId.set(e.id, openedBy(entry, e))
      else byId.delete(e.id)
      continue
    }
    const held = tallyOf(open, `${entry.trace ?? ""}\u0000${entry.span ?? ""}\u0000${e.scope}`, () => [])
    if (e.op === "open") held.push(openedBy(entry, e))
    else if (held.length > 0) held.splice(closedOne(held, e.ms === undefined ? undefined : entry.at - e.ms), 1)
  }
  return Array.sort(
    Array.flatten([...open.values(), [...byId.values()]]),
    Order.mapInput(Order.Number, (s: OpenScope) => s.seq)
  )
}

// ── Trace assertions ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * What a trace must hold: the entries of a case whose fields equal `where`'s (a `WideEvent`'s own fields as
 * `fields.<name>`), at least `min`, at most `max`, or `exactly` so many.
 */
export interface TraceRule {
  readonly tag: Tag
  readonly where?: Readonly<Record<string, unknown>> | undefined
  readonly min?: number | undefined
  readonly max?: number | undefined
  readonly exactly?: number | undefined
  /** How a failure names the rule; the case and `where` unless given. */
  readonly label?: string | undefined
}

/** A field of an event by name, a wide event's own fields as `fields.<name>`. */
const fieldOf = (event: Event, name: string): unknown => {
  if (String.startsWith(name, "fields.") && event._tag === "WideEvent") return event.fields[String.slice(name, 7)]
  const fields: unknown = event
  return Predicate.hasProperty(fields, name) ? fields[name] : undefined
}

/** The entries of `tag` whose fields equal `where`'s. */
export const select = (
  entries: ReadonlyArray<Entry>,
  tag: Tag,
  where?: Readonly<Record<string, unknown>>
): ReadonlyArray<Entry> =>
  Array.filter(
    entries,
    (entry) =>
      entry.event._tag === tag &&
      (where === undefined || Array.every(Record.toEntries(where), ([k, v]) => fieldOf(entry.event, k) === v))
  )

/** How many entries of `tag` have fields equal to `where`'s. */
export const count = (entries: ReadonlyArray<Entry>, tag: Tag, where?: Readonly<Record<string, unknown>>): number =>
  select(entries, tag, where).length

const describeRule = (rule: TraceRule): string =>
  rule.label ??
    `${rule.tag}${
      rule.where === undefined
        ? ""
        : `{${Array.join(Array.map(Record.toEntries(rule.where), ([k, v]) => `${k}=${globalThis.String(v)}`), ",")}}`
    }`

/**
 * What `entries` break of `rules`, one line each: none when the trace holds every rule. A law over a trace: a repaint
 * that ran no layout (`{ tag: "PassSnapshot", exactly: 0 }`), a second draw that reused its cache
 * (`{ tag: "CacheOp", where: { op: "hit" }, min: 1 }`).
 */
export const assertTrace = (entries: ReadonlyArray<Entry>, rules: ReadonlyArray<TraceRule>): ReadonlyArray<string> =>
  Array.flatMap(rules, (rule) => {
    const n = count(entries, rule.tag, rule.where)
    const name = describeRule(rule)
    return [
      ...(rule.exactly !== undefined && n !== rule.exactly ? [`${name}: ${n} entries, expected ${rule.exactly}`] : []),
      ...(rule.min !== undefined && n < rule.min ? [`${name}: ${n} entries, expected at least ${rule.min}`] : []),
      ...(rule.max !== undefined && n > rule.max ? [`${name}: ${n} entries, expected at most ${rule.max}`] : [])
    ]
  })
