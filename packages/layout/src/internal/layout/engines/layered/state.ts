/**
 * The state a layered run starts from and works in: ranks and dummies, a first order (depth first from the nodes in
 * rank, each rank in the rules' orders across), the rules' pins and orders across, the last scene's positions to keep
 * to, scratch arrays, and `say`, which tells the run's sink of a round (`RunOptions.sink`).
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as G from "../../graphOps.ts"
import type * as Layout from "../../layoutTypes.ts"
import * as P from "../../place.ts"
import { chains, ranks } from "./rank.ts"

const { v } = P

/** How far a node moves, in px, before a positioning pass counts it as moved: the composer's tolerance. */
const MOVED = 0.5

/** Each rank's nodes, depth first from `roots`. */
const depthFirst = (roots: ReadonlyArray<number>, { down, N, rank }: ReturnType<typeof chains>) => {
  let count = 0
  for (const u of roots) count = Math.max(count, (rank[u] ?? 0) + 1)
  const layers = P.lists<number>(count)
  const seen = new Uint8Array(N)
  // Read from integers: a rank's nodes held as floats, as a plain list may hold them, make every sweep a third slower.
  const stack = new Int32Array(down.to.length + 1)
  for (const root of roots) {
    stack[0] = root
    for (let top = 1; top > 0;) {
      const u = stack[--top] ?? 0
      if (seen[u]) continue
      seen[u] = 1
      layers[rank[u] ?? 0]?.push(u)
      for (let i = (down.start[u + 1] ?? 0) - 1; i >= (down.start[u] ?? 0); i--) stack[top++] = down.to[i] ?? 0
    }
  }
  return layers
}

export const setup = (g: Layout.Graph, s: Layout.Spacing, sink?: Observe.Sink) => {
  const n = g.nodes.length
  const { sign, tb } = P.dirTransform(g.direction)
  const index = P.indexOf(g)
  const dag = G.acyclic(n, g.edges, index)
  const c = chains(g, dag, ranks(g, index, dag, tb), P.sizes(g, index), tb)
  const { down, N, rank, up } = c
  const numbers = (fill = 0) => new Float64Array(N).fill(fill)
  const pinU = numbers(NaN)
  const pinV = numbers(NaN)
  const prevU = numbers(NaN)
  const orders: Array<ReadonlyArray<number>> = []
  for (const r of g.rules) {
    if (P.isPin(r)) {
      const u = index.get(r.part)
      if (u === undefined) continue
      const [across, along] = tb ? [r.x, r.y] : [r.y, r.x]
      if (across !== undefined) pinU[u] = across
      if (along !== undefined) pinV[u] = sign * along
    } else if (P.isOrder(r) && r.axis !== "flow") orders.push(P.members(r.targets, index))
  }
  let old = 0
  g.previous?.forEach((q, id) => {
    const u = index.get(id)
    if (u === undefined) return
    prevU[u] = tb ? q.x : q.y
    old += 1
  })
  const recall = old > 1
  // Drawn from a last scene, a node new to it with no line and no pin goes last in its rank, after the nodes it had: a
  // part added alone takes the free end of its rank, not the place of the ones the reader knows.
  const alone = (u: number): boolean =>
    down.start[u + 1] === down.start[u] && up.start[u + 1] === up.start[u] &&
    Number.isNaN(prevU[u]) && Number.isNaN(pinU[u])
  const roots = P.indices(n).sort((a, b) => (rank[a] ?? 0) - (rank[b] ?? 0))
  if (recall) roots.sort((a, b) => +alone(a) - +alone(b))
  const st = {
    ...c,
    g,
    s,
    n,
    index,
    rev: dag.rev,
    pinU,
    pinV,
    prevU,
    recall,
    orders,
    layers: depthFirst(roots, c),
    /** Each node's place in its rank. */
    pos: new Int32Array(N),
    x: numbers(),
    y: numbers(),
    anchor: numbers(NaN),
    want: numbers(),
    weight: numbers(),
    // Scratch: a rank's barycentres or offsets, its blocks (weight, sum, count), and a Fenwick tree.
    off: numbers(),
    bw: numbers(),
    bs: numbers(),
    bn: new Int32Array(N),
    tree: new Int32Array(N + 1),
    /** Tells the sink of a round, when there is one. */
    say: (phase: string, round: number, value: number, moved?: number): void =>
      sink?.emit({
        _tag: "EngineRound",
        engine: "layout/layered",
        phase,
        round,
        value,
        ...(moved !== undefined && { moved })
      }),
    /** `now`'s first `n` values as they are, for a round to say how far it moved them (`since`); none with no sink. */
    before: (now: Float64Array | Int32Array) => sink === undefined ? undefined : now.slice(0, n),
    /** How the nodes moved to `now`: in all, and how many past half a pixel. */
    since: (before: ArrayLike<number>, now: ArrayLike<number>) => {
      let total = 0
      let moved = 0
      for (let u = 0; u < n; u++) {
        const d = Math.abs((now[u] ?? 0) - (before[u] ?? 0))
        total += d
        if (d > MOVED) moved++
      }
      return { total, moved }
    }
  }
  // The rules' orders across from the start: a downward sweep never re-sorts the first rank, and a chart of one rank
  // has no sweep, so its first order is the one drawn.
  for (const layer of st.layers) arrange(st, layer)
  return st
}
/** A layered run's state. */
export type State = ReturnType<typeof setup>

/** A rank's order as the rules ask it, and each node's place in it noted. */
export const arrange = ({ orders, pos }: Pick<State, "orders" | "pos">, layer: Array<number>): void => {
  for (const t of orders) P.reorder(layer, t)
  for (let i = 0; i < layer.length; i++) pos[layer[i] ?? 0] = i
}
