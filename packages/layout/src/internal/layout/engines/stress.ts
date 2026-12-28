/**
 * The stress engine for one flat level: stress majorization (Gansner, Koren and North, 2004) with overlap removal and
 * recall from `Graph.previous`. Honours Pin, Align, Distribute, Gap, Near and Size; the composer adds groups/nudges.
 * Under a sink that takes `SOLVER` (`Observe.Current`), each round says its stress and the parts it moved (`stress`),
 * and each pass of overlap removal the pairs it pushed apart (`separate`).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import type * as Layout from "../layoutTypes.ts"
import * as P from "../place.ts"

const ROUNDS = 300
const STILL = 0.1
const SETTLED = 1e-4
const PASSES = 400
const GOLDEN = 2.399963229728653
const ENGINE = "layout/stress"

/**
 * What a run measures its rounds by, made only when its sink takes `SOLVER`: each part's place before the round (x
 * then y), and the rounds so far.
 */
interface Watch {
  readonly seen: Float64Array
  round: number
}

/** The parts along one axis: where each is, whether a pin holds it there, and its size. */
interface Axis {
  readonly at: Float64Array
  readonly fixed: Uint8Array
  readonly size: Float64Array
}

/** How many lines each pair is apart (`D`, -1 where none lead from one to the other), and the most (`far`). */
const linesApart = (near: ReturnType<typeof P.adjOf>, n: number) => {
  const D = new Float64Array(n * n).fill(-1)
  let far = 1
  for (let s = 0; s < n; s++) {
    D[s * n + s] = 0
    const queue = [s]
    for (let q = 0; q < queue.length; q++) {
      const i = P.v(queue, q)
      for (const j of near[i] ?? []) {
        if (P.v(D, s * n + j) < 0) {
          far = Math.max(far, D[s * n + j] = P.v(D, s * n + i) + 1)
          queue.push(j)
        }
      }
    }
  }
  return { D, far }
}

/** Each pair's wanted distance and weight: `unit` px for each line between them, or as near as a rule says. */
const wanted = (
  graph: Layout.Graph,
  index: ReadonlyMap<string, number>,
  ext: Float64Array,
  unit: number,
  gap: number
) => {
  const n = graph.nodes.length
  const { D, far } = linesApart(P.adjOf(graph, index), n)
  const W = new Float64Array(n * n)
  for (let k = 0; k < n * n; k++) {
    const d = (P.v(D, k) < 0 ? far + 1 : P.v(D, k)) * unit
    D[k] = d
    W[k] = d > 0 ? 1 / (d * d) : 0
  }
  for (const r of Array.filter(graph.rules, P.isNear)) {
    const t = P.members(r.targets, index)
    for (const i of t) {
      for (const j of t) {
        const d = Math.min(P.v(D, i * n + j), (P.v(ext, i) + P.v(ext, j)) / 2 + (r.gap ?? gap))
        if (i !== j) {
          D[i * n + j] = d
          W[i * n + j] = 4 / (d * d)
        }
      }
    }
  }
  return { D, W }
}

/** Each pair's wanted distance and weight, the start, and the axes pins hold; and the sink the run says its rounds to. */
const setup = (graph: Layout.Graph, spacing: Layout.Spacing, sink: Observe.Sink | undefined) => {
  const n = graph.nodes.length
  const index = P.indexOf(graph)
  const size = P.sizes(graph, index)
  const ext = Float64Array.from({ length: n }, (_, i) => Math.max(P.v(size.w, i), P.v(size.h, i)))
  const unit = ext.reduce((s, e) => s + e, 0) / n + spacing.rank
  const order = P.ordered(graph, index)
  const pins = P.pinsOf(graph)
  /** The parts on a spiral, but for those a pin holds. */
  const axis = (key: "x" | "y", turn: (angle: number) => number, size: Float64Array): Axis => {
    const at = new Float64Array(n)
    const fixed = new Uint8Array(n)
    Array.forEach(order, (i, k) => {
      at[i] = turn(k * GOLDEN) * (unit * Math.sqrt(k) * 0.6)
    })
    Array.forEach(graph.nodes, ({ id }, i) => {
      const pin = pins.get(id)?.[key]
      if (pin === undefined) return
      at[i] = pin
      fixed[i] = 1
    })
    return { at, fixed, size }
  }
  const watch: Watch | undefined = Observe.taking(sink, Observe.SOLVER) === undefined
    ? undefined
    : { seen: new Float64Array(n * 2), round: 0 }
  return {
    n,
    index,
    size,
    ...wanted(graph, index, ext, unit, spacing.node),
    x: axis("x", Math.cos, size.w),
    y: axis("y", Math.sin, size.h),
    rounds: 0,
    last: Infinity,
    unit,
    sink,
    watch
  }
}
type State = ReturnType<typeof setup>
type Seeds = { readonly x: Float64Array; readonly y: Float64Array; readonly all: boolean }

/** Where each part starts from the last scene, and whether every part was in it; none with fewer than two. */
const recall = (graph: Layout.Graph, s: State): Seeds | undefined => {
  const x = new Float64Array(s.n).fill(NaN)
  const y = new Float64Array(s.n).fill(NaN)
  let old = 0
  Array.forEach(graph.nodes, (node, i) => {
    const q = graph.previous?.get(node.id)
    if (q !== undefined) {
      x[i] = q.x
      y[i] = q.y
      old = old + 1
    }
  })
  if (old < 2) return undefined
  const pairs: Array<readonly [number, number]> = []
  for (const e of graph.edges) {
    const a = s.index.get(e.from)
    const b = s.index.get(e.to)
    if (a !== undefined && b !== undefined && a !== b) pairs.push([a, b])
  }
  P.recallAxes(s.n, pairs, (u) => graph.previous?.has(graph.nodes[u]?.id ?? "") === true, [x, y])
  let right = -Infinity
  let top = Infinity
  let below = 0
  for (let i = 0; i < s.n; i++) {
    if (Number.isNaN(x[i] ?? NaN)) continue
    right = Math.max(right, P.v(x, i))
    top = Math.min(top, P.v(y, i))
  }
  for (let i = 0; i < s.n; i++) {
    if (!Number.isNaN(x[i] ?? NaN)) continue
    x[i] = right + s.unit
    y[i] = top + s.unit * below++
  }
  return { x, y, all: old === s.n }
}

const seed = (s: State, seeds: Seeds): void => {
  for (const key of ["x", "y"] as const) {
    const { at, fixed } = s[key]
    for (let i = 0; i < s.n; i++) if (fixed[i] === 0) at[i] = P.v(seeds[key], i)
  }
  s.rounds = 0
  s.last = Infinity
}

const held = (s: State, seeds: Seeds): boolean =>
  Array.every(["x", "y"] as const, (key) => {
    let lo = Infinity
    let hi = -Infinity
    for (let i = 0; i < s.n; i++) {
      const d = P.v(s[key].at, i) - P.v(seeds[key], i)
      lo = Math.min(lo, d)
      hi = Math.max(hi, d)
    }
    return hi - lo <= 1e-6
  })

/** Puts the parts `t` on one line: their starts (`side` -0.5), centres (0) or ends (0.5), at a pinned one or their mean. */
const align = ({ at, fixed, size }: Axis, t: ReadonlyArray<number>, side: number): void => {
  if (t.length === 0) return
  const off = (i: number) => side * P.v(size, i)
  const to = Option.match(Array.findFirst(t, (i) => fixed[i] === 1), {
    onNone: () => Array.reduce(t, 0, (sum, i) => sum + P.v(at, i) + off(i)) / t.length,
    onSome: (pin) => P.v(at, pin) + off(pin)
  })
  for (const i of t) if (fixed[i] === 0) at[i] = to - off(i)
}

/** Spaces the parts evenly from the first of them to the last. */
const distribute = ({ at, fixed }: Axis, parts: ReadonlyArray<number>): void => {
  const t = [...parts].sort((a, b) => P.v(at, a) - P.v(at, b))
  if (t.length === 0) return
  const lo = P.v(at, P.v(t, 0))
  const hi = P.v(at, P.v(t, t.length - 1))
  const k = Math.max(1, t.length - 1)
  Array.forEach(t, (i, place) => fixed[i] === 0 && (at[i] = lo + ((hi - lo) * place) / k))
}

/** Moves two parts apart by `by` in all, `a` down and `b` up the axis: each half, or one all of it when a pin holds the other. */
const spread = ({ at, fixed }: Axis, a: number, b: number, by: number): void => {
  const ma = 1 - P.v(fixed, a)
  const mb = 1 - P.v(fixed, b)
  if (ma + mb === 0) return
  // Both read before either moves: a Gap from a part to itself moves it once, by the later share.
  const pa = P.v(at, a) - (by * ma) / (ma + mb)
  const pb = P.v(at, b) + (by * mb) / (ma + mb)
  at[a] = pa
  at[b] = pb
}

/** Align, Distribute and Gap, projected: parts moved to meet them, pinned axes kept. */
const project = (s: State, rules: ReadonlyArray<Layout.Rule>): void => {
  for (const r of rules) {
    if (P.isAlign(r)) {
      align(s[r.axis], P.members(r.targets, s.index), r.at === "start" ? -0.5 : r.at === "end" ? 0.5 : 0)
    } else if (P.isDistribute(r)) distribute(s[r.axis], P.members(r.targets, s.index))
    else if (P.isGap(r)) {
      const a = s.index.get(r.from)
      const b = s.index.get(r.to)
      if (a === undefined || b === undefined) continue
      const { at } = s[r.axis]
      const short = r.min - (P.v(at, b) - P.v(at, a))
      if (short > 0) spread(s[r.axis], a, b, short)
    }
  }
}

/** One round: each part to the weighted average of where its pairs want it. The most any part moved, and the stress. */
const round = (s: State, rules: ReadonlyArray<Layout.Rule>): readonly [number, number] => {
  const { D, W, n } = s
  const { at: x, fixed: fx } = s.x
  const { at: y, fixed: fy } = s.y
  let moved = 0
  let stress = 0
  for (let i = 0; i < n; i++) {
    if (fx[i] === 1 && fy[i] === 1) continue
    const xi = P.v(x, i)
    const yi = P.v(y, i)
    let sx = 0
    let sy = 0
    let sw = 0
    for (let j = 0; j < n; j++) {
      const w = P.v(W, i * n + j)
      if (j === i || w === 0) continue
      const xj = P.v(x, j)
      const yj = P.v(y, j)
      const dx = xi - xj
      const dy = yi - yj
      const d = P.v(D, i * n + j)
      const len = Math.hypot(dx, dy)
      const k = len > 1e-6 ? d / len : 0
      sx += w * (xj + (len > 1e-6 ? dx * k : i < j ? -d : d))
      sy += w * (yj + dy * k)
      sw += w
      stress += w * (len - d) * (len - d)
    }
    if (sw === 0) continue
    if (fx[i] === 0) {
      moved = Math.max(moved, Math.abs(sx / sw - xi))
      x[i] = sx / sw
    }
    if (fy[i] === 0) {
      moved = Math.max(moved, Math.abs(sy / sw - yi))
      y[i] = sy / sw
    }
  }
  project(s, rules)
  return [moved, stress]
}

/**
 * A round said to the sink: its stress, and the parts that moved more than `STILL` on either axis since `watch.seen`
 * was taken.
 */
const tellRound = (sink: Observe.Sink, s: State, watch: Watch, value: number): void => {
  let moved = 0
  for (let i = 0; i < s.n; i++) {
    const dx = P.v(s.x.at, i) - P.v(watch.seen, i)
    const dy = P.v(s.y.at, i) - P.v(watch.seen, s.n + i)
    if (Math.max(Math.abs(dx), Math.abs(dy)) > STILL) moved++
  }
  sink.emit({ _tag: "EngineRound", engine: ENGINE, phase: "stress", round: watch.round++, value, moved })
}

/**
 * Parts that overlap pushed apart along the axis of least overlap left free by pins, a pixel past touching, pass by
 * pass until none do; each pass said to a sink that takes `SOLVER` with the pairs it pushed apart.
 */
const separate = (s: State, gap: number): void => {
  const { n, sink, x, y } = s
  const order = P.indices(n)
  const left = (i: number) => P.v(x.at, i) - P.v(x.size, i) / 2
  for (let pass = 0, pushed = 1; pass < PASSES && pushed > 0; pass++) {
    pushed = 0
    order.sort((a, b) => left(a) - left(b))
    for (let a = 0; a < n; a++) {
      const i = P.v(order, a)
      for (let b = a + 1; b < n; b++) {
        const j = P.v(order, b)
        if (left(j) >= left(i) + P.v(x.size, i) + gap) break
        const dx = P.v(x.at, j) - P.v(x.at, i)
        const dy = P.v(y.at, j) - P.v(y.at, i)
        const ox = (P.v(x.size, i) + P.v(x.size, j)) / 2 + gap - Math.abs(dx)
        const oy = (P.v(y.size, i) + P.v(y.size, j)) / 2 + gap - Math.abs(dy)
        const freeX = x.fixed[i] === 0 || x.fixed[j] === 0
        const freeY = y.fixed[i] === 0 || y.fixed[j] === 0
        if (ox <= 0.5 || oy <= 0.5 || (!freeX && !freeY)) continue
        pushed++
        const [axis, over, d] = (ox < oy && freeX) || !freeY ? [x, ox, dx] : [y, oy, dy]
        spread(axis, i, j, d > 0 || (d === 0 && i < j) ? over + 1 : -(over + 1))
      }
    }
    Observe.taking(sink, Observe.SOLVER)
      ?.emit({ _tag: "EngineRound", engine: ENGINE, phase: "separate", round: pass, value: pushed })
  }
}

const finish = (graph: Layout.Graph, s: State, spacing: Layout.Spacing): Layout.Placed => {
  separate(s, spacing.node / 2)
  project(s, graph.rules)
  if (!s.x.fixed.includes(1)) P.shiftToOrigin(s.x.at, s.x.size)
  if (!s.y.fixed.includes(1)) P.shiftToOrigin(s.y.at, s.y.size)
  return P.finishPlaced(graph, s.index, s.x.at, s.y.at, s.size)
}

/** A run's state: its graph and spacing, the rounds' own state, and the seeds it starts again from when it must. */
const start = (graph: Layout.Graph, spacing: Layout.Spacing, sink: Observe.Sink | undefined) => {
  const s = setup(graph, spacing, sink)
  const seeds = recall(graph, s)
  if (seeds !== undefined && !seeds.all) seed(s, seeds)
  return { graph, spacing, s, again: seeds?.all === true ? seeds : undefined }
}

/** One round, said to the run's sink; the placement once the rounds settle, where the last scene's places hold. */
const advance = (
  at: ReturnType<typeof start>
): { readonly units: number; readonly done?: Layout.Placed | undefined } => {
  const { graph, s, spacing } = at
  if (graph.nodes.length === 0) return { units: 0, done: P.empty(graph) }
  const { sink, watch } = s
  if (watch !== undefined) {
    watch.seen.set(s.x.at)
    watch.seen.set(s.y.at, s.n)
  }
  const [moved, st] = round(s, graph.rules)
  if (sink !== undefined && watch !== undefined) tellRound(sink, s, watch, st)
  const settled = moved < STILL || Math.abs(s.last - st) < SETTLED * s.last || ++s.rounds >= ROUNDS
  s.last = st
  const done = settled ? finish(graph, s, spacing) : undefined
  if (done === undefined || at.again === undefined || held(s, at.again)) return { units: s.n * s.n, done }
  seed(s, at.again)
  at.again = undefined
  return { units: s.n * s.n }
}

/** The flat stress engine; `Layout.stress` is this one run through the composer. A round a step. */
export const stress: Layout.Engine = {
  name: "stress",
  honors: ["Pin", "Align", "Distribute", "Gap", "Near", "Group", "Size", "Nudge"],
  run: /*#__PURE__*/ P.stepped(start, advance)
}
