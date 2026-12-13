/**
 * Ordering relations by what they depend on: Tarjan's strongly connected components find the cycles (a component of
 * more than one, or one that depends on itself), and Kahn's topological sort orders the rest, the earliest declared
 * first among those ready, so the order is the same however independent relations are permuted.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"

/** Tarjan's strongly connected components of a graph given as each vertex's successors. */
export const components = (edges: ReadonlyArray<ReadonlyArray<number>>): ReadonlyArray<ReadonlyArray<number>> => {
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
export const cycles = (edges: ReadonlyArray<ReadonlyArray<number>>): ReadonlyArray<ReadonlyArray<number>> =>
  Array.filter(components(edges), (scc) => scc.length > 1 || Array.some(scc, (v) => (edges[v] ?? []).includes(v)))

/** The vertices of an acyclic graph in topological order, the lowest ready vertex first. */
export const topological = (edges: ReadonlyArray<ReadonlyArray<number>>): ReadonlyArray<number> => {
  const indegree = Array.map(edges, () => 0)
  Array.forEach(edges, (out, v) => {
    for (const w of out) if (w !== v) indegree[w] = (indegree[w] ?? 0) + 1
  })
  const ready = new Set(Array.filter(Array.range(0, edges.length - 1), (v) => edges.length > 0 && indegree[v] === 0))
  const done: Array<number> = []
  while (ready.size > 0) {
    const v = Array.reduce(Array.fromIterable(ready), Infinity, Number.min)
    ready.delete(v)
    done.push(v)
    for (const w of edges[v] ?? []) {
      if (w === v) continue
      indegree[w] = (indegree[w] ?? 0) - 1
      if (indegree[w] === 0) ready.add(w)
    }
  }
  return done
}
