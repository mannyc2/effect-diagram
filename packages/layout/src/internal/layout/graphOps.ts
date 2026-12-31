/** Plain typed-array graph primitives: CSR, iterative DFS `acyclic`, `MinHeap`, `topoSort` by priority. */
import * as Array from "effect/Array"

export interface Csr {
  readonly start: Int32Array
  readonly to: Int32Array
  readonly len: Int32Array
}
/** Each edge's ends as it runs once cycles are broken (-1 for one with no two ends), those it has, and which run back. */
export interface Dag {
  readonly from: Int32Array
  readonly to: Int32Array
  readonly es: ReadonlyArray<number>
  readonly rev: Uint8Array
}

/** Counting-sort CSR over `0..buckets-1`: `vals[i]` under `keys[i]`, in input order; a negative key is left out. */
export const csr = (
  buckets: number,
  keys: ArrayLike<number>,
  vals: ArrayLike<number>,
  lens?: ArrayLike<number>
): Csr => {
  const start = new Int32Array(buckets + 1)
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i] ?? -1
    if (k >= 0) start[k + 1] = (start[k + 1] ?? 0) + 1
  }
  for (let i = 1; i <= buckets; i++) start[i] = (start[i] ?? 0) + (start[i - 1] ?? 0)
  const fill = start.slice(0, buckets)
  const to = new Int32Array(start[buckets] ?? 0)
  const len = lens === undefined ? to : new Int32Array(to.length)
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i] ?? -1
    if (k < 0) continue
    const at = fill[k] ?? 0
    to[at] = vals[i] ?? 0
    if (lens !== undefined) len[at] = lens[i] ?? 0
    fill[k] = at + 1
  }
  return { start, to, len }
}

/** The edges with cycles broken: `rev[k] === 1` for one that closes a cycle, found by iterative DFS in input order. */
export const acyclic = (
  n: number,
  edges: ReadonlyArray<{ readonly from: string; readonly to: string }>,
  index: ReadonlyMap<string, number>
): Dag => {
  const m = edges.length
  const es = Array.empty<number>()
  const from = new Int32Array(m).fill(-1)
  const to = new Int32Array(m).fill(-1)
  for (let k = 0; k < m; k++) {
    const e = edges[k]
    if (e === undefined) continue
    const a = index.get(e.from)
    const b = index.get(e.to)
    if (a === undefined || b === undefined || a === b) continue
    from[k] = a
    to[k] = b
    es.push(k)
  }
  const { start, to: out } = csr(n, from, Array.map(edges, (_, k) => k))
  const rev = new Uint8Array(m)
  const mark = new Uint8Array(n)
  const stack = new Int32Array(n)
  const cur = new Int32Array(n)
  for (let root = 0; root < n; root++) {
    if (mark[root] !== 0) continue
    let sp = 1
    stack[0] = root
    mark[root] = 1
    cur[root] = start[root] ?? 0
    while (sp > 0) {
      const u = stack[sp - 1] ?? 0
      const c = cur[u] ?? 0
      if (c >= (start[u + 1] ?? 0)) {
        mark[u] = 2
        sp--
        continue
      }
      cur[u] = c + 1
      const k = out[c] ?? 0
      const t = to[k] ?? 0
      if (mark[t] === 1) {
        rev[k] = 1
        from[k] = t
        to[k] = u
      } else if (mark[t] === 0) {
        mark[t] = 1
        cur[t] = start[t] ?? 0
        stack[sp++] = t
      }
    }
  }
  return { from, to, es, rev }
}

/** Plain binary min-heap keyed by numeric cost, storing integer items without tuple churn. */
export class MinHeap {
  private readonly k: Array<number> = []
  private readonly v: Array<number> = []
  push(cost: number, val: number): void {
    let i = this.k.push(cost) - 1
    this.v.push(val)
    while (i > 0) {
      const up = (i - 1) >> 1
      const uk = this.k[up] ?? 0
      if (uk <= cost) break
      this.k[i] = uk
      this.v[i] = this.v[up] ?? 0
      i = up
    }
    this.k[i] = cost
    this.v[i] = val
  }
  pop(): readonly [number, number] | undefined {
    const { k, v } = this
    if (k.length === 0) return undefined
    const top: readonly [number, number] = [k[0] ?? 0, v[0] ?? 0]
    const lk = k.pop() ?? 0
    const lv = v.pop() ?? 0
    for (let i = 0, n = k.length; n > 0;) {
      const l = 2 * i + 1
      const r = 2 * i + 2
      let m = l < n && (k[l] ?? Infinity) < lk ? l : i
      if (r < n && (k[r] ?? Infinity) < (m === i ? lk : k[m] ?? Infinity)) m = r
      if (m === i) {
        k[i] = lk
        v[i] = lv
        break
      }
      k[i] = k[m] ?? 0
      v[i] = v[m] ?? 0
      i = m
    }
    return top
  }
}

/** A topological order of `fwd` (Kahn's), the least `priority` first among those free; what a cycle holds comes last. */
export const topoSort = (n: number, fwd: Csr, priority: (u: number) => number = (u) => u): Array<number> => {
  const into = new Int32Array(n)
  for (let j = 0; j < fwd.to.length; j++) into[fwd.to[j] ?? 0] = (into[fwd.to[j] ?? 0] ?? 0) + 1
  const out: Array<number> = []
  const heap = new MinHeap()
  for (let u = 0; u < n; u++) if (into[u] === 0) heap.push(priority(u), u)
  for (let top = heap.pop(); top !== undefined; top = heap.pop()) {
    const u = top[1]
    out.push(u)
    for (let j = fwd.start[u] ?? 0, end = fwd.start[u + 1] ?? 0; j < end; j++) {
      const t = fwd.to[j] ?? 0
      if ((into[t] = (into[t] ?? 0) - 1) === 0) heap.push(priority(t), t)
    }
  }
  if (out.length < n) { for (let u = 0; u < n; u++) if ((into[u] ?? 0) > 0) out.push(u) }
  return out
}

/** Node ids in topological order along flow (back-edges reversed, input order among ties). */
export const flowOrder = (
  nodes: ReadonlyArray<{ readonly id: string }>,
  edges: ReadonlyArray<{ readonly from: string; readonly to: string }>
): Array<string> => {
  const { from, to } = acyclic(nodes.length, edges, new Map(Array.map(nodes, (x, i) => [x.id, i])))
  return Array.map(topoSort(nodes.length, csr(nodes.length, from, to)), (u) => nodes[u]?.id ?? "")
}
