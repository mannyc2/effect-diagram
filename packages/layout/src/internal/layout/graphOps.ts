/** Plain typed-array graph primitives: CSR, iterative DFS `acyclic`, `MinHeap`, FIFO/priority `topoSort`. */
import * as Array from "effect/Array"

export interface Csr {
  readonly start: Int32Array
  readonly to: Int32Array
  readonly len: Int32Array
}
export interface Dag {
  readonly from: Int32Array
  readonly to: Int32Array
  readonly es: ReadonlyArray<number>
  readonly rev: Uint8Array
}

/** Counting-sort CSR over `0..count-1` keyed by non-negative `keys[i]`; omits `vals` to store item indices. */
export const csr = (
  buckets: number,
  keys: Int32Array,
  vals: Int32Array | undefined,
  count: number,
  len?: Int32Array
): Csr => {
  const start = new Int32Array(buckets + 1)
  for (let i = 0; i < count; i++) {
    const k = keys[i] ?? -1
    if (k >= 0) start[k + 1] = (start[k + 1] ?? 0) + 1
  }
  for (let i = 1; i <= buckets; i++) start[i] = (start[i] ?? 0) + (start[i - 1] ?? 0)
  const fill = start.slice(0, buckets)
  const to = new Int32Array(start[buckets] ?? 0)
  const outLen = len === undefined ? to : new Int32Array(to.length)
  for (let i = 0; i < count; i++) {
    const k = keys[i] ?? -1
    if (k < 0) continue
    const at = fill[k] ?? 0
    to[at] = vals === undefined ? i : vals[i] ?? 0
    if (len !== undefined) outLen[at] = len[i] ?? 0
    fill[k] = at + 1
  }
  return { start, to, len: outLen }
}

/** Source (`dst = false`) or target (`dst = true`) of edge `k` in the acyclic orientation. */
export const endAt = (d: Dag, k: number, dst: boolean): number => ((d.rev[k] === 1) !== dst ? d.to : d.from)[k] ?? 0

/** Edge ends and back-edges (`rev[k] === 1`) closing cycles, found by iterative DFS in input order. */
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
  const { start, to: out } = csr(n, from, undefined, m)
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
      if (mark[t] === 1) rev[k] = 1
      else if (mark[t] === 0) {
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

/** Kahn topological sort over CSR `fwd` (`O(V+E)` FIFO without `priority`, `O((V+E) log V)` MinHeap with it). */
export const topoSort = (
  n: number,
  fwd: Csr,
  indeg: Int32Array,
  priority?: (u: number) => number,
  appendRest = true
): Array<number> => {
  const out: Array<number> = []
  const heap = priority ? new MinHeap() : undefined
  const add = (u: number) => (heap && priority ? heap.push(priority(u), u) : out.push(u))
  for (let u = 0; u < n; u++) if (indeg[u] === 0) add(u)
  const relax = (u: number) => {
    for (let j = fwd.start[u] ?? 0, end = fwd.start[u + 1] ?? 0; j < end; j++) {
      const t = fwd.to[j] ?? 0
      if ((indeg[t] = (indeg[t] ?? 0) - 1) === 0) add(t)
    }
  }
  if (heap) {
    for (let top = heap.pop(); top !== undefined; top = heap.pop()) {
      out.push(top[1])
      relax(top[1])
    }
  } else for (let i = 0; i < out.length; i++) relax(out[i] ?? 0)
  if (appendRest && out.length < n) { for (let u = 0; u < n; u++) if ((indeg[u] ?? 0) > 0) out.push(u) }
  return out
}

/** Node ids in topological order along flow (back-edges reversed, input order among ties). */
export const flowOrder = (
  nodes: ReadonlyArray<{ readonly id: string }>,
  edges: ReadonlyArray<{ readonly from: string; readonly to: string }>
): Array<string> => {
  const n = nodes.length
  const index = new Map(Array.map(nodes, (x, i) => [x.id, i]))
  const dag = acyclic(n, edges, index)
  const src = new Int32Array(dag.es.length)
  const dst = new Int32Array(dag.es.length)
  const into = new Int32Array(n)
  Array.forEach(dag.es, (k, i) => {
    const a = endAt(dag, k, false)
    const b = endAt(dag, k, true)
    src[i] = a
    dst[i] = b
    into[b] = (into[b] ?? 0) + 1
  })
  return Array.map(topoSort(n, csr(n, src, dst, dag.es.length), into, (u) => u), (u) => nodes[u]?.id ?? "")
}
