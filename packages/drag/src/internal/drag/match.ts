/**
 * A press and each pointer move. `press` builds a drag's memory from its spec, with nothing drawn; `step` glides the
 * targets by the distance the pointer travelled, then `decide` matches the pointer to a state under the targets in
 * force. A landed render is admitted at the pointer's pace, so nothing the drag shows moves while the pointer is
 * still. Plain.
 */
import * as Between from "./between.ts"
import { levenbergMarquardt, type VarySolverService } from "./services.ts"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import type { Choice, Preview } from "./dragTypes.ts"
import {
  type Active,
  type Blend,
  type BlendMemory,
  boxOf,
  type Check,
  EMPTY_ACTIVE,
  FEEL,
  type FeelPx,
  emptyShown,
  type Grab,
  grabIn,
  grabOf,
  hyp,
  inBox,
  isFinitePoint,
  joinedChoice,
  type Leaf,
  leafScene,
  type LeafTarget,
  mainMark,
  type Memory,
  type Shown,
  type VaryMemory,
  varyOf
} from "./memory.ts"
import { isState, type Keyed, type StateNode, type VaryNode } from "./nodes.ts"
import { kept, predict, solve } from "./solve.ts"

type Point = Scene.Point
type Box = Scene.Box

/** Builds a drag's memory: one leaf per discrete state, with its guess; nothing is drawn. Plain, O(states). */
export const press = <M, A>(options: {
  readonly model: M
  readonly scene: Scene.Scene
  readonly part: string
  readonly at: Point
  readonly root: Keyed<M, A>
  readonly check: Check<M, A>
  readonly keep?: number | undefined
  readonly grab?: Grab | undefined
  readonly blend?: Blend<M, A> | undefined
  readonly before?: A | undefined
  readonly beforeKeys?: ReadonlyArray<string> | undefined
  readonly chain?: ((before: A, after: A) => A) | undefined
  readonly heldAfter?: ((part: string, action: A, grab: Grab) => string) | undefined
  readonly feel?: FeelPx | undefined
  readonly solver?: VarySolverService | undefined
}): Memory<M, A> => {
  const { model, scene, part } = options
  const rawAt = isFinitePoint(options.at) ? options.at : { x: 0, y: 0 }
  const grab = options.grab ?? grabOf(scene, part, rawAt)
  const start = grabIn(scene, part, grab)
  const at = isFinitePoint(options.at) ? options.at : (start ?? { x: 0, y: 0 })
  const leaves = new Map<string, Leaf<M, A>>()
  const varies = new Map<string, VaryMemory<A>>()
  let chains = false
  const addLeaf = (
    choice: Choice<A>,
    geom: LeafTarget,
    blended: boolean,
    follow?: (model: M) => Keyed<M, A>
  ): void => {
    const stay = choice.same && geom._tag === "Point"
    leaves.set(choice.key, {
      key: choice.key,
      choice,
      geom,
      follow,
      part: options.heldAfter === undefined ? part : options.heldAfter(part, choice.action, grab),
      penalty: 0,
      fade: stay ? 1 : 0,
      blended,
      status: stay
        ? { _tag: "Drawn", scene, next: model }
        : choice.same
        ? { _tag: "Checked", next: model }
        : { _tag: "Pending" }
    })
  }
  const addPoint = (s: Extract<Keyed<M, A>, { readonly _tag: "Fixed" | "Switch" }>, blended: boolean): void => {
    const known = leaves.get(s.state.key)
    if (known) return void (known.blended ||= blended)
    const stay = s.state.same
    const eff = stay ? start : s._tag === "Fixed" ? s.guess : undefined
    addLeaf(
      s.state,
      { _tag: "Point", target: stay ? start : undefined, eff },
      blended,
      s._tag === "Switch" ? s.follow : undefined
    )
  }
  const walk = (s: Keyed<M, A>, path: string, blended: boolean): void => {
    switch (s._tag) {
      case "Fixed":
      case "Switch":
        return addPoint(s, blended)
      case "DropTarget": {
        if (leaves.has(s.state.key)) return
        const box = boxOf(mainMark(scene, s.zone))
        const geom = {
          _tag: "Zone" as const,
          zone: s.zone,
          zoneIn: s.in,
          box: s.in === "start" ? box : undefined,
          effBox: box
        }
        return addLeaf(s.state, geom, false)
      }
      case "Vary":
        return void varies.set(path, varyOf(s, path, start))
      case "Closest":
      case "Between":
      case "Custom":
        return Array.forEach(s.nodes, (c, i) => walk(c, `${path}.${i}`, blended || s._tag === "Between"))
      case "WhenFar":
        walk(s.node, `${path}.s`, blended)
        return walk(s.background, `${path}.b`, blended)
      case "Chaining":
        chains = true
        return walk(s.node, path, blended)
      case "Floating":
      case "OnDrop":
      case "During":
      case "Transition":
        return walk(s.node, path, blended)
      default:
        return s satisfies never
    }
  }
  walk(options.root, "", false)
  const memory: Memory<M, A> = {
    model,
    scene,
    part,
    grab,
    root: options.root,
    leaves,
    list: [...leaves.values()],
    varies,
    winners: new Map(),
    check: options.check,
    keep: options.keep ?? 8,
    chains,
    blend: options.blend,
    blends: new Map(),
    before: options.before,
    beforeKeys: options.beforeKeys ?? [],
    chain: options.chain,
    heldAfter: options.heldAfter,
    feel: options.feel ?? FEEL,
    solver: options.solver ?? levenbergMarquardt,
    pointer: at,
    shown: emptyShown()
  }
  memory.shown = decide(memory, at, true)
  return memory
}

interface MatchResult<M, A> {
  readonly gap: number
  /** The nearest target anywhere below, sticky or not: what `whenFar` measures. */
  readonly near: number
  readonly area: number
  readonly active: Active<M, A>
}

const nothing = <M, A>(): MatchResult<M, A> => ({ gap: Infinity, near: Infinity, area: Infinity, active: EMPTY_ACTIVE })

/** A leaf's gap as the match sees it now: its effective target plus what it still owes, or 0 inside its zone. */
export const gapOf = <M, A>(leaf: Leaf<M, A>, p: Point): number => {
  if (leaf.status._tag === "Bad") return Infinity
  const g = leaf.geom
  if (g._tag === "Zone") return g.effBox !== undefined && inBox(g.effBox, p) ? leaf.penalty : Infinity
  return g.eff === undefined ? Infinity : hyp(g.eff, p) + leaf.penalty
}

const areaOf = <M, A>(leaf: Leaf<M, A>): number =>
  leaf.geom._tag === "Zone" && leaf.geom.effBox !== undefined
    ? leaf.geom.effBox.width * leaf.geom.effBox.height
    : Infinity

/** Checks a state before it may be shown; a state that fails never wins. */
export const checked = <M, A>(m: Memory<M, A>, leaf: Leaf<M, A>): boolean => {
  if (leaf.status._tag === "Pending") {
    const r = m.check(m.model, leaf.choice.action)
    leaf.status = r === undefined ? { _tag: "Bad" } : { _tag: "Checked", next: r.next }
  }
  return leaf.status._tag !== "Bad"
}

/** A weighted entry by its weight; `Array.max` keeps the first of equal weights. */
const BY_WEIGHT: Order.Order<readonly [unknown, number]> = /*#__PURE__*/ Order.mapInput(Order.Number, ([, w]) => w)

export const heaviestOf = <A>(list: ReadonlyArray<readonly [A, number]>): (readonly [A, number]) | undefined =>
  Array.isReadonlyArrayNonEmpty(list) ? Array.max(list, BY_WEIGHT) : undefined

export const activeLeaf = <M, A>(a: Active<M, A>): Leaf<M, A> | undefined =>
  a._tag === "Leaf" || a._tag === "Blended" ? a.leaf : undefined

const sameActive = <M, A>(a: Active<M, A>, b: Active<M, A>): boolean => {
  if (a._tag !== b._tag) return false
  switch (a._tag) {
    case "Empty":
      return true
    case "Leaf":
      return b._tag === "Leaf" && a.leaf === b.leaf
    case "Vary":
      return b._tag === "Vary" && a.vary === b.vary
    case "Blended":
      return b._tag === "Blended" && a.leaf === b.leaf
    default:
      return a satisfies never
  }
}

/** The state the pointer is matched to under the targets in force. `commit` keeps winners and checks. */
export const decide = <M, A>(m: Memory<M, A>, p: Point, commit: boolean): Shown<M, A> => {
  const mods: {
    far: string
    floating: boolean
    snap: number | undefined
    onDrop: Array<(choice: Choice<A>, model: M) => Choice<A>>
    during: Array<(scene: Scene.Scene, preview: Preview<A>) => Scene.Scene>
    chaining: boolean
  } = { far: "", floating: false, snap: undefined, onDrop: [], during: [], chaining: false }
  const stateResult = (s: StateNode<M, A, Choice<A>>): MatchResult<M, A> => {
    const leaf = m.leaves.get(s.state.key)
    if (leaf === undefined) return nothing()
    const gap = gapOf(leaf, p)
    return { gap, near: gap, area: areaOf(leaf), active: { _tag: "Leaf", leaf } }
  }
  const evalVary = (s: VaryNode<Choice<A>>, path: string): MatchResult<M, A> => {
    const v = m.varies.get(path)
    if (v === undefined) return nothing()
    const q = kept(m, v, solve(v, p, m.solver))
    if (commit && q !== v.params) {
      v.params = q
      v.choice = s.state(q)
      // The first render, at the start's numbers, calibrates the guess; it is not displaced by a newer solution.
      if (v.scene !== undefined || v.wanted === undefined) v.wanted = q
    }
    const at = predict(v, q) ?? v.grab ?? v.anchor?.grab
    const gap = at === undefined ? Infinity : hyp(at, p)
    return { gap, near: gap, area: Infinity, active: { _tag: "Vary", vary: v } }
  }
  /**
   * The nearest result, ties to the smaller zone; the one shown keeps winning within the stickiness, and outright
   * while it is within `lockPast` of the pointer. Both are scene px.
   */
  const pick = (
    results: ReadonlyArray<MatchResult<M, A>>,
    path: string,
    stickiness: number,
    lockPast = 0
  ): number => {
    let best = -1
    let gap = Infinity
    let area = Infinity
    for (let i = 0; i < results.length; i++) {
      const r = results[i]
      if (r === undefined || r.gap === Infinity || r.gap > gap || (r.gap === gap && r.area >= area)) continue
      best = i
      gap = r.gap
      area = r.area
    }
    const was = m.winners.get(path)
    const w = was === undefined ? undefined : results[was]
    const b = results[best]
    if (was !== undefined && w !== undefined && w.gap !== Infinity && w.gap <= lockPast) return was
    return was !== undefined && w !== undefined && b !== undefined && w.gap !== Infinity && w.gap - b.gap < stickiness
      ? was
      : best
  }
  const leafAt = (r: MatchResult<M, A> | undefined): Leaf<M, A> | undefined =>
    r === undefined ? undefined : activeLeaf(r.active)
  const evalClosest = (s: Extract<Keyed<M, A>, { readonly _tag: "Closest" }>, path: string): MatchResult<M, A> => {
    const results = Array.map(s.nodes, (c, i) => (isState(c) ? stateResult(c) : evaluate(c, `${path}.${i}`)))
    const [stickiness, lockPast] = [s.stickiness * m.feel.scale, (s.lockPast ?? 0) * m.feel.scale]
    let best = pick(results, path, stickiness, lockPast)
    // A state is checked before it is first shown; one that fails is out, and the next nearest is tried.
    for (
      let leaf = leafAt(results[best]);
      commit && leaf !== undefined && !checked(m, leaf);
      leaf = leafAt(results[best])
    ) {
      results[best] = nothing()
      best = pick(results, path, stickiness, lockPast)
    }
    if (commit && best >= 0) m.winners.set(path, best)
    let near = Infinity
    for (const r of results) near = Math.min(near, r.near)
    const won = results[best]
    return won === undefined ? { ...nothing(), near } : { ...won, near }
  }
  const evalBetween = (s: Extract<Keyed<M, A>, { readonly _tag: "Between" }>, path: string): MatchResult<M, A> => {
    const results = Array.map(s.nodes, (c, i) => evaluate(c, `${path}.${i}`))
    let total = 0
    let near = Infinity
    let gap = Infinity
    const weights: Array<readonly [Leaf<M, A>, number]> = []
    const live: Array<readonly [Leaf<M, A>, number]> = []
    for (const r of results) {
      near = Math.min(near, r.near)
      gap = Math.min(gap, r.gap)
      const leaf = activeLeaf(r.active)
      if (leaf === undefined || r.gap === Infinity || leafScene(leaf) === undefined || (commit && !checked(m, leaf))) {
        continue
      }
      live.push([leaf, r.gap])
    }
    // Every target a point: the hull and its Delaunay triangles weigh them, exact at each target. Else (a zone among
    // them) inverse distance to the power `sharpness`.
    const points = Array.flatMap(live, ([l]) => (l.geom._tag === "Point" && l.geom.eff !== undefined ? [l.geom.eff] : []))
    const byPoint = new Map<string, number>()
    const distinct: Array<Point> = []
    for (const q of points) {
      const k = `${q.x},${q.y}`
      if (!byPoint.has(k)) byPoint.set(k, distinct.push(q) - 1)
    }
    const hull = points.length === live.length && distinct.length > 1 ? Between.weightsAt(distinct, p) : undefined
    const shared = new Map<number, number>()
    for (const q of points) {
      const i = byPoint.get(`${q.x},${q.y}`) ?? 0
      shared.set(i, (shared.get(i) ?? 0) + 1)
    }
    Array.forEach(live, ([leaf, g], j) => {
      const q = points[j]
      const i = q === undefined ? undefined : byPoint.get(`${q.x},${q.y}`)
      const w = hull !== undefined && i !== undefined
        ? (leaf.fade * (hull[i] ?? 0)) / (shared.get(i) ?? 1)
        : leaf.fade / Math.max(1e-6, g) ** s.sharpness
      if (w > 0) {
        weights.push([leaf, w])
        total += w
      }
    })
    const heaviest = heaviestOf(weights)
    if (total === 0 || heaviest === undefined) return { ...nothing(), near }
    const shares = Array.map(weights, ([l, w]) => [l, w / total] as const)
    return {
      gap,
      near,
      area: Infinity,
      active: { _tag: "Blended", leaf: heaviest[0], weights: shares, blend: joined(path, shares) }
    }
  }
  /** The `between`'s blend by the target's join: a new state wanted where the weights have moved. */
  const joined = (path: string, shares: ReadonlyArray<readonly [Leaf<M, A>, number]>): BlendMemory<A> | undefined => {
    if (m.blend === undefined) return undefined
    const known = m.blends.get(path)
    if (!commit) return known
    const b = known ?? { choice: undefined, wanted: undefined, scene: undefined }
    m.blends.set(path, b)
    const choice = joinedChoice(m, shares)
    if (choice !== undefined && choice.key !== b.choice?.key) [b.choice, b.wanted] = [choice, choice]
    return b
  }
  /** A custom operator picks among its children by what it sees of them: their distances, in screen px. */
  const evalCustom = (s: Extract<Keyed<M, A>, { readonly _tag: "Custom" }>, path: string): MatchResult<M, A> => {
    const results = Array.map(s.nodes, (c, i) => (isState(c) ? stateResult(c) : evaluate(c, `${path}.${i}`)))
    const scale = m.feel.scale
    const i = s.choose({ pointer: p, distances: Array.map(results, (r) => r.gap / scale), shown: m.winners.get(path) })
    let near = Infinity
    for (const r of results) near = Math.min(near, r.near)
    const won = i === undefined ? undefined : results[i]
    const leaf = won === undefined ? undefined : activeLeaf(won.active)
    if (won === undefined || (commit && leaf !== undefined && !checked(m, leaf))) return { ...nothing(), near }
    if (commit && i !== undefined) m.winners.set(path, i)
    return { ...won, near }
  }
  const evaluate = (s: Keyed<M, A>, path: string): MatchResult<M, A> => {
    switch (s._tag) {
      case "Fixed":
      case "Switch":
      case "DropTarget":
        return stateResult(s)
      case "Vary":
        return evalVary(s, path)
      case "Closest":
        return evalClosest(s, path)
      case "Between":
        return evalBetween(s, path)
      case "WhenFar": {
        // Hysteresis: the background takes over past `gapOut` and hands back inside `gapIn`, so a pointer on the
        // boundary never chatters between the two.
        const r = evaluate(s.node, `${path}.s`)
        const wasFar = m.shown.far.includes(`${path};`)
        if (r.near <= (wasFar ? s.gapIn : s.gapOut) * m.feel.scale) return r
        mods.far += `${path};`
        return evaluate(s.background, `${path}.b`)
      }
      case "Custom":
        return evalCustom(s, path)
      case "Floating":
        mods.floating = true
        if (s.snap !== undefined) mods.snap ??= s.snap * m.feel.scale
        return evaluate(s.node, path)
      case "OnDrop": {
        // Post-order push so inner `onDrop` runs before outer (#13).
        const res = evaluate(s.node, path)
        mods.onDrop.push(s.f)
        return res
      }
      case "During": {
        // Post-order push so inner `during` runs before outer (#13).
        const res = evaluate(s.node, path)
        mods.during.push(s.f)
        return res
      }
      case "Chaining":
        mods.chaining = true
        return evaluate(s.node, path)
      case "Transition":
        return evaluate(s.node, path)
      default:
        return s satisfies never
    }
  }
  const r = evaluate(m.root, "")
  return { active: r.active, ...mods }
}

/** A pointer move: the targets glide by the distance travelled, then the match runs. Plain, O(states). */
export const step = <M, A>(m: Memory<M, A>, p: Point): void => {
  if (!glide(m, p)) return
  m.shown = decide(m, p, true)
  adoptPending(m)
}

const toward = (from: Point, to: Point, d: number): Point => {
  const left = hyp(from, to)
  return left <= d ? to : { x: from.x + ((to.x - from.x) * d) / left, y: from.y + ((to.y - from.y) * d) / left }
}

/** The pointer moved: every gliding target moves toward its render by the distance travelled. */
export const glide = <M, A>(m: Memory<M, A>, p: Point): boolean => {
  if (!isFinitePoint(p)) return false
  const moved = hyp(p, m.pointer)
  // Hand tremor (a move under `jitter`) changes nothing: the pointer stays where it was matched.
  if (!globalThis.Number.isFinite(moved) || moved === 0 || moved < m.feel.jitter) return false
  m.pointer = p
  // A flick pays a third of the admission at most: a render never lands whole in one step, however far it went.
  const d = Math.min(moved, m.feel.admit / 3)
  for (const leaf of m.list) {
    if (leaf.penalty > 0) leaf.penalty = Math.max(0, leaf.penalty - d)
    if (leaf.fade < 1 && leafScene(leaf) !== undefined) leaf.fade = Math.min(1, leaf.fade + d / m.feel.admit)
    const g = leaf.geom
    if (g._tag === "Point") {
      if (g.target !== undefined && g.eff !== undefined && g.eff !== g.target) g.eff = toward(g.eff, g.target, d)
    } else if (g.box !== undefined && g.effBox !== undefined && g.effBox !== g.box) {
      g.effBox = glideBox(g.effBox, g.box, d)
    }
  }
  return true
}

const owes = <M, A>(l: Leaf<M, A>): boolean => {
  if (l.blended) return false
  if (l.penalty > 0) return true
  const g = l.geom
  return g._tag === "Point" ? g.target !== undefined && g.eff !== g.target : g.box !== undefined && g.effBox !== g.box
}

/** Targets still gliding are adopted the moment adopting them no longer changes the match: nearest first, a few. */
export const adoptPending = <M, A>(m: Memory<M, A>): void => {
  // The 8 nearest in one pass, each gap read once: a step never sorts every state.
  const near: Array<{ readonly gap: number; readonly leaf: Leaf<M, A> }> = []
  for (const leaf of m.list) {
    if (!owes(leaf)) continue
    const gap = gapOf(leaf, m.pointer)
    if (near.length === 8) {
      if (gap >= (near[7]?.gap ?? Infinity)) continue
      near.pop()
    }
    let i = near.length
    while (i > 0 && (near[i - 1]?.gap ?? 0) > gap) i--
    near.splice(i, 0, { gap, leaf })
  }
  for (const { leaf } of near) adopt(m, leaf)
}

export const snappedOf = <M, A>(m: Memory<M, A>, s: Shown<M, A>): boolean => {
  if (s.snap === undefined) return false
  const leaf = activeLeaf(s.active)
  return leaf?.geom._tag === "Point" && leaf.geom.eff !== undefined && hyp(leaf.geom.eff, m.pointer) <= s.snap
}

/**
 * Takes a landed target at once when the match at the pointer stays as it is (the same state shown, snapped or
 * not), so nothing shown moves; otherwise it keeps gliding at the pointer's pace. A blend's targets only glide.
 */
export const adopt = <M, A>(m: Memory<M, A>, leaf: Leaf<M, A>): void => {
  if (leaf.blended) return
  const g = leaf.geom
  const penalty = leaf.penalty
  const savedEff = g._tag === "Point" ? g.eff : undefined
  const savedBox = g._tag === "Zone" ? g.effBox : undefined
  if (g._tag === "Point") {
    if (g.target !== undefined) g.eff = g.target
  } else if (g.box !== undefined) {
    g.effBox = g.box
  }
  leaf.penalty = 0
  const d = decide(m, m.pointer, false)
  const s = m.shown
  if (sameActive(d.active, s.active) && d.far === s.far && snappedOf(m, d) === snappedOf(m, s)) return
  if (g._tag === "Point") g.eff = savedEff
  else g.effBox = savedBox
  leaf.penalty = penalty
}

const glideBox = (a: Box, b: Box, d: number): Box => {
  const t = (from: number, to: number) => (Math.abs(to - from) <= d ? to : from + Number.sign(to - from) * d)
  const x0 = t(a.x, b.x)
  const y0 = t(a.y, b.y)
  const x1 = t(a.x + a.width, b.x + b.width)
  const y1 = t(a.y + a.height, b.y + b.height)
  return x0 === b.x && y0 === b.y && x1 === b.x + b.width && y1 === b.y + b.height
    ? b
    : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}
