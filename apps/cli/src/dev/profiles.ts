/**
 * Summaries of the profiles `dev profile` writes (`./profile.ts`): where the time went in a V8 CPU profile (`.cpuprofile`, as
 * `bun --cpu-prof` and `node --cpu-prof` write it), and where the bytes are in a heap profile (`.heapprofile`: Node's
 * is V8's sampling profile, a tree of call frames with the bytes each allocated; Bun's is a V8 heap snapshot, the
 * live objects at exit).
 *
 * A function is a call frame's name and where it is defined (`url:line`). Its self time is the samples taken in it;
 * its inclusive time is the samples taken in it or under it, each sample counted once for a function however many
 * times the function is on that sample's stack, so recursion never counts a sample twice.
 */
import * as Array from "effect/Array"
import * as ByteSize from "effect/ByteSize"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

const CallFrame = Schema.Struct({
  functionName: Schema.String,
  url: Schema.String,
  lineNumber: Schema.Finite
})

/** A V8 CPU profile: the call tree as nodes by id, the node each sample was taken in, and the time between samples. */
export const CpuProfile = Schema.Struct({
  nodes: Schema.Array(Schema.Struct({
    id: Schema.Finite,
    callFrame: CallFrame,
    hitCount: Schema.optionalKey(Schema.Finite),
    children: Schema.optionalKey(Schema.Array(Schema.Finite))
  })),
  /** Microseconds, as `timeDeltas` are. */
  startTime: Schema.Finite,
  endTime: Schema.Finite,
  samples: Schema.optionalKey(Schema.Array(Schema.Finite)),
  timeDeltas: Schema.optionalKey(Schema.Array(Schema.Finite))
})
export type CpuProfile = typeof CpuProfile.Type

interface HeapNode {
  readonly callFrame: typeof CallFrame.Type
  readonly selfSize: number
  readonly children: ReadonlyArray<HeapNode>
}
const HeapNode: Schema.Codec<HeapNode> = Schema.Struct({
  callFrame: CallFrame,
  selfSize: Schema.Finite,
  children: Schema.Array(Schema.suspend((): Schema.Codec<HeapNode> => HeapNode))
})

/** V8's sampling heap profile (`node --heap-prof`): the call tree, each frame with the bytes sampled as allocated in it. */
export const HeapSampling = Schema.Struct({ head: HeapNode })
export type HeapSampling = typeof HeapSampling.Type

/**
 * A V8 heap snapshot (`bun --heap-prof`), of which a summary reads the nodes alone: `nodes` is `node_fields.length`
 * numbers a node, its `type` an index into the first of `node_types` and its `name` an index into `strings`.
 */
export const HeapSnapshot = Schema.Struct({
  snapshot: Schema.Struct({
    meta: Schema.Struct({
      node_fields: Schema.Array(Schema.String),
      node_types: Schema.TupleWithRest(Schema.Tuple([Schema.Array(Schema.String)]), [Schema.Unknown])
    })
  }),
  nodes: Schema.Array(Schema.Finite),
  strings: Schema.Array(Schema.String)
})
export type HeapSnapshot = typeof HeapSnapshot.Type

/** A profile of any of the three kinds. */
export type Profile = CpuProfile | HeapSampling | HeapSnapshot

const parse = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))
const asCpu = Schema.decodeUnknownEffect(CpuProfile)
const asHeapSampling = Schema.decodeUnknownEffect(HeapSampling)
const asHeapSnapshot = Schema.decodeUnknownEffect(HeapSnapshot)

/**
 * A profile file's text read, as the kind its fields say it is (a sampling heap profile has a `head`, a heap snapshot
 * a `snapshot`): fails when it is no JSON, or not that profile.
 */
export const decode = (text: string): Effect.Effect<Profile, Schema.SchemaError> =>
  Effect.flatMap(parse(text), (json): Effect.Effect<Profile, Schema.SchemaError> =>
    Predicate.hasProperty(json, "head")
      ? asHeapSampling(json)
      : Predicate.hasProperty(json, "snapshot")
      ? asHeapSnapshot(json)
      : asCpu(json))

/** One function of a profile: what it cost itself, and with everything it called. */
export interface Row {
  /** The function's name, `(anonymous)` when it has none; in a heap snapshot, the object's type and name. */
  readonly name: string
  /** Where it is defined, `file:line`, under `root` when the summary was given one; empty for the engine's own. */
  readonly at: string
  /** Milliseconds in a CPU profile, bytes in a heap profile. */
  readonly self: number
  /** `self`, and that of everything it called. A heap snapshot has none: it is `self` again. */
  readonly total: number
  /** In a heap snapshot, how many objects; otherwise how many nodes of the call tree are this function. */
  readonly count: number
}

/** Every function of one or more profiles of a kind, and what they sum to. */
export interface Tally {
  readonly kind: "cpu" | "heap"
  /** `ms` or `bytes`: what `self` and `total` count. */
  readonly unit: "ms" | "bytes"
  /** Everything sampled: the wall time of a CPU profile (its idle time included), the bytes of a heap profile. */
  readonly sum: number
  /** A CPU profile's samples; a heap profile's sampled frames or live objects. */
  readonly samples: number
  /** Whether `total` says more than `self` does (a heap snapshot's does not). */
  readonly inclusive: boolean
  readonly rows: ReadonlyArray<Row>
}

/** A call tree in arrays: each node's function and own cost, and its children by index. */
interface Tree {
  readonly names: ReadonlyArray<string>
  readonly ats: ReadonlyArray<string>
  readonly self: ReadonlyArray<number>
  readonly children: ReadonlyArray<ReadonlyArray<number>>
  readonly roots: ReadonlyArray<number>
}

/** Where a frame is defined: its file under `root`, and its line counted from 1 (V8 counts from 0). */
const whereOf = (frame: typeof CallFrame.Type, root: string | undefined): string => {
  if (frame.url === "") return ""
  const file = String.replace(frame.url, /^file:\/\//, "")
  const under = root !== undefined && String.startsWith(`${root}/`)(file) ? String.slice(root.length + 1)(file) : file
  // A dependency by its package's name: the store's folders above it say nothing.
  const local = String.replace(under, /^.*\/node_modules\//, "")
  return frame.lineNumber < 0 ? local : `${local}:${frame.lineNumber + 1}`
}

const nameOf = (frame: typeof CallFrame.Type): string => frame.functionName === "" ? "(anonymous)" : frame.functionName

interface Cost {
  name: string
  at: string
  self: number
  total: number
  count: number
}

const keyOf = (tree: Tree, node: number): string => `${tree.names[node] ?? ""}\n${tree.ats[node] ?? ""}`

/** A step of the walk: a node entered, or left once everything under it has been. */
interface Step {
  readonly node: number
  readonly parent: number
  readonly leaving: boolean
}

/**
 * Each function's self and inclusive cost over a tree, in one walk. A node's subtree is whole when the walk leaves it:
 * it is then added to its parent's, and given to its function only where no node above it is the same function, so a
 * function that calls itself counts the outermost call's subtree alone.
 */
const costs = (tree: Tree): ReadonlyArray<Row> => {
  const subtree = Float64Array.from(tree.self)
  const byKey = new Map<string, Cost>()
  const open = new Map<string, number>()
  const costOf = (node: number): Cost => {
    const key = keyOf(tree, node)
    const known = byKey.get(key)
    if (known !== undefined) return known
    const made = { name: tree.names[node] ?? "", at: tree.ats[node] ?? "", self: 0, total: 0, count: 0 }
    byKey.set(key, made)
    return made
  }
  const enter = (node: number): void => {
    const cost = costOf(node)
    cost.self += tree.self[node] ?? 0
    cost.count += 1
    const key = keyOf(tree, node)
    open.set(key, (open.get(key) ?? 0) + 1)
  }
  const leave = (node: number, parent: number): void => {
    const key = keyOf(tree, node)
    const above = (open.get(key) ?? 1) - 1
    open.set(key, above)
    const whole = subtree[node] ?? 0
    if (above === 0) costOf(node).total += whole
    if (parent >= 0) subtree[parent] = (subtree[parent] ?? 0) + whole
  }
  const walk: Array<Step> = Array.map(tree.roots, (node) => ({ node, parent: -1, leaving: false }))
  for (let step = walk.pop(); step !== undefined; step = walk.pop()) {
    if (step.leaving) {
      leave(step.node, step.parent)
      continue
    }
    enter(step.node)
    walk.push({ ...step, leaving: true })
    for (const child of tree.children[step.node] ?? []) walk.push({ node: child, parent: step.node, leaving: false })
  }
  return Array.fromIterable(byKey.values())
}

/** How long each sample lasted, in microseconds: until the next one, the last until the profile's end. */
const durations = (profile: CpuProfile): ReadonlyArray<number> => {
  const deltas = profile.timeDeltas ?? []
  const last = profile.endTime - profile.startTime - Number.sumAll(deltas)
  return [...Array.drop(deltas, 1), Math.max(0, last)]
}

/**
 * A CPU profile's functions: the milliseconds sampled in each, and in each with what it called. `root` shortens the
 * files under it to their paths from it. A profile with no `timeDeltas` counts each hit as one millisecond.
 */
export const tallyCpu = (profile: CpuProfile, root?: string): Tally => {
  const index = new Map(Array.map(profile.nodes, (node, i) => [node.id, i] as const))
  const self = new Float64Array(profile.nodes.length)
  const samples = profile.samples ?? []
  if (samples.length > 0 && profile.timeDeltas !== undefined) {
    const lasted = durations(profile)
    for (let i = 0; i < samples.length; i++) {
      const at = index.get(samples[i] ?? -1)
      if (at !== undefined) self[at] = (self[at] ?? 0) + (lasted[i] ?? 0) / 1000
    }
  } else {
    for (let i = 0; i < profile.nodes.length; i++) self[i] = profile.nodes[i]?.hitCount ?? 0
  }
  const children = Array.map(
    profile.nodes,
    (node) => Array.flatMap(node.children ?? [], (id) => Option.toArray(Option.fromUndefinedOr(index.get(id))))
  )
  const isChild = new Set(Array.flatten(children))
  const tree: Tree = {
    names: Array.map(profile.nodes, (node) => nameOf(node.callFrame)),
    ats: Array.map(profile.nodes, (node) => whereOf(node.callFrame, root)),
    self: Array.fromIterable(self),
    children,
    roots: Array.filter(
      Array.range(0, Math.max(0, profile.nodes.length - 1)),
      (i) => i < profile.nodes.length && !isChild.has(i)
    )
  }
  return {
    kind: "cpu",
    unit: "ms",
    sum: Number.sumAll(tree.self),
    samples: samples.length,
    inclusive: true,
    rows: costs(tree)
  }
}

/** A sampling heap profile's functions: the bytes sampled as allocated in each, and in each with what it called. */
export const tallyHeapSampling = (profile: HeapSampling, root?: string): Tally => {
  const names: Array<string> = []
  const ats: Array<string> = []
  const self: Array<number> = []
  const children: Array<Array<number>> = []
  const add = (node: HeapNode): number => {
    const at = names.length
    names.push(nameOf(node.callFrame))
    ats.push(whereOf(node.callFrame, root))
    self.push(node.selfSize)
    children.push([])
    return at
  }
  const walk: Array<readonly [node: HeapNode, at: number]> = [[profile.head, add(profile.head)]]
  for (let next = walk.pop(); next !== undefined; next = walk.pop()) {
    const [node, at] = next
    for (const child of node.children) {
      const index = add(child)
      children[at]?.push(index)
      walk.push([child, index])
    }
  }
  const sampled = Array.filter(self, (bytes) => bytes > 0).length
  return {
    kind: "heap",
    unit: "bytes",
    sum: Number.sumAll(self),
    samples: sampled,
    inclusive: true,
    rows: costs({ names, ats, self, children, roots: [0] })
  }
}

/** A heap snapshot's live objects by type and name: how many, and the bytes they hold themselves. */
export const tallyHeapSnapshot = (profile: HeapSnapshot): Tally => {
  const fields = profile.snapshot.meta.node_fields
  const width = fields.length
  const field = (name: string): number => Option.getOrElse(Array.findFirstIndex(fields, (f) => f === name), () => -1)
  const type = field("type")
  const name = field("name")
  const size = field("self_size")
  const types = profile.snapshot.meta.node_types[0]
  const byKey = new Map<string, Cost>()
  const count = width === 0 ? 0 : Math.floor(profile.nodes.length / width)
  for (let i = 0; i < count; i++) {
    const kind = types[profile.nodes[i * width + type] ?? -1] ?? "?"
    const called = profile.strings[profile.nodes[i * width + name] ?? -1] ?? ""
    // A string's name is its text: every string is one row, as every number is.
    const shown = kind === "string" || kind === "concatenated string" || kind === "sliced string" || kind === "number"
      ? ""
      : String.slice(0, 80)(called)
    const key = `${kind}\n${shown}`
    const cost = byKey.get(key) ??
      { name: shown === "" ? `(${kind})` : `${shown} (${kind})`, at: "", self: 0, total: 0, count: 0 }
    byKey.set(key, cost)
    const bytes = profile.nodes[i * width + size] ?? 0
    cost.self += bytes
    cost.total += bytes
    cost.count += 1
  }
  const rows = Array.fromIterable(byKey.values())
  return {
    kind: "heap",
    unit: "bytes",
    sum: Number.sumAll(Array.map(rows, (row) => row.self)),
    samples: count,
    inclusive: false,
    rows
  }
}

/** A profile's functions, whichever kind it is. */
export const tally = (profile: Profile, root?: string): Tally =>
  "head" in profile
    ? tallyHeapSampling(profile, root)
    : "snapshot" in profile
    ? tallyHeapSnapshot(profile)
    : tallyCpu(profile, root)

/**
 * Several profiles of one kind as one (a vitest run's workers): each function's costs summed. None when there is no
 * profile, or when they are not all of the first one's kind and unit.
 */
export const merge = (tallies: ReadonlyArray<Tally>): Option.Option<Tally> =>
  Option.flatMap(Array.head(tallies), (first) => {
    if (!Array.every(tallies, (t) => t.kind === first.kind && t.inclusive === first.inclusive)) return Option.none()
    const byKey = new Map<string, Cost>()
    for (const row of Array.flatMap(tallies, (t) => t.rows)) {
      const key = `${row.name}\n${row.at}`
      const cost = byKey.get(key) ?? { name: row.name, at: row.at, self: 0, total: 0, count: 0 }
      byKey.set(key, cost)
      cost.self += row.self
      cost.total += row.total
      cost.count += row.count
    }
    return Option.some({
      ...first,
      sum: Number.sumAll(Array.map(tallies, (t) => t.sum)),
      samples: Number.sumAll(Array.map(tallies, (t) => t.samples)),
      rows: Array.fromIterable(byKey.values())
    })
  })

/** The frames a CPU profile names for what is no function of the program: its root, and time spent idle. */
const NOT_CODE: ReadonlyArray<string> = ["(root)", "(idle)", "(program)"]

/** A tally's top functions: by self cost, and by inclusive cost (the root and idle time left out). */
export interface Top {
  readonly kind: Tally["kind"]
  readonly unit: Tally["unit"]
  readonly sum: number
  readonly samples: number
  /** Whether the profile has a call tree: a heap snapshot has none, and so no inclusive cost. */
  readonly tree: boolean
  readonly self: ReadonlyArray<Row>
  /** Empty for a heap snapshot. */
  readonly inclusive: ReadonlyArray<Row>
}

const bySelf = Order.flip(Order.mapInput(Order.Number, (row: Row) => row.self))
const byTotal = Order.flip(Order.mapInput(Order.Number, (row: Row) => row.total))

/**
 * The `limit` costliest functions of a tally, by self cost and by inclusive cost: of all of them, or of those whose
 * name or place includes `match` (`packages/` for the library's own, with the runtime's frames left out).
 */
export const top = (tallied: Tally, limit = 25, match?: string): Top => {
  const rows = match === undefined
    ? tallied.rows
    : Array.filter(tallied.rows, (row) => String.includes(match)(row.name) || String.includes(match)(row.at))
  return {
    kind: tallied.kind,
    unit: tallied.unit,
    sum: tallied.sum,
    samples: tallied.samples,
    tree: tallied.inclusive,
    self: Array.take(Array.sort(Array.filter(rows, (row) => row.self > 0 && row.name !== "(root)"), bySelf), limit),
    inclusive: tallied.inclusive
      ? Array.take(
        Array.sort(Array.filter(rows, (row) => row.total > 0 && !Array.contains(NOT_CODE, row.name)), byTotal),
        limit
      )
      : []
  }
}

/** A cost as text: milliseconds to a tenth, bytes in binary units (`ByteSize`: KiB, MiB) to a tenth. */
const amount = (unit: Tally["unit"], value: number): string =>
  unit === "ms"
    ? `${value.toFixed(1)} ms`
    : ByteSize.format(ByteSize.bytes(Math.max(0, Math.round(value))), { precision: 1 })

const table = (
  title: string,
  unit: Tally["unit"],
  sum: number,
  rows: ReadonlyArray<Row>,
  pick: (row: Row) => number
) =>
  rows.length === 0 ? [`${title}: none`] : [
    `top ${rows.length} ${title}`,
    ...Array.map(rows, (row) => {
      const share = sum > 0 ? (100 * pick(row)) / sum : 0
      const where = row.at === "" ? "" : `  ${row.at}`
      const cost = String.padStart(11)(amount(unit, pick(row)))
      return `  ${String.padStart(6)(share.toFixed(1))}%  ${cost}  ${row.name}${where}`
    })
  ]

/** A top as text: one table of self cost, one of inclusive cost, each row its share of everything sampled. */
export const format = (found: Top): string => {
  const what = found.kind === "cpu" ? "time" : "size"
  const head = found.kind === "cpu"
    ? `${amount(found.unit, found.sum)} sampled in ${found.samples} samples`
    : `${amount(found.unit, found.sum)} in ${found.samples} ${found.tree ? "sampled frames" : "live objects"}`
  return Array.join(
    [
      head,
      ...table(`by self ${what}`, found.unit, found.sum, found.self, (row) => row.self),
      ...(found.tree ? table(`by inclusive ${what}`, found.unit, found.sum, found.inclusive, (row) => row.total) : [])
    ],
    "\n"
  )
}
