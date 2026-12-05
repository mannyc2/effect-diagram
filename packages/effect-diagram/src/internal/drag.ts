/**
 * The drag algebra's plain core (L-plain): specs as data, a drag's memory, the match per pointer move, the glide that
 * admits each landed render at the pointer's pace, the blend and the `vary` solve. The engine
 * (`internal/dragStart.ts`) only schedules: it renders the leaves this module ranks and hands each scene to `land`.
 */
import * as Pipeable from "effect/Pipeable"
import type { Choice, Frame, Spec } from "../Drag.ts"
import type * as Motion from "../Motion.ts"
import type * as Scene from "../Scene.ts"
import type * as Plain from "./patch.ts"
import * as Scenes from "./scene.ts"

type Point = Scene.Point
type Box = Scene.Box
type Mark = Scene.Mark
type Params = ReadonlyArray<number>

export const SpecTypeId = "~effect-diagram/Drag/Spec" as const

export interface VaryNode {
  readonly _tag: "Vary"
  readonly params: Params
  readonly state: (params: Params) => Choice
  readonly constraint?: ((params: Params) => Params) | undefined
  readonly guess?: ((params: Params) => Point) | undefined
  readonly step?: Params | undefined
}

export type Node<M> =
  | { readonly _tag: "Fixed"; readonly state: Choice; readonly guess?: Point | undefined }
  | VaryNode
  | { readonly _tag: "DropTarget"; readonly zone: string; readonly state: Choice; readonly in: "state" | "start" }
  | { readonly _tag: "Closest"; readonly nodes: ReadonlyArray<Node<M>>; readonly stickiness: number }
  | { readonly _tag: "Between"; readonly nodes: ReadonlyArray<Node<M>>; readonly sharpness: number }
  | { readonly _tag: "WhenFar"; readonly node: Node<M>; readonly background: Node<M>; readonly gap: number }
  | { readonly _tag: "Switch"; readonly state: Choice; readonly follow: (model: M) => Spec<M> }
  | { readonly _tag: "Floating"; readonly node: Node<M>; readonly snap?: number | undefined }
  | { readonly _tag: "OnDrop"; readonly node: Node<M>; readonly f: (choice: Choice, model: M) => Choice }
  | { readonly _tag: "During"; readonly node: Node<M>; readonly f: (scene: Scene.Scene, frame: Frame) => Scene.Scene }
  | { readonly _tag: "Chaining"; readonly node: Node<M> }
  | {
    readonly _tag: "Transition"
    readonly node: Node<M>
    readonly which: "drop" | "branch"
    readonly options: Motion.TransitionOptions
  }

/** A spec is its node behind the public interface. */
export class SpecImpl<M> extends Pipeable.Class implements Spec<M> {
  readonly node: Node<M>
  constructor(node: Node<M>) {
    super()
    this.node = node
  }
  [SpecTypeId](model: M): M {
    return model
  }
}

export const make = <M>(node: Node<M>): Spec<M> => new SpecImpl(node)
const none = <M>(): Node<M> => ({ _tag: "Closest", nodes: [], stickiness: 0 })
export const nodeOf = <M>(spec: Spec<M>): Node<M> => (spec instanceof SpecImpl ? spec.node : none())

// ---------------------------------------------------------------------------------------------------------------
// Memory
// ---------------------------------------------------------------------------------------------------------------

/** Every number in px. The pointer pays for a landed render: it is admitted over this much travel. */
export const ADMIT = 64

/** One discrete state of the spec, with what is known of its target. */
export interface Leaf<M> {
  readonly key: string
  readonly choice: Choice
  readonly zone: string | undefined
  readonly zoneIn: "state" | "start"
  readonly follow: ((model: M) => Spec<M>) | undefined
  /** The part's key once the state is drawn (a line keyed by its ends changes key when an end moves). */
  readonly part: string
  /** Where the grabbed point sits in the state's render; for a zone, the zone's box. */
  target: Point | undefined
  box: Box | undefined
  /** What the match uses: the guess, gliding toward `target` as the pointer travels. */
  eff: Point | undefined
  effBox: Box | undefined
  /** Distance added to a state drawn with no guess, paid off by travel: it enters from far away. */
  penalty: number
  /** For `between`: how far the weight has faded in, 0 to 1. */
  fade: number
  /** Under a `between`, whose picture moves with every target: its targets only glide. */
  blended: boolean
  check: "unknown" | "ok" | "bad"
  /** The checked model, until its render lands (kept for a switch to go on from). */
  next: M | undefined
  scene: Scene.Scene | undefined
  used: number
  drawn: boolean
}

interface VaryMemory {
  readonly key: string
  readonly node: VaryNode
  params: Params
  /** The grabbed point's offset from `guess`, as the last landed render showed it. */
  offset: Point
  choice: Choice
  scene: Scene.Scene | undefined
  sceneParams: Params | undefined
  grab: Point | undefined
  wanted: Params | undefined
  /** With no `guess`: the grabbed point's slope per number (Broyden), through `anchor`, the last landed render. */
  slope: Array<Point | undefined>
  anchor: { readonly params: Params; readonly grab: Point } | undefined
}

/** The check a state passes before it may be shown: the next model, or undefined. */
export interface Check<M> {
  (model: M, patch: Plain.Patch): { readonly next: M } | undefined
}

export interface Grab {
  /** Where the press fell in the part's main mark, 0 to 1 on each axis; or the line's end it holds. */
  readonly u: number
  readonly v: number
  readonly end: "from" | "to" | undefined
}

export interface Memory<M> {
  readonly model: M
  readonly scene: Scene.Scene
  readonly part: string
  readonly grab: Grab
  readonly root: Node<M>
  readonly leaves: Map<string, Leaf<M>>
  readonly list: Array<Leaf<M>>
  readonly varies: Map<string, VaryMemory>
  readonly winners: Map<string, number>
  readonly check: Check<M>
  readonly keep: number
  /** The spec goes on from its states (`withChaining`): every leaf keeps its model. */
  readonly chains: boolean
  /** The drop's patch so far, when a switch has moved the start. */
  readonly before: Plain.Patch
  readonly beforeKeys: ReadonlyArray<string>
  pointer: Point
  tick: number
  shown: Shown<M>
}

/** What a frame shows, before its scene is composed. */
interface Shown<M> {
  readonly leaf?: Leaf<M> | undefined
  readonly vary?: VaryMemory | undefined
  readonly weights?: ReadonlyArray<readonly [Leaf<M>, number]> | undefined
  readonly floating: boolean
  readonly snap?: number | undefined
  readonly during: ReadonlyArray<(scene: Scene.Scene, frame: Frame) => Scene.Scene>
  readonly onDrop: ReadonlyArray<(choice: Choice, model: M) => Choice>
  readonly chaining: boolean
  /** Which `whenFar` backgrounds are on, by path: part of the match, so adopting a target never flips one. */
  readonly far: string
}

const emptyShown = { floating: false, during: [], onDrop: [], chaining: false, far: "" } as const

// A step measures every state's gap: the square root is several times faster than Math.hypot, and pixels never
// overflow it.
export const hyp = (a: Point, b: Point): number => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2)
const inBox = (b: Box, p: Point) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height
const boxOf = (m: Mark | undefined): Box | undefined => (m === undefined ? undefined : Scenes.bounds([m]))

/** A part's main mark: the mark named as the part, else its first node or series mark (a commit's dot, a bar). */
export const mainMark = (scene: Scene.Scene, part: string): Mark | undefined => mainMarks(scene).get(part)

/** Every part's main mark, in one pass and in the scene's order. */
export const mainMarks = (scene: Scene.Scene): Map<string, Mark> => {
  const out = new Map<string, Mark>()
  for (const m of scene.marks) {
    if (m.part === undefined) continue
    if (m.id === m.part || ((m.role === "node" || m.role === "series") && !out.has(m.part))) out.set(m.part, m)
  }
  return out
}

/** Where the grabbed point sits in a scene. */
export const grabIn = (scene: Scene.Scene, part: string, grab: Grab): Point | undefined => {
  const m = mainMark(scene, part)
  if (m === undefined) return undefined
  if (grab.end !== undefined && m._tag === "Path") {
    const p = m.outline.points
    const i = grab.end === "from" ? 0 : p.length - 2
    return { x: p[i] ?? 0, y: p[i + 1] ?? 0 }
  }
  const b = Scenes.bounds([m])
  return { x: b.x + grab.u * b.width, y: b.y + grab.v * b.height }
}

/**
 * Where a press fell on a part: a line's end, when the part has ends (`ends`) and is drawn as an open line; else its
 * box (a closed outline, such as a Sankey band, is a shape: a press on it holds the shape, for a value drag).
 */
export const grabOf = (scene: Scene.Scene, part: string, at: Point, ends = true): Grab => {
  const m = mainMark(scene, part)
  if (m?._tag === "Path" && !m.outline.closed && ends) {
    const p = m.outline.points
    const from = { x: p[0] ?? 0, y: p[1] ?? 0 }
    const to = { x: p[p.length - 2] ?? 0, y: p[p.length - 1] ?? 0 }
    return { u: 0, v: 0, end: hyp(at, from) <= hyp(at, to) ? "from" : "to" }
  }
  const b = boxOf(m) ?? { x: at.x, y: at.y, width: 0, height: 0 }
  const rel = (d: number, size: number) => (size <= 0 ? 0.5 : Math.min(1, Math.max(0, d / size)))
  return { u: rel(at.x - b.x, b.width), v: rel(at.y - b.y, b.height), end: undefined }
}

/** The part's key after a patch: a line keyed `from->to` follows a moved end. */
export const partAfter = (part: string, choice: Choice): string => {
  const slash = part.indexOf("/")
  const id = part.slice(slash + 1)
  const arrow = id.indexOf("->")
  const op = choice.patch[0]
  if (arrow < 0 || choice.gesture !== "end" || op === undefined || op.op === "remove") return part
  const to = String(op.value)
  return op.path.endsWith("/from")
    ? `${part.slice(0, slash)}/${to}->${id.slice(arrow + 2)}`
    : `${part.slice(0, slash + 1)}${id.slice(0, arrow)}->${to}`
}

const varyOf = (node: VaryNode, key: string, start: Point | undefined): VaryMemory => ({
  key,
  node,
  params: node.params,
  offset: { x: 0, y: 0 },
  choice: node.state(node.params),
  scene: undefined,
  sceneParams: undefined,
  grab: undefined,
  // With no guess the slope is read first: the state nudged along each number, one render each.
  wanted: node.guess === undefined ? reading(node, 0) : node.params,
  slope: node.params.map(() => undefined),
  anchor: node.guess === undefined && start !== undefined ? { params: node.params, grab: start } : undefined
})

const nudged = (node: VaryNode, i: number, sign: number, shift = 1): Params =>
  node.params.map((x, j) => (j === i ? x + sign * shift * (node.step?.[j] ?? 8) : x))

/** The nudge a slope is read off: one step on, or back where on leaves the constraint (a point at its edge). */
const reading = (node: VaryNode, i: number): Params => {
  const on = nudged(node, i, 1)
  return node.constraint === undefined || node.constraint(on).every((c) => c <= 1e-9) ? on : nudged(node, i, -1)
}

/** Builds a drag's memory: one leaf per discrete state, with its guess; nothing is drawn. Plain, O(states). */
export const press = <M>(options: {
  readonly model: M
  readonly scene: Scene.Scene
  readonly part: string
  readonly at: Point
  readonly root: Node<M>
  readonly check: Check<M>
  readonly keep?: number | undefined
  readonly grab?: Grab | undefined
  readonly before?: Plain.Patch | undefined
  readonly beforeKeys?: ReadonlyArray<string> | undefined
}): Memory<M> => {
  const { model, scene, part } = options
  const grab = options.grab ?? grabOf(scene, part, options.at)
  const start = grabIn(scene, part, grab)
  const leaves = new Map<string, Leaf<M>>()
  const varies = new Map<string, VaryMemory>()
  let chains = false
  const addLeaf = (
    choice: Choice,
    blended: boolean,
    guess?: Point,
    follow?: (model: M) => Spec<M>,
    zone?: string,
    zoneIn: "state" | "start" = "state",
    box?: Box
  ): void => {
    const stay = choice.patch.length === 0 && zone === undefined
    leaves.set(choice.key, {
      key: choice.key,
      choice,
      zone,
      zoneIn,
      follow,
      part: partAfter(part, choice),
      target: stay ? start : undefined,
      box: zoneIn === "start" ? box : undefined,
      eff: stay ? start : guess,
      effBox: box,
      penalty: 0,
      fade: stay ? 1 : 0,
      blended,
      check: choice.patch.length === 0 ? "ok" : "unknown",
      next: stay ? model : undefined,
      scene: stay ? scene : undefined,
      used: 0,
      drawn: stay
    })
  }
  const walk = (s: Node<M>, path: string, blended: boolean): void => {
    switch (s._tag) {
      case "Fixed":
      case "Switch": {
        const known = leaves.get(s.state.key)
        if (known !== undefined) return void (known.blended ||= blended)
        return addLeaf(
          s.state,
          blended,
          s._tag === "Fixed" ? s.guess : undefined,
          s._tag === "Switch" ? s.follow : undefined
        )
      }
      case "DropTarget":
        if (!leaves.has(s.state.key)) {
          addLeaf(s.state, false, undefined, undefined, s.zone, s.in, boxOf(mainMark(scene, s.zone)))
        }
        return
      case "Vary":
        return void varies.set(path, varyOf(s, path, start))
      case "Closest":
      case "Between":
        return s.nodes.forEach((c, i) => walk(c, `${path}.${i}`, blended || s._tag === "Between"))
      case "WhenFar":
        walk(s.node, `${path}.s`, blended)
        return walk(s.background, `${path}.b`, blended)
      default:
        chains ||= s._tag === "Chaining"
        return walk(s.node, path, blended)
    }
  }
  walk(options.root, "", false)
  const memory: Memory<M> = {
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
    before: options.before ?? [],
    beforeKeys: options.beforeKeys ?? [],
    pointer: options.at,
    tick: 0,
    shown: emptyShown
  }
  memory.shown = decide(memory, options.at, true)
  return memory
}

// ---------------------------------------------------------------------------------------------------------------
// The match
// ---------------------------------------------------------------------------------------------------------------

interface Result<M> {
  readonly gap: number
  /** The nearest target anywhere below, sticky or not: what `whenFar` measures. */
  readonly near: number
  readonly area: number
  readonly leaf?: Leaf<M> | undefined
  readonly vary?: VaryMemory | undefined
  readonly weights?: ReadonlyArray<readonly [Leaf<M>, number]> | undefined
}

const nothing = { gap: Infinity, near: Infinity, area: Infinity } as const

/** A leaf's gap as the match sees it now: its effective target plus what it still owes, or 0 inside its zone. */
export const gapOf = <M>(leaf: Leaf<M>, p: Point): number => {
  if (leaf.check === "bad") return Infinity
  if (leaf.zone !== undefined) return leaf.effBox !== undefined && inBox(leaf.effBox, p) ? leaf.penalty : Infinity
  return leaf.eff === undefined ? Infinity : hyp(leaf.eff, p) + leaf.penalty
}

const areaOf = <M>(leaf: Leaf<M>) => (leaf.effBox === undefined ? Infinity : leaf.effBox.width * leaf.effBox.height)

/** Checks a state before it may be shown; a state that fails never wins. */
const checked = <M>(m: Memory<M>, leaf: Leaf<M>): boolean => {
  if (leaf.check === "unknown") {
    const r = m.check(m.model, leaf.choice.patch)
    leaf.check = r === undefined ? "bad" : "ok"
    leaf.next = r?.next
  }
  return leaf.check === "ok"
}

/** Where a vary's grabbed point sits at some numbers, as far as is known without drawing them. */
const predict = (v: VaryMemory, q: Params): Point | undefined => {
  const guess = v.node.guess
  if (guess !== undefined) {
    const g = guess(q)
    return { x: g.x + v.offset.x, y: g.y + v.offset.y }
  }
  const a = v.anchor
  if (a === undefined || v.slope.some((s) => s === undefined)) return undefined
  let x = a.grab.x
  let y = a.grab.y
  v.slope.forEach((s, i) => {
    const d = (q[i] ?? 0) - (a.params[i] ?? 0)
    x += (s?.x ?? 0) * d
    y += (s?.y ?? 0) * d
  })
  return { x, y }
}

/** Solves A·x = b for a few unknowns, by elimination with pivoting; a singular system gives no step. */
const linear = (A: Array<Array<number>>, b: Array<number>): Array<number> => {
  const n = b.length
  const rows = A.map((row, i) => [...row, b[i] ?? 0])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(rows[r]?.[c] ?? 0) > Math.abs(rows[p]?.[c] ?? 0)) p = r
    const pivot = rows[p]
    const here = rows[c]
    if (pivot === undefined || here === undefined || Math.abs(pivot[c] ?? 0) < 1e-12) return b.map(() => 0)
    rows[c] = pivot
    rows[p] = here
    for (let r = 0; r < n; r++) {
      const row = rows[r]
      if (r === c || row === undefined) continue
      const f = (row[c] ?? 0) / (pivot[c] ?? 1)
      for (let k = c; k <= n; k++) row[k] = (row[k] ?? 0) - f * (pivot[k] ?? 0)
    }
  }
  return rows.map((row, i) => (row[n] ?? 0) / (row[i] ?? 1))
}

/** The numbers that put the grabbed point under `p`: Gauss-Newton on the prediction, then the constraint. */
const solve = (v: VaryMemory, p: Point): Params => {
  if (predict(v, v.params) === undefined) return v.params
  let q = [...v.params]
  for (let it = 0; it < 4; it++) {
    const g0 = predict(v, q) ?? p
    const rx = p.x - g0.x
    const ry = p.y - g0.y
    const J = q.map((x, i) => {
      const h = 1e-3 * Math.max(1, Math.abs(x))
      const g1 = predict(v, q.map((y, j) => (j === i ? y + h : y))) ?? g0
      return [(g1.x - g0.x) / h, (g1.y - g0.y) / h] as const
    })
    const A = J.map((a, i) => J.map((b, j) => a[0] * b[0] + a[1] * b[1] + (i === j ? 1e-9 : 0)))
    const dq = linear(A, J.map((d) => d[0] * rx + d[1] * ry))
    q = q.map((x, i) => x + (dq[i] ?? 0))
    if (Math.hypot(...dq) < 1e-6) break
  }
  // A slope read off renders that saturate (a slice near the whole pie) can send a step past any number: kept.
  if (!q.every(Number.isFinite)) return v.params
  // The constraint: the farthest point on the way from the last numbers that keeps every entry at most 0; then each
  // number alone as far on toward the solution as it allows, so numbers held at one edge slide along it.
  const constraint = v.node.constraint
  const ok = (x: Params) => constraint === undefined || constraint(x).every((c) => c <= 1e-9)
  if (ok(q)) return q
  const line = (from: Params, to: Params, t: number) => from.map((x, i) => x + t * ((to[i] ?? x) - x))
  const farthest = (from: Params, to: Params): Params => {
    if (ok(to)) return to
    let lo = 0
    let hi = 1
    for (let it = 0; it < 52; it++) {
      const t = (lo + hi) / 2
      if (ok(line(from, to, t))) lo = t
      else hi = t
    }
    return line(from, to, lo)
  }
  let at = farthest(v.params, q)
  for (let i = 0; i < at.length; i++) at = farthest(at, at.map((x, j) => (j === i ? (q[i] ?? x) : x)))
  return at
}

/**
 * A vary with no constraint of its own is kept to what the check accepts, as a discrete state is: a solve whose state
 * fails it (a slice's value below 0, its Schema's floor) keeps the numbers it had, so a drop is always one it accepts.
 */
const kept = <M>(m: Memory<M>, v: VaryMemory, q: Params): Params =>
  q === v.params || v.node.constraint !== undefined || m.check(m.model, v.node.state(q).patch) !== undefined
    ? q
    : v.params

const heaviestOf = <A>(list: ReadonlyArray<readonly [A, number]>): (readonly [A, number]) | undefined =>
  list.reduce<readonly [A, number] | undefined>(
    (best, cur) => (best === undefined || cur[1] > best[1] ? cur : best),
    undefined
  )

type StateNode<M> = Extract<Node<M>, { readonly state: Choice }>
const isState = <M>(s: Node<M>): s is StateNode<M> =>
  s._tag === "Fixed" || s._tag === "Switch" || s._tag === "DropTarget"

/** The state the pointer is matched to under the targets in force. `commit` keeps winners and checks. */
export const decide = <M>(m: Memory<M>, p: Point, commit: boolean): Shown<M> => {
  const mods: {
    far: string
    floating: boolean
    snap: number | undefined
    onDrop: Array<(choice: Choice, model: M) => Choice>
    during: Array<(scene: Scene.Scene, frame: Frame) => Scene.Scene>
    chaining: boolean
  } = { far: "", floating: false, snap: undefined, onDrop: [], during: [], chaining: false }
  const stateResult = (s: StateNode<M>): Result<M> => {
    const leaf = m.leaves.get(s.state.key)
    if (leaf === undefined) return nothing
    const gap = gapOf(leaf, p)
    return { gap, near: gap, area: areaOf(leaf), leaf }
  }
  const evalVary = (s: VaryNode, path: string): Result<M> => {
    const v = m.varies.get(path)
    if (v === undefined) return nothing
    const q = kept(m, v, solve(v, p))
    if (commit && q !== v.params) {
      v.params = q
      v.choice = s.state(q)
      // The first render, at the start's numbers, calibrates the guess; it is not displaced by a newer solution.
      if (v.scene !== undefined || v.wanted === undefined) v.wanted = q
    }
    const at = predict(v, q) ?? v.grab ?? v.anchor?.grab
    const gap = at === undefined ? Infinity : hyp(at, p)
    return { gap, near: gap, area: Infinity, vary: v }
  }
  /** The nearest result, ties to the smaller zone; the one shown keeps winning within the stickiness. */
  const pick = (results: ReadonlyArray<Result<M>>, path: string, stickiness: number): number => {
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
    return was !== undefined && w !== undefined && b !== undefined && w.gap !== Infinity && w.gap - b.gap < stickiness
      ? was
      : best
  }
  const evalClosest = (s: Extract<Node<M>, { readonly _tag: "Closest" }>, path: string): Result<M> => {
    const results = s.nodes.map((c, i) => (isState(c) ? stateResult(c) : evaluate(c, `${path}.${i}`)))
    let best = pick(results, path, s.stickiness)
    // A state is checked before it is first shown; one that fails is out, and the next nearest is tried.
    for (
      let leaf = results[best]?.leaf;
      commit && leaf !== undefined && !checked(m, leaf);
      leaf = results[best]?.leaf
    ) {
      results[best] = nothing
      best = pick(results, path, s.stickiness)
    }
    if (commit && best >= 0) m.winners.set(path, best)
    let near = Infinity
    for (const r of results) near = Math.min(near, r.near)
    const won = results[best]
    return won === undefined ? { ...nothing, near } : { ...won, near }
  }
  const evalBetween = (s: Extract<Node<M>, { readonly _tag: "Between" }>, path: string): Result<M> => {
    const results = s.nodes.map((c, i) => evaluate(c, `${path}.${i}`))
    let total = 0
    let near = Infinity
    let gap = Infinity
    const weights: Array<readonly [Leaf<M>, number]> = []
    for (const r of results) {
      near = Math.min(near, r.near)
      gap = Math.min(gap, r.gap)
      const leaf = r.leaf
      if (leaf === undefined || r.gap === Infinity || leaf.scene === undefined || (commit && !checked(m, leaf))) {
        continue
      }
      const w = leaf.fade / Math.max(1e-6, r.gap) ** s.sharpness
      if (w > 0) {
        weights.push([leaf, w])
        total += w
      }
    }
    const heaviest = heaviestOf(weights)
    if (total === 0 || heaviest === undefined) return { ...nothing, near }
    return { gap, near, area: Infinity, leaf: heaviest[0], weights: weights.map(([l, w]) => [l, w / total] as const) }
  }
  const evaluate = (s: Node<M>, path: string): Result<M> => {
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
        const r = evaluate(s.node, `${path}.s`)
        if (r.near <= s.gap) return r
        mods.far += `${path};`
        return evaluate(s.background, `${path}.b`)
      }
      case "Floating":
        mods.floating = true
        if (s.snap !== undefined) mods.snap = s.snap
        break
      case "OnDrop":
        mods.onDrop.push(s.f)
        break
      case "During":
        mods.during.push(s.f)
        break
      case "Chaining":
        mods.chaining = true
        break
    }
    return evaluate(s.node, path)
  }
  const r = evaluate(m.root, "")
  return { leaf: r.leaf, vary: r.vary, weights: r.weights, ...mods }
}

/** A pointer move: the targets glide by the distance travelled, then the match runs. Plain, O(states). */
export const step = <M>(m: Memory<M>, p: Point): void => {
  if (!glide(m, p)) return
  m.shown = decide(m, p, true)
  adoptPending(m)
}

const toward = (from: Point, to: Point, d: number): Point => {
  const left = hyp(from, to)
  return left <= d ? to : { x: from.x + ((to.x - from.x) * d) / left, y: from.y + ((to.y - from.y) * d) / left }
}

/** The pointer moved: every gliding target moves toward its render by the distance travelled. */
export const glide = <M>(m: Memory<M>, p: Point): boolean => {
  const d = hyp(p, m.pointer)
  m.pointer = p
  if (d === 0) return false
  for (const leaf of m.list) {
    if (leaf.penalty > 0) leaf.penalty = Math.max(0, leaf.penalty - d)
    if (leaf.fade < 1 && leaf.scene !== undefined) leaf.fade = Math.min(1, leaf.fade + d / ADMIT)
    if (leaf.target !== undefined && leaf.eff !== undefined && leaf.eff !== leaf.target) {
      leaf.eff = toward(leaf.eff, leaf.target, d)
    }
    if (leaf.box !== undefined && leaf.effBox !== undefined && leaf.effBox !== leaf.box) {
      leaf.effBox = glideBox(leaf.effBox, leaf.box, d)
    }
  }
  return true
}

const owes = <M>(l: Leaf<M>) =>
  !l.blended &&
  (l.penalty > 0 || (l.target !== undefined && l.eff !== l.target) || (l.box !== undefined && l.effBox !== l.box))

/** Targets still gliding are adopted the moment adopting them no longer changes the match: nearest first, a few. */
export const adoptPending = <M>(m: Memory<M>): void => {
  // The 8 nearest in one pass, each gap read once: a step never sorts every state.
  const near: Array<{ readonly gap: number; readonly leaf: Leaf<M> }> = []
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

const snappedOf = <M>(m: Memory<M>, s: Shown<M>): boolean =>
  s.snap !== undefined && s.leaf?.eff !== undefined && hyp(s.leaf.eff, m.pointer) <= s.snap

/**
 * Takes a landed target at once when the match at the pointer stays as it is (the same state shown, snapped or
 * not), so nothing shown moves; otherwise it keeps gliding at the pointer's pace. A blend's targets only glide.
 */
const adopt = <M>(m: Memory<M>, leaf: Leaf<M>): void => {
  if (leaf.blended) return
  const { eff, effBox, penalty } = leaf
  if (leaf.target !== undefined) leaf.eff = leaf.target
  if (leaf.box !== undefined) leaf.effBox = leaf.box
  leaf.penalty = 0
  const d = decide(m, m.pointer, false)
  const s = m.shown
  if (d.leaf === s.leaf && d.vary === s.vary && d.far === s.far && snappedOf(m, d) === snappedOf(m, s)) return
  leaf.eff = eff
  leaf.effBox = effBox
  leaf.penalty = penalty
}

const glideBox = (a: Box, b: Box, d: number): Box => {
  const t = (from: number, to: number) => (Math.abs(to - from) <= d ? to : from + Math.sign(to - from) * d)
  const x0 = t(a.x, b.x)
  const y0 = t(a.y, b.y)
  const x1 = t(a.x + a.width, b.x + b.width)
  const y1 = t(a.y + a.height, b.y + b.height)
  return x0 === b.x && y0 === b.y && x1 === b.x + b.width && y1 === b.y + b.height
    ? b
    : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

// ---------------------------------------------------------------------------------------------------------------
// Renders landing
// ---------------------------------------------------------------------------------------------------------------

export type Job<M> = { readonly leaf: Leaf<M> } | { readonly vary: VaryMemory; readonly params: Params }

const boxGap = (b: Box, p: Point) =>
  Math.hypot(Math.max(b.x - p.x, 0, p.x - b.x - b.width), Math.max(b.y - p.y, 0, p.y - b.y - b.height))

/** How far a leaf is from the pointer, by what the match uses now: the order renders run in. */
export const distance = <M>(m: Memory<M>, leaf: Leaf<M>): number =>
  leaf.eff !== undefined ? hyp(leaf.eff, m.pointer) : leaf.effBox !== undefined ? boxGap(leaf.effBox, m.pointer) : 1e9

/** The next render: the shown state's if it has none; a vary's newest solution; else the nearest state undrawn. */
export const next = <M>(m: Memory<M>): Job<M> | undefined => {
  const shown = m.shown.leaf
  if (shown !== undefined && shown.scene === undefined && shown.check === "ok") return { leaf: shown }
  for (const v of m.varies.values()) if (v.wanted !== undefined) return { vary: v, params: v.wanted }
  let best: Leaf<M> | undefined
  let bestD = Infinity
  for (const leaf of m.list) {
    if (leaf.drawn || leaf.check === "bad") continue
    const d = distance(m, leaf)
    if (d < bestD) {
      bestD = d
      best = leaf
    }
  }
  return best === undefined ? undefined : { leaf: best }
}

/** The model a leaf's render draws, checked (again, once its model was let go); undefined when it fails. */
export const nextModel = <M>(m: Memory<M>, leaf: Leaf<M>): M | undefined => {
  if (leaf.check === "ok" && leaf.next === undefined && leaf.choice.patch.length > 0) leaf.check = "unknown"
  return checked(m, leaf) ? leaf.next : undefined
}

/**
 * A leaf's render landed: its target is read from the scene. Nothing the match uses moves until the pointer does: a
 * guessed target glides from its guess, an unguessed one enters owing `ADMIT`, and a blend's weight fades in. The
 * state's model is let go (a switch keeps it), and scenes are kept for the nearest `keep` states only.
 */
export const land = <M>(m: Memory<M>, leaf: Leaf<M>, scene: Scene.Scene | undefined): void => {
  leaf.drawn = true
  if (scene === undefined) return void (leaf.check = "bad")
  leaf.used = ++m.tick
  leaf.scene = scene
  if (leaf.follow === undefined && !m.chains) leaf.next = undefined
  if (leaf.zone !== undefined) {
    if (leaf.zoneIn === "state") {
      leaf.box = boxOf(mainMark(scene, leaf.zone))
      if (leaf.effBox === undefined && leaf.box !== undefined) {
        leaf.effBox = leaf.box
        leaf.penalty = ADMIT
      }
    }
  } else {
    leaf.target = grabIn(scene, leaf.part, m.grab)
    if (leaf.eff === undefined && leaf.target !== undefined) {
      leaf.eff = leaf.target
      leaf.penalty = ADMIT
    }
  }
  adopt(m, leaf)
  let held = 0
  let far: Leaf<M> | undefined
  let farD = -1
  for (const l of m.list) {
    if (l.scene === undefined || l.choice.patch.length === 0) continue
    held++
    const d = l === m.shown.leaf ? -1 : distance(m, l)
    if (d > farD) {
      farD = d
      far = l
    }
  }
  if (held > m.keep && far !== undefined) far.scene = undefined
}

/** A vary's render landed: the offset (or, with no guess, the slope) the next solves correct by. */
export const landVary = <M>(m: Memory<M>, v: VaryMemory, params: Params, scene: Scene.Scene | undefined): void => {
  if (v.wanted === params) v.wanted = undefined
  if (scene === undefined) return
  v.scene = scene
  v.sceneParams = params
  const g = grabIn(scene, partAfter(m.part, v.node.state(params)), m.grab)
  v.grab = g
  if (g === undefined) return
  const guess = v.node.guess
  if (guess !== undefined) {
    const at = guess(params)
    v.offset = { x: g.x - at.x, y: g.y - at.y }
    return
  }
  const a = v.anchor
  if (a === undefined) return
  const dq = params.map((x, i) => x - (a.params[i] ?? 0))
  const probe = dq.findIndex((d) => d !== 0)
  if (probe >= 0 && v.slope[probe] === undefined && dq.every((d, i) => i === probe || d === 0)) {
    // A nudge along one number: that column of the slope, read straight off.
    const d = dq[probe] ?? 1
    v.slope[probe] = { x: (g.x - a.grab.x) / d, y: (g.y - a.grab.y) / d }
    const missing = v.slope.findIndex((s) => s === undefined)
    if (missing >= 0) v.wanted = reading(v.node, missing)
    return
  }
  // Broyden: the slope corrected by what this render showed, along the step taken.
  const p = predict(v, params)
  const dd = dq.reduce((n, d) => n + d * d, 0)
  if (p !== undefined && dd > 0) {
    v.slope = v.slope.map((s, i) => ({
      x: (s?.x ?? 0) + ((g.x - p.x) * (dq[i] ?? 0)) / dd,
      y: (s?.y ?? 0) + ((g.y - p.y) * (dq[i] ?? 0)) / dd
    }))
  }
  v.anchor = { params, grab: g }
}

/**
 * When the shown state is a switch (or the spec chains) and its render has landed, the drag goes on from it: a new
 * memory whose start is that state, so what is shown stays the same state and nothing jumps.
 */
export const switched = <M>(
  m: Memory<M>,
  respec: (model: M, scene: Scene.Scene, part: string) => Node<M>
): Memory<M> | undefined => {
  const leaf = m.shown.leaf
  const model = leaf?.next
  const scene = leaf?.scene
  if (
    leaf === undefined || leaf.choice.patch.length === 0 || leaf.check !== "ok" || model === undefined ||
    scene === undefined
  ) {
    return undefined
  }
  const root = leaf.follow !== undefined
    ? nodeOf(leaf.follow(model))
    : m.shown.chaining
    ? respec(model, scene, leaf.part)
    : undefined
  if (root === undefined) return undefined
  return press({
    model,
    scene,
    part: leaf.part,
    at: m.pointer,
    root,
    check: m.check,
    keep: m.keep,
    grab: m.grab,
    before: [...m.before, ...leaf.choice.patch],
    beforeKeys: [...m.beforeKeys, leaf.key]
  })
}

// ---------------------------------------------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------------------------------------------

/** Moves a part's marks (its labels and heads too) by a delta. */
const shift = (scene: Scene.Scene, part: string, d: Point): Scene.Scene =>
  d.x === 0 && d.y === 0
    ? scene
    : { ...scene, marks: scene.marks.map((mk) => (mk.part === part ? Scenes.move(mk, d.x, d.y) : mk)) }

/** A blend of scenes, marks matched by id: numbers interpolate, anything else comes from the heaviest. */
export const blend = (weights: ReadonlyArray<readonly [Scene.Scene, number]>): Scene.Scene | undefined => {
  const heaviest = heaviestOf(weights)
  if (heaviest === undefined || weights.length === 1) return heaviest?.[0]
  const byId = weights.map(([s, w]) => [new Map(s.marks.map((mk) => [mk.id, mk] as const)), w] as const)
  const marks = heaviest[0].marks.map((mk): Mark => {
    const peers = byId.flatMap(([ids, w]) => {
      const o = ids.get(mk.id)
      return o === undefined ? [] : [[o, w] as const]
    })
    const lerp = (get: (m: Mark) => number | undefined) => {
      let sum = 0
      let wsum = 0
      for (const [o, w] of peers) {
        const v = get(o)
        if (v !== undefined) {
          sum += v * w
          wsum += w
        }
      }
      return wsum === 0 ? (get(mk) ?? 0) : sum / wsum
    }
    switch (mk._tag) {
      case "Ellipse":
        return {
          ...mk,
          cx: lerp((o) => (o._tag === "Ellipse" ? o.cx : undefined)),
          cy: lerp((o) => (o._tag === "Ellipse" ? o.cy : undefined))
        }
      case "Path": {
        const n = mk.outline.points.length
        return {
          ...mk,
          outline: {
            ...mk.outline,
            points: mk.outline.points.map((_, i) =>
              lerp((o) => (o._tag === "Path" && o.outline.points.length === n ? o.outline.points[i] : undefined))
            )
          }
        }
      }
      case "Rect": {
        const rect = (k: "x" | "y" | "width" | "height") => (o: Mark) => (o._tag === "Rect" ? o[k] : undefined)
        return {
          ...mk,
          x: lerp(rect("x")),
          y: lerp(rect("y")),
          width: lerp(rect("width")),
          height: lerp(rect("height"))
        }
      }
      default:
        return { ...mk, x: lerp((o) => ("x" in o ? o.x : undefined)), y: lerp((o) => ("y" in o ? o.y : undefined)) }
    }
  })
  return { ...heaviest[0], marks }
}

/** What a drop on the shown state does, with the start a switch moved folded in; undefined is the start. */
const choiceOf = <M>(m: Memory<M>): Choice | undefined => {
  const s = m.shown
  const base = s.vary?.choice ?? s.leaf?.choice
  const own = base === undefined || base.patch.length === 0 ? undefined : s.onDrop.reduce((c, f) => f(c, m.model), base)
  if (m.before.length === 0) return own
  if (own === undefined) {
    return { key: m.beforeKeys.join(">"), gesture: "custom", label: "", patch: m.before, layout: [] }
  }
  return { ...own, key: [...m.beforeKeys, own.key].join(">"), patch: [...m.before, ...own.patch] }
}

const progressOf = <M>(m: Memory<M>): { readonly drawn: number; readonly settled: boolean } => {
  let drawn = 0
  let settled = true
  for (const l of m.list) {
    if (l.check === "bad") continue
    if (l.drawn) drawn++
    if (!l.drawn || l.penalty > 0 || (l.zone === undefined ? l.eff !== l.target : l.effBox !== l.box)) settled = false
  }
  for (const v of m.varies.values()) if (v.wanted !== undefined) settled = false
  return { drawn, settled }
}

/** The frame the memory shows: the state's render (or the scene on screen until it lands), the part floating. */
export const frame = <M>(m: Memory<M>): Frame => {
  const s = m.shown
  const blended = s.weights === undefined
    ? undefined
    : blend(s.weights.flatMap(([l, w]) => (l.scene === undefined ? [] : [[l.scene, w] as const])))
  let scene = m.scene
  let part = m.part
  if (blended !== undefined) {
    scene = blended
    part = s.weights?.[0]?.[0].part ?? part
  } else if (s.leaf?.scene !== undefined) {
    scene = s.leaf.scene
    part = s.leaf.part
    s.leaf.used = ++m.tick
  } else if (s.vary?.scene !== undefined) {
    scene = s.vary.scene
    part = partAfter(m.part, s.vary.choice)
  }
  if (s.floating || s.vary !== undefined) {
    const g = grabIn(scene, part, m.grab)
    if (g !== undefined && !snappedOf(m, s)) scene = shift(scene, part, { x: m.pointer.x - g.x, y: m.pointer.y - g.y })
  }
  const f: Frame = {
    choice: choiceOf(m),
    scene,
    pointer: m.pointer,
    ...progressOf(m),
    states: m.list.length + m.varies.size
  }
  return s.during.length === 0 ? f : { ...f, scene: s.during.reduce((sc, fn) => fn(sc, f), scene) }
}

/** Every discrete state the spec reaches, in the walk's order; a vary adds its state nudged per number. */
export const reach = <M>(root: Node<M>, shift = 1): ReadonlyArray<Choice> => {
  const out: Array<Choice> = []
  const seen = new Set<string>()
  const add = (c: Choice) => {
    if (c.patch.length === 0 || seen.has(c.key)) return
    seen.add(c.key)
    out.push(c)
  }
  const walk = (s: Node<M>): void => {
    switch (s._tag) {
      case "Fixed":
      case "Switch":
      case "DropTarget":
        return add(s.state)
      case "Vary":
        return s.params.forEach((_, i) => {
          for (const sign of [-1, 1]) {
            const q = nudged(s, i, sign, shift)
            if (s.constraint === undefined || s.constraint(q).every((c) => c <= 0)) add(s.state(q))
          }
        })
      case "Closest":
      case "Between":
        return s.nodes.forEach(walk)
      case "WhenFar":
        walk(s.node)
        return walk(s.background)
      default:
        return walk(s.node)
    }
  }
  walk(root)
  return out
}

/** The transitions a spec asks for (`withDropTransition`, `withBranchTransition`), outermost first. */
export const transitions = <M>(
  root: Node<M>
): { drop?: Motion.TransitionOptions; branch?: Motion.TransitionOptions } => {
  const out: { drop?: Motion.TransitionOptions; branch?: Motion.TransitionOptions } = {}
  for (let s: Node<M> | undefined = root; s !== undefined && "node" in s; s = s.node) {
    if (s._tag === "Transition") out[s.which] ??= s.options
  }
  return out
}

/**
 * The keyboard: from `from`, the nearest target in the arrow's direction (within 45° of it), or undefined. A vary
 * is nudged instead, by its step (five times with Shift), as the pointer would move it.
 */
export const towards = <M>(m: Memory<M>, from: Point, dir: Point, big: boolean): Point | undefined => {
  if (m.shown.vary !== undefined || (m.list.length <= 1 && m.varies.size > 0)) {
    const step = (m.varies.values().next().value?.node.step?.[0] ?? 8) * (big ? 5 : 1)
    return { x: from.x + dir.x * step, y: from.y + dir.y * step }
  }
  let best: Point | undefined
  let bestD = Infinity
  for (const l of m.list) {
    const t = l.eff ??
      (l.effBox === undefined ? undefined : { x: l.effBox.x + l.effBox.width / 2, y: l.effBox.y + l.effBox.height / 2 })
    if (t === undefined || l.check === "bad" || l === m.shown.leaf) continue
    const along = (t.x - from.x) * dir.x + (t.y - from.y) * dir.y
    const d = hyp(t, from)
    if (along > 0.5 && along >= d * Math.SQRT1_2 && d < bestD) [bestD, best] = [d, t]
  }
  return best
}
