/**
 * The layered engine (Sugiyama) for one flat level: cycles broken by iterative DFS, longest-path ranks tightened
 * toward their edges, long edges split into dummies (a label rides a dummy on a half rank), barycentre sweeps scored
 * by crossings, and positions across the flow by weighted isotonic regression (pool adjacent violators). Plain
 * typed-array code that yields the units each step took, laid out top to bottom and turned for the direction at the
 * end: the state in `layered/state.ts`, the steps in `rank.ts`, `order.ts`, `coords.ts` and `route.ts` beside it.
 * Under a sink that takes `SOLVER` (`Observe.Current`), the run says its rounds: its ranks, each sweep's crossings,
 * the order it kept, each positioning pass's moves, and its restarts and checks against the last scene.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as G from "../graphOps.ts"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"
import { alignAcross, pack, positions, still } from "./layered/coords.ts"
import { kept, recalled, sweeps } from "./layered/order.ts"
import { half, ranks } from "./layered/rank.ts"
import { finish } from "./layered/route.ts"
import { setup } from "./layered/state.ts"

const { v } = P

/**
 * One run, yielding after each step the units it took. Drawn from a last scene, an order that drops that scene's is
 * swept again from it, and positions that stray from it by more than one shift are found again near it.
 */
const run = function*(
  g: Layout.Graph,
  s: Layout.Spacing,
  sink: Observe.Sink | undefined
): Generator<number, Layout.Placed> {
  const st = setup(g, s, sink)
  st.say("rank", 0, st.layers.length)
  yield st.n + g.edges.length + st.N
  if (st.n === 0) return { ...P.empty(g), labels: P.NONE }
  yield* sweeps(st, Infinity)
  if (st.recall && !kept(st)) yield* sweeps(st, recalled(st))
  pack(st)
  yield* positions(st)
  const asBefore = st.recall && still(st)
  if (st.recall && !asBefore) yield* positions(st)
  if (!asBefore) alignAcross(st)
  return finish(st)
}

/** Least width a placement of a flat graph with no rules spans, from its ranks alone. */
export const leastExtent = (g: Layout.Graph, s: Layout.Spacing): number => {
  const { tb } = P.dirTransform(g.direction)
  const index = P.indexOf(g)
  const rank = ranks(g, index, G.acyclic(g.nodes.length, g.edges, index), tb)
  const zero = Array.some(g.nodes, (n) => n.width === 0 && n.height === 0)
  const gap = !tb ? (half(g) ? s.rank / 2 : s.rank) : zero ? Math.min(s.node, s.edge) : s.node
  const by = new Map<number, number>()
  Array.forEach(g.nodes, (n, u) => {
    const r = v(rank, u)
    const at = by.get(r)
    by.set(r, tb ? (at ?? -gap) + n.width + gap : Math.max(at ?? 0, n.width))
  })
  let sum = -gap
  let most = 0
  for (const w of by.values()) {
    sum += w + gap
    most = Math.max(most, w)
  }
  return tb ? most : Math.max(0, sum)
}

/** The flat layered engine; `Layout.layered` is this one run through the composer. */
export const layered: Layout.Engine = {
  name: "layered",
  honors: ["Pin", "Order", "Rank", "Align", "Port", "Group", "Size", "Nudge"],
  run: /*#__PURE__*/ P.stepped(run, (steps) => {
    const { done, value } = steps.next()
    return done === true ? { units: 0, done: value } : { units: value }
  })
}
