/**
 * The layered engine (Sugiyama) for one flat level: cycles broken by iterative DFS, longest-path ranks tightened
 * toward their edges, long edges split into dummies (a label rides a dummy on a half rank), barycentre sweeps scored
 * by crossings, and positions across the flow by weighted isotonic regression (pool adjacent violators). Plain
 * typed-array code in resumable phases, laid out top to bottom and turned for the direction at the end: the state in
 * `layered/state.ts`, the phases in `rank.ts`, `order.ts`, `coords.ts` and `route.ts` beside it. Under a sink that
 * takes `SOLVER` (`Observe.Current`), the run says its rounds: its ranks, each sweep's crossings, the order it kept,
 * each positioning pass's moves, and its restarts and checks against the last scene.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as G from "../graphOps.ts"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"
import { pack, position, still } from "./layered/coords.ts"
import { kept, restart, sweep } from "./layered/order.ts"
import { ranks } from "./layered/rank.ts"
import { finish } from "./layered/route.ts"
import { ENGINE, setup, type State } from "./layered/state.ts"

const { v } = P

type Stepped = { readonly units: number; readonly done?: Layout.Placed | undefined }

/** The first step: the ranks made (said as the `rank` round, their count), and nothing more to do with no nodes. */
const begin = (st: State): Stepped => {
  st.phase = 0
  const { sink } = st
  if (sink !== undefined && (sink.mask & Observe.SOLVER) !== 0) {
    sink.emit({ _tag: "EngineRound", engine: ENGINE, phase: "rank", round: 0, value: st.layers.length })
  }
  const units = st.n + st.g.edges.length + st.N
  return st.n === 0 ? { units, done: { ...P.empty(st.g), labels: P.NONE } } : { units }
}

/**
 * The sweeps' end: the best order kept (said as the `kept` round, after the sweeps it took, with its crossings), then
 * a restart from the last scene's order when the best drops it, else positioning.
 */
const endOrder = (st: State): void => {
  st.layers = st.best
  const { sink } = st
  if (sink !== undefined && (sink.mask & Observe.SOLVER) !== 0) {
    sink.emit({ _tag: "EngineRound", engine: ENGINE, phase: "kept", round: st.sweep, value: st.bestCross })
  }
  if (st.recall === 1 && !kept(st)) restart(st)
  else {
    pack(st)
    st.phase = 1
  }
}

/** One step: order sweeps, then positioning passes (and a check against the last scene), then the lines. */
const advance = (st: State): Stepped => {
  if (st.phase < 0) return begin(st)
  if (st.phase === 0) {
    const units = sweep(st, st.sweep % 2 === 0)
    if (++st.sweep >= 12 || st.stale >= 4 || st.bestCross === 0) endOrder(st)
    return { units }
  }
  if (st.phase === 1) {
    const units = position(st, st.pass % 3)
    if (++st.pass < 8) return { units }
    if (st.recall > 0 && st.recall < 3) {
      st.recall = 3
      if (still(st)) st.phase = 3
      else st.pass = 0
    } else st.phase = 2
    return { units: units + (st.recall > 0 ? st.N : 0) }
  }
  return { units: st.N + st.g.edges.length, done: finish(st, st.phase === 3) }
}

/** Least width a placement of a flat graph with no rules spans, from its ranks alone. */
export const leastExtent = (g: Layout.Graph, s: Layout.Spacing): number => {
  const { tb } = P.dirTransform(g.direction)
  const index = P.indexOf(g)
  const half = Array.some(g.edges, (e) => (e.label?.width ?? 0) > 0)
  const { rank } = ranks(g, index, G.acyclic(g.nodes.length, g.edges, index), half ? 2 : 1, tb)
  const zero = Array.some(g.nodes, (n) => n.width === 0 && n.height === 0)
  const rankGap = !tb ? (half ? s.rank / 2 : s.rank) : zero ? Math.min(s.node, s.edge) : s.node
  const by = new Map<number, number>()
  Array.forEach(g.nodes, (n, u) => {
    const r = v(rank, u)
    const at = by.get(r)
    by.set(r, tb ? (at ?? -rankGap) + n.width + rankGap : Math.max(at ?? 0, n.width))
  })
  let sum = -rankGap
  let most = 0
  for (const w of by.values()) {
    sum = sum + w + rankGap
    most = Math.max(most, w)
  }
  return tb ? most : Math.max(0, sum)
}

/** The flat layered engine; `Layout.layered` is this one run through the composer. */
export const layered: Layout.Engine = {
  name: "layered",
  honors: ["Pin", "Order", "Rank", "Align", "Port", "Group", "Size", "Nudge"],
  run: /*#__PURE__*/ P.stepped(setup, advance),
  resumable: (graph, spacing, options) =>
    Kernel.make({ init: () => setup(graph, spacing, options?.sink), step: advance })
}
