/**
 * Bluefish relations, settled in their `withRelations` scope once its subtree is laid out. Each relation (and each
 * `place` at an anchor) claims the dimensions it writes, and a second owner of one fails with `Overconstrained`. The
 * relations are ordered by what they read and write: one depends on another when that one moves a node it reads or
 * writes, below their lowest common ancestor (moving an ancestor of all of a relation's nodes changes nothing for
 * it). Tarjan's strongly connected components find the cycles (`Cycle`); the rest run in topological order, ties in
 * declaration order, then the scope's containers place their children again, in bounded rounds until nothing moves
 * (`NotConverged` past the bound). Frames only translate, so every relation reads and writes in the scope's frame.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Anchors from "./anchors.ts"
import { fail, slotOf } from "./arrange.ts"
import { boxIn, holds, type Laid } from "./laid.ts"
import * as Names from "./refs.ts"
import type { Align, Distribute } from "./refs.ts"
import type { AnchorExpr } from "./visualTypes.ts"

type Axis = "x" | "y"

interface Touch {
  readonly node: Laid
  readonly axis: Axis
}

/** A relation made ready to run: what it reads and writes, the frame it is about, and how it moves its nodes. */
export interface Op {
  readonly id: string
  readonly order: number
  readonly reads: ReadonlyArray<Touch>
  readonly writes: ReadonlyArray<Touch & { readonly dimension: string }>
  readonly frame: Laid
  /** Moves the nodes; how far the farthest moved. */
  readonly run: () => number
}

/** The most rounds a scope settles in. */
export const ROUNDS = 8
/** Movement under this is none. */
export const EPS = 1e-6

/** The lowest common ancestor of nodes, one above them when it is one of them. */
const frameOf = (scope: Laid, nodes: ReadonlyArray<Laid>): Laid => {
  const first = nodes[0]
  if (first === undefined) return scope
  let lca: Laid = first
  for (const n of nodes) while (!holds(lca, n)) lca = lca.parent ?? scope
  return nodes.includes(lca) ? lca.parent ?? scope : lca
}

const value = (scope: Laid, l: Laid, dimension: string): number => {
  const b = boxIn(l, scope)
  switch (dimension) {
    case "left":
      return b.x
    case "centerX":
      return b.x + b.width / 2
    case "right":
      return b.x + b.width
    case "top":
      return b.y
    case "centerY":
      return b.y + b.height / 2
    default:
      return b.y + b.height
  }
}

const move = (l: Laid, axis: Axis, by: number): number => {
  if (axis === "x") l.x += by
  else l.y += by
  return Math.abs(by)
}

/** The least share of a move a node's gap must answer with for a secant step to be taken: past it, a step is wild. */
const LEAST_SLOPE = 1 / 64

/**
 * How far to move each node an op writes on one axis, round by round, given its gap (how far the relation wants it
 * moved). The first move is the gap. A container may then place the node again (a centred column moves it back by
 * half of what its canvas grew), so the next gap is not 0: the move then is the secant's, the gap over how much the
 * gap changed per px moved last round, which lands at once where that change is linear (the plain move would halve
 * the gap each round, and stop short). Where the gap barely answers (nothing the node can do reaches the relation),
 * or is already under `EPS`, the move is the gap, as it was.
 */
const stepper = () => {
  const last = new Map<Laid, { readonly move: number; readonly gap: number }>()
  return (l: Laid, gap: number): number => {
    const before = last.get(l)
    const slope = before === undefined || Math.abs(before.move) < EPS ? 0 : (gap - before.gap) / before.move
    const secant = Math.abs(gap) >= EPS && Math.abs(slope) >= LEAST_SLOPE ? -gap / slope : gap
    const by = globalThis.Number.isFinite(secant) ? secant : gap
    last.set(l, { move: by, gap })
    return by
  }
}

const axisOf = (dimension: string): Axis => (slotOf(dimension) === "x" ? "x" : "y")

/** An align relation as an op, owning what it writes as `id`: its nodes moved to the guide's value on its axis. */
export const alignOp = (scope: Laid, r: Align, nodes: ReadonlyArray<Laid>, order: number, id: string): Op => {
  const axis = axisOf(r.axis)
  const moved = r.guide === "first" ? Array.drop(nodes, 1) : nodes
  const step = stepper()
  const guide = (): number => {
    const all = Array.map(r.guide === "first" ? Array.take(nodes, 1) : nodes, (l) => value(scope, l, r.axis))
    if (r.guide === "min") return Array.reduce(all, Infinity, Number.min)
    if (r.guide === "max") return Array.reduce(all, -Infinity, Number.max)
    return Number.sumAll(all) / Number.max(1, all.length)
  }
  return {
    id,
    order,
    reads: Array.map(r.guide === "first" ? Array.take(nodes, 1) : nodes, (node) => ({ node, axis })),
    writes: Array.map(moved, (node) => ({ node, axis, dimension: r.axis })),
    frame: frameOf(scope, nodes),
    run: () => {
      const target = guide()
      return Array.reduce(moved, 0, (m, l) => Number.max(m, move(l, axis, step(l, target - value(scope, l, r.axis)))))
    }
  }
}

/** A distribute relation as an op, owning what it writes as `id`: each node after the one before it, by the gap. */
export const distributeOp = (
  scope: Laid,
  r: Distribute,
  nodes: ReadonlyArray<Laid>,
  order: number,
  id: string
): Op => {
  const axis: Axis = r.axis === "horizontal" ? "x" : "y"
  const [start, end] = axis === "x" ? ["left", "right"] : ["top", "bottom"]
  const even = r.spacing === "even"
  const moved = even ? Array.drop(Array.dropRight(nodes, 1), 1) : Array.drop(nodes, 1)
  const size = (l: Laid) => (axis === "x" ? l.width : l.height)
  const step = stepper()
  return {
    id,
    order,
    reads: Array.map(
      even ? [...Array.take(nodes, 1), ...Array.takeRight(nodes, 1)] : Array.take(nodes, 1),
      (node) => ({ node, axis })
    ),
    writes: Array.map(moved, (node) => ({ node, axis, dimension: start })),
    frame: frameOf(scope, nodes),
    run: () => {
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (first === undefined || last === undefined) return 0
      const gap = typeof r.spacing === "number"
        ? r.spacing
        : (value(scope, last, start) - value(scope, first, end) - Array.reduce(moved, 0, (a, l) => a + size(l))) /
          Number.max(1, nodes.length - 1)
      let at = value(scope, first, end) + gap
      return Array.reduce(moved, 0, (m, l) => {
        const by = move(l, axis, step(l, at - value(scope, l, start)))
        at += size(l) + gap
        return Number.max(m, by)
      })
    }
  }
}

/** A `place` at an anchor as an op: the node's top-left moved to the anchor's point. */
export const placeOp = (scope: Laid, l: Laid, at: AnchorExpr, idx: Names.Index, order: number): Op => {
  const id = `place(${Names.call(l)})`
  const refs = Array.map(Anchors.refsOf(at), (ref) => Names.resolve(idx, l.prefix, ref.id, id))
  const own = Array.findFirst(refs, (r) => holds(l, r))
  if (Option.isSome(own)) fail("Cycle", Names.call(l), ["left", "top"], [id], "a node is placed at an anchor on itself")
  const byName = new Map(Array.map(Anchors.refsOf(at), (ref, i) => [ref.id, refs[i] ?? l]))
  const lookup = (ref: { readonly id: string }): Anchors.Target => {
    const t = byName.get(ref.id) ?? l
    return { box: boxIn(t, scope), shape: Anchors.shapeOf(t) }
  }
  const across = stepper()
  const down = stepper()
  return {
    id,
    order,
    reads: Array.flatMap(refs, (node) => [{ node, axis: "x" as const }, { node, axis: "y" as const }]),
    writes: [{ node: l, axis: "x", dimension: "left" }, { node: l, axis: "y", dimension: "top" }],
    frame: frameOf(scope, [l, ...refs]),
    run: () => {
      const p = Anchors.point(at, lookup)
      const b = boxIn(l, scope)
      return Number.max(move(l, "x", across(l, p.x - b.x)), move(l, "y", down(l, p.y - b.y)))
    }
  }
}

/** Whether moving `w` moves `t` relative to the other nodes of a relation about `frame`. */
const affects = (w: Touch, t: Touch, frame: Laid): boolean =>
  w.axis === t.axis && w.node !== frame && holds(frame, w.node) && holds(w.node, t.node)

/** Whether `b` must run after `a`: `a` moves a node `b` reads or writes (for `a` itself, another of its nodes). */
const dependsOn = (a: Op, b: Op): boolean =>
  Array.some(
    a.writes,
    (w) => Array.some([...b.reads, ...b.writes], (t) => (a !== b || w.node !== t.node) && affects(w, t, b.frame))
  )

const opAt = (ops: ReadonlyArray<Op>, v: number): ReadonlyArray<Op> => {
  const op = ops[v]
  return op === undefined ? [] : [op]
}

/** The ops in dependency order; a cycle fails with `Cycle`, naming its relations. */
export const ordered = (ops: ReadonlyArray<Op>): ReadonlyArray<Op> => {
  const edges = Array.map(ops, (a) => Array.flatMap(ops, (b, j) => (dependsOn(a, b) ? [j] : [])))
  const cycle = cycles(edges)[0]
  if (cycle !== undefined) {
    const members = Array.flatMap(cycle, (v) => opAt(ops, v))
    const first = members[0]
    const touched = first?.writes[0]?.node ?? first?.reads[0]?.node
    fail(
      "Cycle",
      touched === undefined ? first?.id ?? "" : Names.call(touched),
      Array.dedupe(Array.flatMap(members, (op) => Array.map(op.writes, (w) => w.dimension))),
      Array.map(members, (op) => op.id)
    )
  }
  return Array.flatMap(topological(edges), (v) => opAt(ops, v))
}

/** Tarjan's strongly connected components of a graph given as each vertex's successors. */
const components = (edges: ReadonlyArray<ReadonlyArray<number>>): ReadonlyArray<ReadonlyArray<number>> => {
  const out: Array<Array<number>> = []
  const index = new Map<number, number>()
  const low = new Map<number, number>()
  const stack: Array<number> = []
  const on = new Set<number>()
  const counter = { next: 0 }
  const connect = (v: number): void => {
    index.set(v, counter.next)
    low.set(v, counter.next)
    counter.next++
    stack.push(v)
    on.add(v)
    for (const w of edges[v] ?? []) {
      if (!index.has(w)) {
        connect(w)
        low.set(v, Number.min(low.get(v) ?? 0, low.get(w) ?? 0))
      } else if (on.has(w)) low.set(v, Number.min(low.get(v) ?? 0, index.get(w) ?? 0))
    }
    if (low.get(v) !== index.get(v)) return
    const scc: Array<number> = []
    for (let w = stack.pop(); w !== undefined; w = stack.pop()) {
      on.delete(w)
      scc.push(w)
      if (w === v) break
    }
    out.push(Array.sort(scc, Number.Order))
  }
  Array.forEach(edges, (_, v) => {
    if (!index.has(v)) connect(v)
  })
  return out
}

/** The cycles of a graph: components of more than one vertex, or of one with an edge to itself. */
const cycles = (edges: ReadonlyArray<ReadonlyArray<number>>): ReadonlyArray<ReadonlyArray<number>> =>
  Array.filter(components(edges), (scc) => scc.length > 1 || Array.some(scc, (v) => (edges[v] ?? []).includes(v)))

/** Adds `v` to a binary min-heap. */
const heapPush = (heap: Array<number>, v: number): void => {
  let i = heap.length
  heap.push(v)
  while (i > 0) {
    const p = (i - 1) >> 1
    const up = heap[p] ?? v
    if (up <= v) break
    heap[i] = up
    i = p
  }
  heap[i] = v
}

/** Takes the least vertex off a non-empty binary min-heap. */
const heapPop = (heap: Array<number>): number => {
  const top = heap[0] ?? 0
  const last = heap.pop() ?? top
  const n = heap.length
  if (n === 0) return top
  let i = 0
  while (2 * i + 1 < n) {
    const l = 2 * i + 1
    const c = l + 1 < n && (heap[l + 1] ?? last) < (heap[l] ?? last) ? l + 1 : l
    const child = heap[c] ?? last
    if (child >= last) break
    heap[i] = child
    i = c
  }
  heap[i] = last
  return top
}

/**
 * The vertices of an acyclic graph in topological order, the lowest ready vertex first: Kahn's algorithm with the
 * ready vertices in a min-heap, O((V + E) log V). (`effect/Graph`'s `topo` takes them first in, first out.)
 */
const topological = (edges: ReadonlyArray<ReadonlyArray<number>>): ReadonlyArray<number> => {
  const indegree = Array.map(edges, () => 0)
  Array.forEach(edges, (out, v) => {
    for (const w of out) if (w !== v) indegree[w] = (indegree[w] ?? 0) + 1
  })
  // Ascending, so already a heap.
  const ready = Array.filter(Array.range(0, edges.length - 1), (v) => edges.length > 0 && indegree[v] === 0)
  const done: Array<number> = []
  while (ready.length > 0) {
    const v = heapPop(ready)
    done.push(v)
    for (const w of edges[v] ?? []) {
      if (w === v) continue
      indegree[w] = (indegree[w] ?? 0) - 1
      if (indegree[w] === 0) heapPush(ready, w)
    }
  }
  return done
}
