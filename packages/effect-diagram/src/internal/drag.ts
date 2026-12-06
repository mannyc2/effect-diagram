/**
 * The drag algebra's plain core (L-plain): specs as data, a drag's memory, the match per pointer move, the glide that
 * admits each landed render at the pointer's pace, the blend and the `vary` solve. The engine
 * (`internal/dragStart.ts`) only schedules: it renders the leaves this module ranks and hands each scene to `land`.
 */
import * as Pipeable from "effect/Pipeable"
import type { Choice, Frame, Spec } from "../Drag.ts"
import type * as Motion from "../Motion.ts"
import type * as Scene from "../Scene.ts"
import { mixMarks } from "./motion.ts"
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
// Memory (tagged state machines — no illegal flag combinations)
// ---------------------------------------------------------------------------------------------------------------

/** Every number in px. The pointer pays for a landed render: it is admitted over this much travel. */
export const ADMIT = 64

/** Target geometry of a discrete leaf: either a grabbed point (`Fixed`/`Switch`) or a mark bbox (`DropTarget`). */
export type LeafTarget =
  | { readonly _tag: "Point"; target: Point | undefined; eff: Point | undefined }
  | {
    readonly _tag: "Zone"
    readonly zone: string
    readonly zoneIn: "state" | "start"
    box: Box | undefined
    effBox: Box | undefined
  }

/** Lifecycle of a discrete leaf: replaces flat `check × next × scene × drawn` (24 combos -> 4 valid states). */
export type LeafStatus<M> =
  | { readonly _tag: "Pending" }
  | { readonly _tag: "Bad" }
  | { readonly _tag: "Checked"; readonly next: M }
  | { readonly _tag: "Drawn"; readonly scene: Scene.Scene | undefined; readonly next: M | undefined }

/** One discrete state of the spec, with what is known of its target. */
export interface Leaf<M> {
  readonly key: string
  readonly choice: Choice
  readonly geom: LeafTarget
  readonly follow: ((model: M) => Spec<M>) | undefined
  /** The part's key once the state is drawn (a line keyed by its ends changes key when an end moves). */
  readonly part: string
  /** Distance added to a state drawn with no guess, paid off by travel: it enters from far away. */
  penalty: number
  /** For `between`: how far the weight has faded in, 0 to 1. */
  fade: number
  /** Under a `between`, whose picture moves with every target: its targets only glide. */
  blended: boolean
  status: LeafStatus<M>
}

export const isDrawn = <M>(leaf: Leaf<M>): boolean => leaf.status._tag === "Drawn"
export const isBad = <M>(leaf: Leaf<M>): boolean => leaf.status._tag === "Bad"
export const leafScene = <M>(leaf: Leaf<M>): Scene.Scene | undefined =>
  leaf.status._tag === "Drawn" ? leaf.status.scene : undefined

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
  /** Bitmask per parameter axis of probe directions already tried (1 = `+step`, 2 = `-step`). */
  probed: Array<number>
  anchor: { readonly params: Params; readonly grab: Point } | undefined
}

/** The check a state passes before it may be shown: the next model, or undefined. */
export interface Check<M> {
  (model: M, patch: Plain.Patch): { readonly next: M } | undefined
}

/** Where a press fell: relative `(u, v)` in the part's main mark box, or a line's `from`/`to` end. */
export type Grab =
  | { readonly _tag: "Body"; readonly u: number; readonly v: number }
  | { readonly _tag: "End"; readonly end: "from" | "to" }

export const CENTER_GRAB: Grab = { _tag: "Body", u: 0.5, v: 0.5 }

/** Mutually exclusive match output inside `Shown<M>`. */
export type Active<M> =
  | { readonly _tag: "Empty" }
  | { readonly _tag: "Leaf"; readonly leaf: Leaf<M> }
  | { readonly _tag: "Vary"; readonly vary: VaryMemory }
  | {
    readonly _tag: "Blended"
    /** The heaviest contributing leaf (drop target). */
    readonly leaf: Leaf<M>
    readonly weights: ReadonlyArray<readonly [Leaf<M>, number]>
  }

const EMPTY_ACTIVE: Active<never> = { _tag: "Empty" }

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
  shown: Shown<M>
}

/** What a frame shows, before its scene is composed. */
interface Shown<M> {
  readonly active: Active<M>
  readonly floating: boolean
  readonly snap?: number | undefined
  readonly during: ReadonlyArray<(scene: Scene.Scene, frame: Frame) => Scene.Scene>
  readonly onDrop: ReadonlyArray<(choice: Choice, model: M) => Choice>
  readonly chaining: boolean
  /** Which `whenFar` backgrounds are on, by path: part of the match, so adopting a target never flips one. */
  readonly far: string
}

const emptyShown = <M>(): Shown<M> => ({
  active: EMPTY_ACTIVE,
  floating: false,
  during: [],
  onDrop: [],
  chaining: false,
  far: ""
})

const isFinitePoint = (p: Point): boolean => Number.isFinite(p.x) && Number.isFinite(p.y)

// A step measures every state's gap: the square root is several times faster than Math.hypot, and pixels never
// overflow it.
export const hyp = (a: Point, b: Point): number => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2)
const inBox = (b: Box, p: Point) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height
const boxOf = (m: Mark | undefined): Box | undefined => (m === undefined ? undefined : Scenes.bounds([m]))
const applyMatrix = (p: Point, t: Scene.Matrix | undefined): Point =>
  t === undefined ? p : { x: t[0] * p.x + t[2] * p.y + t[4], y: t[1] * p.x + t[3] * p.y + t[5] }

const mainMarkCache = /*#__PURE__*/ new WeakMap<Scene.Scene, Map<string, Mark>>()

/** Every part's main mark, cached per scene in the scene's order. */
export const mainMarks = (scene: Scene.Scene): Map<string, Mark> => {
  const cached = mainMarkCache.get(scene)
  if (cached !== undefined) return cached
  const out = new Map<string, Mark>()
  for (const m of scene.marks) {
    if (m.part === undefined) continue
    if (m.id === m.part || ((m.role === "node" || m.role === "series") && !out.has(m.part))) out.set(m.part, m)
  }
  mainMarkCache.set(scene, out)
  return out
}

/** A part's main mark: the mark named as the part, else its first node or series mark (a commit's dot, a bar). */
export const mainMark = (scene: Scene.Scene, part: string): Mark | undefined => mainMarks(scene).get(part)

/** Where the grabbed point sits in a scene (applying `transform` on `Path` endpoints). */
export const grabIn = (scene: Scene.Scene, part: string, grab: Grab): Point | undefined => {
  const m = mainMark(scene, part)
  if (m === undefined) return undefined
  if (grab._tag === "End") {
    if (m._tag === "Path" && m.outline.points.length >= 2) {
      const p = m.outline.points
      const i = grab.end === "from" ? 0 : p.length - 2
      return applyMatrix({ x: p[i] ?? 0, y: p[i + 1] ?? 0 }, m.transform)
    }
    const b = Scenes.bounds([m])
    return { x: b.x + 0.5 * b.width, y: b.y + 0.5 * b.height }
  }
  const b = Scenes.bounds([m])
  return { x: b.x + grab.u * b.width, y: b.y + grab.v * b.height }
}

/**
 * Where a press fell on a part: a line's end, when the part has ends (`ends`) and is drawn as an open line with
 * endpoints; else its box (a closed outline, such as a Sankey band, holds the shape for a value drag).
 */
export const grabOf = (scene: Scene.Scene, part: string, at: Point, ends = true): Grab => {
  const finite = Number.isFinite(at.x) && Number.isFinite(at.y)
  const m = mainMark(scene, part)
  if (m?._tag === "Path" && !m.outline.closed && ends && m.outline.points.length >= 2) {
    if (!finite) return { _tag: "End", end: "from" }
    const p = m.outline.points
    const from = applyMatrix({ x: p[0] ?? 0, y: p[1] ?? 0 }, m.transform)
    const to = applyMatrix({ x: p[p.length - 2] ?? 0, y: p[p.length - 1] ?? 0 }, m.transform)
    return { _tag: "End", end: hyp(at, from) <= hyp(at, to) ? "from" : "to" }
  }
  const b = boxOf(m) ?? { x: finite ? at.x : 0, y: finite ? at.y : 0, width: 0, height: 0 }
  const rel = (d: number, size: number) => (size <= 0 || !Number.isFinite(d) ? 0.5 : Math.min(1, Math.max(0, d / size)))
  return { _tag: "Body", u: rel(at.x - b.x, b.width), v: rel(at.y - b.y, b.height) }
}

/** The part's key after a patch: a line keyed `from->to` (with optional `#N` duplicate suffix) follows a moved end. */
export const partAfter = (part: string, choice: Choice, grab?: Grab): string => {
  const slash = part.indexOf("/")
  const id = part.slice(slash + 1).replace(/#\d+$/, "")
  const arrow = id.indexOf("->")
  const op = choice.patch[0]
  if (arrow < 0 || choice.gesture !== "end" || op === undefined || op.op === "remove") return part
  const to = String(op.value)
  const isFrom = grab?._tag === "End"
    ? grab.end === "from"
    : op.path.endsWith("/from") || op.path.endsWith("/source")
  const prefix = slash < 0 ? "" : `${part.slice(0, slash)}/`
  return isFrom ? `${prefix}${to}->${id.slice(arrow + 2)}` : `${prefix}${id.slice(0, arrow)}->${to}`
}

const nudged = (node: VaryNode, i: number, sign: number, shift = 1): Params =>
  node.params.map((x, j) => (j === i ? x + sign * shift * (node.step?.[j] ?? 8) : x))

const fitsConstraint = (node: VaryNode, q: Params): boolean =>
  node.constraint === undefined || node.constraint(q).every((c) => c <= 1e-9)

/** The nudge a slope is read off: `+step`, or `-step` where `+step` leaves the constraint (a point at its edge). */
const reading = (node: VaryNode, i: number, tried = 0): Params | undefined => {
  if ((tried & 1) === 0) {
    const on = nudged(node, i, 1)
    if (fitsConstraint(node, on)) return on
  }
  if ((tried & 2) === 0) {
    const back = nudged(node, i, -1)
    if (fitsConstraint(node, back)) return back
  }
  return undefined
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
  wanted: node.guess === undefined ? (node.params.length > 0 ? reading(node, 0) : undefined) : node.params,
  slope: node.params.map(() => undefined),
  probed: node.params.map(() => 0),
  anchor: node.guess === undefined && start !== undefined ? { params: node.params, grab: start } : undefined
})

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
  const rawAt = isFinitePoint(options.at) ? options.at : { x: 0, y: 0 }
  const grab = options.grab ?? grabOf(scene, part, rawAt)
  const start = grabIn(scene, part, grab)
  const at = isFinitePoint(options.at) ? options.at : (start ?? { x: 0, y: 0 })
  const leaves = new Map<string, Leaf<M>>()
  const varies = new Map<string, VaryMemory>()
  let chains = false
  const addLeaf = (
    choice: Choice,
    geom: LeafTarget,
    blended: boolean,
    follow?: (model: M) => Spec<M>
  ): void => {
    const stay = choice.patch.length === 0 && geom._tag === "Point"
    leaves.set(choice.key, {
      key: choice.key,
      choice,
      geom,
      follow,
      part: partAfter(part, choice, grab),
      penalty: 0,
      fade: stay ? 1 : 0,
      blended,
      status: stay
        ? { _tag: "Drawn", scene, next: model }
        : choice.patch.length === 0
        ? { _tag: "Checked", next: model }
        : { _tag: "Pending" }
    })
  }
  const walk = (s: Node<M>, path: string, blended: boolean): void => {
    switch (s._tag) {
      case "Fixed":
      case "Switch": {
        const known = leaves.get(s.state.key)
        if (known !== undefined) return void (known.blended ||= blended)
        const stay = s.state.patch.length === 0
        const guess = s._tag === "Fixed" ? s.guess : undefined
        return addLeaf(
          s.state,
          { _tag: "Point", target: stay ? start : undefined, eff: stay ? start : guess },
          blended,
          s._tag === "Switch" ? s.follow : undefined
        )
      }
      case "DropTarget": {
        if (leaves.has(s.state.key)) return
        const box = boxOf(mainMark(scene, s.zone))
        return addLeaf(s.state, {
          _tag: "Zone",
          zone: s.zone,
          zoneIn: s.in,
          box: s.in === "start" ? box : undefined,
          effBox: box
        }, false)
      }
      case "Vary":
        return void varies.set(path, varyOf(s, path, start))
      case "Closest":
      case "Between":
        return s.nodes.forEach((c, i) => walk(c, `${path}.${i}`, blended || s._tag === "Between"))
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
    pointer: at,
    shown: emptyShown()
  }
  memory.shown = decide(memory, at, true)
  return memory
}

// ---------------------------------------------------------------------------------------------------------------
// The match
// ---------------------------------------------------------------------------------------------------------------

interface MatchResult<M> {
  readonly gap: number
  /** The nearest target anywhere below, sticky or not: what `whenFar` measures. */
  readonly near: number
  readonly area: number
  readonly active: Active<M>
}

const nothing = <M>(): MatchResult<M> => ({ gap: Infinity, near: Infinity, area: Infinity, active: EMPTY_ACTIVE })

/** A leaf's gap as the match sees it now: its effective target plus what it still owes, or 0 inside its zone. */
export const gapOf = <M>(leaf: Leaf<M>, p: Point): number => {
  if (leaf.status._tag === "Bad") return Infinity
  const g = leaf.geom
  if (g._tag === "Zone") return g.effBox !== undefined && inBox(g.effBox, p) ? leaf.penalty : Infinity
  return g.eff === undefined ? Infinity : hyp(g.eff, p) + leaf.penalty
}

const areaOf = <M>(leaf: Leaf<M>): number =>
  leaf.geom._tag === "Zone" && leaf.geom.effBox !== undefined
    ? leaf.geom.effBox.width * leaf.geom.effBox.height
    : Infinity

/** Checks a state before it may be shown; a state that fails never wins. */
const checked = <M>(m: Memory<M>, leaf: Leaf<M>): boolean => {
  if (leaf.status._tag === "Pending") {
    const r = m.check(m.model, leaf.choice.patch)
    leaf.status = r === undefined ? { _tag: "Bad" } : { _tag: "Checked", next: r.next }
  }
  return leaf.status._tag !== "Bad"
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

const activeLeaf = <M>(a: Active<M>): Leaf<M> | undefined =>
  a._tag === "Leaf" || a._tag === "Blended" ? a.leaf : undefined

const sameActive = <M>(a: Active<M>, b: Active<M>): boolean => {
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
  const stateResult = (s: StateNode<M>): MatchResult<M> => {
    const leaf = m.leaves.get(s.state.key)
    if (leaf === undefined) return nothing()
    const gap = gapOf(leaf, p)
    return { gap, near: gap, area: areaOf(leaf), active: { _tag: "Leaf", leaf } }
  }
  const evalVary = (s: VaryNode, path: string): MatchResult<M> => {
    const v = m.varies.get(path)
    if (v === undefined) return nothing()
    const q = kept(m, v, solve(v, p))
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
  /** The nearest result, ties to the smaller zone; the one shown keeps winning within the stickiness. */
  const pick = (results: ReadonlyArray<MatchResult<M>>, path: string, stickiness: number): number => {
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
  const leafAt = (r: MatchResult<M> | undefined): Leaf<M> | undefined =>
    r === undefined ? undefined : activeLeaf(r.active)
  const evalClosest = (s: Extract<Node<M>, { readonly _tag: "Closest" }>, path: string): MatchResult<M> => {
    const results = s.nodes.map((c, i) => (isState(c) ? stateResult(c) : evaluate(c, `${path}.${i}`)))
    let best = pick(results, path, s.stickiness)
    // A state is checked before it is first shown; one that fails is out, and the next nearest is tried.
    for (
      let leaf = leafAt(results[best]);
      commit && leaf !== undefined && !checked(m, leaf);
      leaf = leafAt(results[best])
    ) {
      results[best] = nothing()
      best = pick(results, path, s.stickiness)
    }
    if (commit && best >= 0) m.winners.set(path, best)
    let near = Infinity
    for (const r of results) near = Math.min(near, r.near)
    const won = results[best]
    return won === undefined ? { ...nothing(), near } : { ...won, near }
  }
  const evalBetween = (s: Extract<Node<M>, { readonly _tag: "Between" }>, path: string): MatchResult<M> => {
    const results = s.nodes.map((c, i) => evaluate(c, `${path}.${i}`))
    let total = 0
    let near = Infinity
    let gap = Infinity
    const weights: Array<readonly [Leaf<M>, number]> = []
    for (const r of results) {
      near = Math.min(near, r.near)
      gap = Math.min(gap, r.gap)
      const leaf = activeLeaf(r.active)
      if (leaf === undefined || r.gap === Infinity || leafScene(leaf) === undefined || (commit && !checked(m, leaf))) {
        continue
      }
      const w = leaf.fade / Math.max(1e-6, r.gap) ** s.sharpness
      if (w > 0) {
        weights.push([leaf, w])
        total += w
      }
    }
    const heaviest = heaviestOf(weights)
    if (total === 0 || heaviest === undefined) return { ...nothing(), near }
    return {
      gap,
      near,
      area: Infinity,
      active: { _tag: "Blended", leaf: heaviest[0], weights: weights.map(([l, w]) => [l, w / total] as const) }
    }
  }
  const evaluate = (s: Node<M>, path: string): MatchResult<M> => {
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
        if (s.snap !== undefined) mods.snap ??= s.snap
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
  if (!isFinitePoint(p)) return false
  const d = hyp(p, m.pointer)
  if (!Number.isFinite(d) || d === 0) return false
  m.pointer = p
  for (const leaf of m.list) {
    if (leaf.penalty > 0) leaf.penalty = Math.max(0, leaf.penalty - d)
    if (leaf.fade < 1 && leafScene(leaf) !== undefined) leaf.fade = Math.min(1, leaf.fade + d / ADMIT)
    const g = leaf.geom
    if (g._tag === "Point") {
      if (g.target !== undefined && g.eff !== undefined && g.eff !== g.target) g.eff = toward(g.eff, g.target, d)
    } else if (g.box !== undefined && g.effBox !== undefined && g.effBox !== g.box) {
      g.effBox = glideBox(g.effBox, g.box, d)
    }
  }
  return true
}

const owes = <M>(l: Leaf<M>): boolean => {
  if (l.blended) return false
  if (l.penalty > 0) return true
  const g = l.geom
  return g._tag === "Point" ? g.target !== undefined && g.eff !== g.target : g.box !== undefined && g.effBox !== g.box
}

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

const snappedOf = <M>(m: Memory<M>, s: Shown<M>): boolean => {
  if (s.snap === undefined) return false
  const leaf = activeLeaf(s.active)
  return leaf?.geom._tag === "Point" && leaf.geom.eff !== undefined && hyp(leaf.geom.eff, m.pointer) <= s.snap
}

/**
 * Takes a landed target at once when the match at the pointer stays as it is (the same state shown, snapped or
 * not), so nothing shown moves; otherwise it keeps gliding at the pointer's pace. A blend's targets only glide.
 */
const adopt = <M>(m: Memory<M>, leaf: Leaf<M>): void => {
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
export const distance = <M>(m: Memory<M>, leaf: Leaf<M>): number => {
  const g = leaf.geom
  if (g._tag === "Point") return g.eff !== undefined ? hyp(g.eff, m.pointer) : 1e9
  return g.effBox !== undefined ? boxGap(g.effBox, m.pointer) : 1e9
}

/** The next render: the shown state's if it has none; a vary's newest solution; else the nearest state undrawn. */
export const next = <M>(m: Memory<M>): Job<M> | undefined => {
  const shown = activeLeaf(m.shown.active)
  if (shown !== undefined && !isBad(shown) && shown.status._tag !== "Pending" && leafScene(shown) === undefined) {
    return { leaf: shown }
  }
  for (const v of m.varies.values()) if (v.wanted !== undefined) return { vary: v, params: v.wanted }
  let best: Leaf<M> | undefined
  let bestD = Infinity
  for (const leaf of m.list) {
    if (isDrawn(leaf) || isBad(leaf)) continue
    const d = distance(m, leaf)
    if (d < bestD) [bestD, best] = [d, leaf]
  }
  return best === undefined ? undefined : { leaf: best }
}

/** The model a leaf's render draws, checked (again, once its model was let go); undefined when it fails. */
export const nextModel = <M>(m: Memory<M>, leaf: Leaf<M>): M | undefined => {
  const st = leaf.status
  switch (st._tag) {
    case "Bad":
      return undefined
    case "Checked":
      return st.next
    case "Drawn": {
      if (st.next !== undefined) return st.next
      if (leaf.choice.patch.length === 0) return m.model
      const r = m.check(m.model, leaf.choice.patch)
      leaf.status = r === undefined ? { _tag: "Bad" } : { _tag: "Drawn", scene: st.scene, next: r.next }
      return r?.next
    }
    case "Pending":
      return checked(m, leaf) && leaf.status._tag === "Checked" ? leaf.status.next : undefined
    default:
      return st satisfies never
  }
}

/**
 * A leaf's render landed: its target is read from the scene. Nothing the match uses moves until the pointer does: a
 * guessed target glides from its guess, an unguessed one enters owing `ADMIT`, and a blend's weight fades in. The
 * state's model is let go (a switch keeps it), and scenes are kept for the nearest `keep` states only.
 */
export const land = <M>(m: Memory<M>, leaf: Leaf<M>, scene: Scene.Scene | undefined): void => {
  if (scene === undefined) return void (leaf.status = { _tag: "Bad" })
  const st = leaf.status
  const prevNext = st._tag === "Checked" || st._tag === "Drawn" ? st.next : undefined
  leaf.status = { _tag: "Drawn", scene, next: leaf.follow !== undefined || m.chains ? prevNext : undefined }
  const g = leaf.geom
  if (g._tag === "Zone") {
    if (g.zoneIn === "state") {
      g.box = boxOf(mainMark(scene, g.zone))
      if (g.effBox === undefined && g.box !== undefined) [g.effBox, leaf.penalty] = [g.box, ADMIT]
    }
  } else {
    g.target = grabIn(scene, leaf.part, m.grab)
    if (g.eff === undefined && g.target !== undefined) [g.eff, leaf.penalty] = [g.target, ADMIT]
  }
  adopt(m, leaf)
  const shown = activeLeaf(m.shown.active)
  let [held, farD] = [0, -1]
  let far: Leaf<M> | undefined
  for (const l of m.list) {
    if (leafScene(l) === undefined || l.choice.patch.length === 0) continue
    held++
    const d = l === shown ? -1 : distance(m, l)
    if (d > farD) [farD, far] = [d, l]
  }
  if (held > m.keep && far?.status._tag === "Drawn") {
    far.status = { _tag: "Drawn", scene: undefined, next: far.status.next }
  }
}

const nextMissingProbe = (v: VaryMemory): Params | undefined => {
  for (let i = 0; i < v.slope.length; i++) {
    if (v.slope[i] !== undefined) continue
    const candidate = reading(v.node, i, v.probed[i] ?? 0)
    if (candidate !== undefined) return candidate
  }
  return undefined
}

/** A vary's render landed: the offset (or, with no guess, the slope) the next solves correct by. */
export const landVary = <M>(m: Memory<M>, v: VaryMemory, params: Params, scene: Scene.Scene | undefined): void => {
  if (v.wanted === params) v.wanted = undefined
  const a = v.anchor
  const dq = a === undefined ? undefined : params.map((x, i) => x - (a.params[i] ?? 0))
  const probe = dq === undefined ? -1 : dq.findIndex((d) => d !== 0)
  const singleAxis = dq !== undefined && probe >= 0 && v.slope[probe] === undefined &&
    dq.every((d, i) => i === probe || d === 0)
  if (scene === undefined) {
    // When the initial `+step` probe fails `check` (e.g. near an upper bound), retry `-step` before giving up.
    if (v.node.guess === undefined && singleAxis && dq !== undefined) {
      const bit = (dq[probe] ?? 0) > 0 ? 1 : 2
      v.probed[probe] = (v.probed[probe] ?? 0) | bit
      v.wanted = nextMissingProbe(v)
    }
    return
  }
  v.scene = scene
  v.sceneParams = params
  const g = grabIn(scene, partAfter(m.part, v.node.state(params), m.grab), m.grab)
  v.grab = g
  if (g === undefined) return
  const guess = v.node.guess
  if (guess !== undefined) {
    const at = guess(params)
    v.offset = { x: g.x - at.x, y: g.y - at.y }
    return
  }
  if (a === undefined || dq === undefined) return
  if (singleAxis) {
    // A nudge along one number: that column of the slope, read straight off.
    const d = dq[probe] ?? 1
    v.probed[probe] = (v.probed[probe] ?? 0) | (d > 0 ? 1 : 2)
    v.slope[probe] = { x: (g.x - a.grab.x) / d, y: (g.y - a.grab.y) / d }
    v.wanted = nextMissingProbe(v)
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
  if (m.shown.active._tag !== "Leaf") return undefined
  const leaf = m.shown.active.leaf
  if (
    leaf.choice.patch.length === 0 || leaf.status._tag !== "Drawn" || leaf.status.scene === undefined ||
    leaf.status.next === undefined
  ) {
    return undefined
  }
  const { next: model, scene } = leaf.status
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

/** A blend of scenes, marks matched by id: numeric geometry & transform interpolate via shared `mixMarks`. */
export const blend = (weights: ReadonlyArray<readonly [Scene.Scene, number]>): Scene.Scene | undefined => {
  const heaviest = heaviestOf(weights)
  if (heaviest === undefined || weights.length === 1) return heaviest?.[0]
  const byId = weights.map(([s, w]) => [new Map(s.marks.map((mk) => [mk.id, mk] as const)), w] as const)
  const marks = heaviest[0].marks.map((mk): Mark => {
    const peers = byId.flatMap(([ids, w]) => {
      const o = ids.get(mk.id)
      return o === undefined ? [] : [[o, w] as const]
    })
    return mixMarks(mk, peers)
  })
  return { ...heaviest[0], marks }
}

/** What a drop on the shown state does, with the start a switch moved folded in; undefined is the start. */
const choiceOf = <M>(m: Memory<M>): Choice | undefined => {
  const s = m.shown
  const base = s.active._tag === "Vary"
    ? s.active.vary.choice
    : s.active._tag === "Leaf" || s.active._tag === "Blended"
    ? s.active.leaf.choice
    : undefined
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
    if (l.status._tag === "Bad") continue
    const done = isDrawn(l)
    if (done) drawn++
    const g = l.geom
    if (!done || l.penalty > 0 || (g._tag === "Point" ? g.eff !== g.target : g.effBox !== g.box)) settled = false
  }
  for (const v of m.varies.values()) if (v.wanted !== undefined) settled = false
  return { drawn, settled }
}

/** The frame the memory shows: the state's render (or the scene on screen until it lands), the part floating. */
export const frame = <M>(m: Memory<M>): Frame => {
  const s = m.shown
  let scene = m.scene
  let part = m.part
  switch (s.active._tag) {
    case "Blended": {
      const blended = blend(
        s.active.weights.flatMap(([l, w]) => {
          const sc = leafScene(l)
          return sc === undefined ? [] : [[sc, w] as const]
        })
      )
      if (blended !== undefined) {
        scene = blended
        part = s.active.weights[0]?.[0].part ?? part
      }
      break
    }
    case "Leaf": {
      const sc = leafScene(s.active.leaf)
      if (sc !== undefined) {
        scene = sc
        part = s.active.leaf.part
      }
      break
    }
    case "Vary":
      if (s.active.vary.scene !== undefined) {
        scene = s.active.vary.scene
        part = partAfter(m.part, s.active.vary.choice, m.grab)
      }
      break
    case "Empty":
      break
    default:
      s.active satisfies never
  }
  if (s.floating || s.active._tag === "Vary") {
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
      case "Floating":
      case "OnDrop":
      case "During":
      case "Chaining":
      case "Transition":
        return walk(s.node)
      default:
        return s satisfies never
    }
  }
  walk(root)
  return out
}

/** The transitions a spec asks for (`withDropTransition`, `withBranchTransition`), walking the full tree (#14). */
export const transitions = <M>(
  root: Node<M>
): { drop?: Motion.TransitionOptions; branch?: Motion.TransitionOptions } => {
  const out: { drop?: Motion.TransitionOptions; branch?: Motion.TransitionOptions } = {}
  const walk = (s: Node<M>): void => {
    if (out.drop !== undefined && out.branch !== undefined) return
    switch (s._tag) {
      case "Fixed":
      case "Vary":
      case "DropTarget":
      case "Switch":
        return
      case "Closest":
      case "Between":
        for (const c of s.nodes) walk(c)
        return
      case "WhenFar":
        walk(s.node)
        walk(s.background)
        return
      case "Transition":
        out[s.which] ??= s.options
        walk(s.node)
        return
      case "Floating":
      case "OnDrop":
      case "During":
      case "Chaining":
        walk(s.node)
        return
      default:
        s satisfies never
    }
  }
  walk(root)
  return out
}

/**
 * The keyboard: from `from`, the nearest target in the arrow's direction (within 45° of it), or undefined. A vary
 * is nudged instead, by its step per axis (`step[1] ?? step[0]` for Y; five times with Shift).
 */
export const towards = <M>(m: Memory<M>, from: Point, dir: Point, big: boolean): Point | undefined => {
  if (m.shown.active._tag === "Vary" || (m.list.length <= 1 && m.varies.size > 0)) {
    const v = m.shown.active._tag === "Vary" ? m.shown.active.vary : m.varies.values().next().value
    const mult = big ? 5 : 1
    const sx = (v?.node.step?.[0] ?? 8) * mult
    const sy = (v?.node.step?.[1] ?? v?.node.step?.[0] ?? 8) * mult
    return { x: from.x + dir.x * sx, y: from.y + dir.y * sy }
  }
  const shown = activeLeaf(m.shown.active)
  let best: Point | undefined
  let bestD = Infinity
  for (const l of m.list) {
    if (l.status._tag === "Bad" || l === shown) continue
    const g = l.geom
    const t = g._tag === "Point"
      ? g.eff
      : g.effBox === undefined
      ? undefined
      : { x: g.effBox.x + g.effBox.width / 2, y: g.effBox.y + g.effBox.height / 2 }
    if (t === undefined) continue
    const along = (t.x - from.x) * dir.x + (t.y - from.y) * dir.y
    const d = hyp(t, from)
    if (along > 0.5 && along >= d * Math.SQRT1_2 && d < bestD) [bestD, best] = [d, t]
  }
  return best
}
