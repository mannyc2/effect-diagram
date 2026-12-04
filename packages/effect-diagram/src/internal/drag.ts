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
  readonly constraint: ((params: Params) => Params) | undefined
  readonly guess: ((params: Params) => Point) | undefined
  readonly step: Params | undefined
}

export type Node<M> =
  | { readonly _tag: "Fixed"; readonly state: Choice; readonly guess: Point | undefined }
  | VaryNode
  | { readonly _tag: "DropTarget"; readonly zone: string; readonly state: Choice; readonly in: "state" | "start" }
  | { readonly _tag: "Closest"; readonly nodes: ReadonlyArray<Node<M>>; readonly stickiness: number }
  | { readonly _tag: "Between"; readonly nodes: ReadonlyArray<Node<M>>; readonly sharpness: number }
  | { readonly _tag: "WhenFar"; readonly node: Node<M>; readonly background: Node<M>; readonly gap: number }
  | { readonly _tag: "Switch"; readonly state: Choice; readonly follow: (model: M) => Spec<M> }
  | { readonly _tag: "Floating"; readonly node: Node<M>; readonly snap: number | undefined }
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

export interface VaryMemory {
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
export interface Shown<M> {
  readonly leaf: Leaf<M> | undefined
  readonly vary: VaryMemory | undefined
  readonly weights: ReadonlyArray<readonly [Leaf<M>, number]> | undefined
  readonly floating: boolean
  readonly snap: number | undefined
  readonly during: ReadonlyArray<(scene: Scene.Scene, frame: Frame) => Scene.Scene>
  readonly onDrop: ReadonlyArray<(choice: Choice, model: M) => Choice>
  readonly chaining: boolean
  /** Which `whenFar` backgrounds are on, by path: part of the match, so adopting a target never flips one. */
  readonly far: string
}

// A step measures every state's gap: the square root is several times faster than Math.hypot, and pixels never
// overflow it.
export const hyp = (a: Point, b: Point): number => {
  const dx = a.x - b.x
  const dy = a.y - b.y
  return Math.sqrt(dx * dx + dy * dy)
}
const inBox = (b: Box, p: Point) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height
const boxOf = (m: Mark | undefined): Box | undefined => (m === undefined ? undefined : Scenes.bounds([m]))

/** The part's main mark: the one whose id is the part's key. */
/** A part's main mark: the mark named as the part, else its first node mark (a commit's dot). */
export const mainMark = (scene: Scene.Scene, part: string): Mark | undefined => {
  let node: Mark | undefined
  for (const m of scene.marks) {
    if (m.id === part) return m
    if (node === undefined && m.part === part && m.role === "node") node = m
  }
  return node
}

/** Every part's main mark, in one pass and in the scene's order. */
export const mainMarks = (scene: Scene.Scene): Map<string, Mark> => {
  const out = new Map<string, Mark>()
  for (const m of scene.marks) {
    if (m.part === undefined) continue
    if (m.id === m.part || (m.role === "node" && !out.has(m.part))) out.set(m.part, m)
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

const leafOf = <M>(
  state: Choice,
  part: string,
  guess: Point | undefined,
  zone: { readonly zone: string; readonly in: "state" | "start"; readonly box: Box | undefined } | undefined,
  follow: ((model: M) => Spec<M>) | undefined
): Leaf<M> => ({
  key: state.key,
  choice: state,
  zone: zone?.zone,
  zoneIn: zone?.in ?? "state",
  follow,
  part,
  target: undefined,
  box: zone?.in === "start" ? zone.box : undefined,
  eff: guess,
  effBox: zone?.box,
  penalty: 0,
  fade: 0,
  blended: false,
  check: state.patch.length === 0 ? "ok" : "unknown",
  next: undefined,
  scene: undefined,
  used: 0,
  drawn: false
})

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
  const walk = (s: Node<M>, path: string, blended: boolean): void => {
    switch (s._tag) {
      case "Fixed":
      case "Switch": {
        const known = leaves.get(s.state.key)
        if (known !== undefined) {
          known.blended ||= blended
          return
        }
        const follow = s._tag === "Switch" ? s.follow : undefined
        const leaf = leafOf(
          s.state,
          partAfter(part, s.state),
          s._tag === "Fixed" ? s.guess : undefined,
          undefined,
          follow
        )
        if (s.state.patch.length === 0) {
          Object.assign(leaf, { target: start, eff: start, scene, drawn: true, fade: 1, next: model })
        }
        leaf.blended = blended
        leaves.set(s.state.key, leaf)
        return
      }
      case "DropTarget": {
        if (leaves.has(s.state.key)) return
        const box = boxOf(mainMark(scene, s.zone))
        leaves.set(
          s.state.key,
          leafOf(s.state, partAfter(part, s.state), undefined, { zone: s.zone, in: s.in, box }, undefined)
        )
        return
      }
      case "Vary":
        varies.set(path, varyOf(s, path, start))
        return
      case "Closest":
      case "Between":
        s.nodes.forEach((c, i) => walk(c, `${path}.${i}`, blended || s._tag === "Between"))
        return
      case "WhenFar":
        walk(s.node, `${path}.s`, blended)
        walk(s.background, `${path}.b`, blended)
        return
      default:
        chains ||= s._tag === "Chaining"
        walk(s.node, path, blended)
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
    shown: {
      leaf: undefined,
      vary: undefined,
      weights: undefined,
      floating: false,
      snap: undefined,
      during: [],
      onDrop: [],
      chaining: false,
      far: ""
    }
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
  readonly leaf: Leaf<M> | undefined
  readonly vary: VaryMemory | undefined
  readonly weights: ReadonlyArray<readonly [Leaf<M>, number]> | undefined
}

const nothing = { gap: Infinity, near: Infinity, area: Infinity, leaf: undefined, vary: undefined, weights: undefined }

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
  const cell = (r: number, c: number) => rows[r]?.[c] ?? 0
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(cell(r, c)) > Math.abs(cell(p, c))) p = r
    const [pivot, here] = [rows[p], rows[c]]
    if (pivot === undefined || here === undefined || Math.abs(cell(p, c)) < 1e-12) return b.map(() => 0)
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
    const r = [p.x - g0.x, p.y - g0.y]
    const J = q.map((x, i) => {
      const h = 1e-3 * Math.max(1, Math.abs(x))
      const g1 = predict(v, q.map((y, j) => (j === i ? y + h : y))) ?? g0
      return [(g1.x - g0.x) / h, (g1.y - g0.y) / h] as const
    })
    const A = J.map((a, i) => J.map((b, j) => a[0] * b[0] + a[1] * b[1] + (i === j ? 1e-9 : 0)))
    const dq = linear(A, J.map((d) => d[0] * (r[0] ?? 0) + d[1] * (r[1] ?? 0)))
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
  const farthest = (line: (t: number) => Params): Params => {
    let lo = 0
    let hi = 1
    for (let it = 0; it < 52; it++) {
      const t = (lo + hi) / 2
      if (ok(line(t))) lo = t
      else hi = t
    }
    return line(lo)
  }
  const from = v.params
  let at = farthest((t) => from.map((x, i) => x + t * ((q[i] ?? x) - x)))
  for (let i = 0; i < at.length; i++) {
    const here = at
    const line = (t: number) => here.map((x, j) => (j === i ? x + t * ((q[i] ?? x) - x) : x))
    at = ok(line(1)) ? line(1) : farthest(line)
  }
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

interface Mods<M> {
  far: string
  floating: boolean
  snap: number | undefined
  onDrop: Array<(choice: Choice, model: M) => Choice>
  during: Array<(scene: Scene.Scene, frame: Frame) => Scene.Scene>
  chaining: boolean
}

/** The nearest result, ties to the smaller zone; the one shown keeps winning within the stickiness. */
const pick = <M>(m: Memory<M>, results: ReadonlyArray<Result<M>>, path: string, stickiness: number): number => {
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
  if (was !== undefined && w !== undefined && b !== undefined && w.gap !== Infinity && w.gap - b.gap < stickiness) {
    return was
  }
  return best
}

const blendOf = <M>(m: Memory<M>, results: ReadonlyArray<Result<M>>, sharpness: number, commit: boolean): Result<M> => {
  let total = 0
  const weights: Array<readonly [Leaf<M>, number]> = []
  for (const r of results) {
    const leaf = r.leaf
    if (leaf === undefined || r.gap === Infinity || leaf.scene === undefined || (commit && !checked(m, leaf))) continue
    const w = leaf.fade / Math.max(1e-6, r.gap) ** sharpness
    if (w > 0) {
      weights.push([leaf, w])
      total += w
    }
  }
  const near = Math.min(...results.map((r) => r.near))
  let heaviest = weights[0]
  for (const w of weights) if (heaviest === undefined || w[1] > heaviest[1]) heaviest = w
  if (total === 0 || heaviest === undefined) return { ...nothing, near }
  const gap = Math.min(...results.map((r) => r.gap))
  const normal = weights.map(([l, w]) => [l, w / total] as const)
  return { gap, near, area: Infinity, leaf: heaviest[0], vary: undefined, weights: normal }
}

type StateNode<M> = Extract<Node<M>, { readonly state: Choice }>
const isState = <M>(s: Node<M>): s is StateNode<M> =>
  s._tag === "Fixed" || s._tag === "Switch" || s._tag === "DropTarget"

/** A state's match: its leaf's gap. A state's own path is never read: only a vary's and a combinator's name memory. */
const stateResult = <M>(m: Memory<M>, s: StateNode<M>, p: Point): Result<M> => {
  const leaf = m.leaves.get(s.state.key)
  if (leaf === undefined) return nothing
  const gap = gapOf(leaf, p)
  return { gap, near: gap, area: areaOf(leaf), leaf, vary: undefined, weights: undefined }
}

const evaluate = <M>(m: Memory<M>, s: Node<M>, path: string, p: Point, commit: boolean, out: Mods<M>): Result<M> => {
  switch (s._tag) {
    case "Fixed":
    case "Switch":
    case "DropTarget":
      return stateResult(m, s, p)
    case "Vary": {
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
      return { gap, near: gap, area: Infinity, leaf: undefined, vary: v, weights: undefined }
    }
    case "Closest": {
      const results = s.nodes.map((c, i) =>
        isState(c) ? stateResult(m, c, p) : evaluate(m, c, `${path}.${i}`, p, commit, out)
      )
      let best = pick(m, results, path, s.stickiness)
      // A state is checked before it is first shown; one that fails is out, and the next nearest is tried.
      for (
        let leaf = results[best]?.leaf;
        commit && leaf !== undefined && !checked(m, leaf);
        leaf = results[best]?.leaf
      ) {
        results[best] = nothing
        best = pick(m, results, path, s.stickiness)
      }
      if (commit && best >= 0) m.winners.set(path, best)
      let near = Infinity
      for (const r of results) near = Math.min(near, r.near)
      const won = results[best]
      return won === undefined ? { ...nothing, near } : { ...won, near }
    }
    case "Between":
      return blendOf(m, s.nodes.map((c, i) => evaluate(m, c, `${path}.${i}`, p, commit, out)), s.sharpness, commit)
    case "WhenFar": {
      const r = evaluate(m, s.node, `${path}.s`, p, commit, out)
      if (r.near <= s.gap) return r
      out.far += `${path};`
      return evaluate(m, s.background, `${path}.b`, p, commit, out)
    }
    case "Floating":
      out.floating = true
      if (s.snap !== undefined) out.snap = s.snap
      break
    case "OnDrop":
      out.onDrop.push(s.f)
      break
    case "During":
      out.during.push(s.f)
      break
    case "Chaining":
      out.chaining = true
      break
  }
  return evaluate(m, s.node, path, p, commit, out)
}

/** The state the pointer is matched to under the targets in force. `commit` keeps winners and checks. */
export const decide = <M>(m: Memory<M>, p: Point, commit: boolean): Shown<M> => {
  const mods: Mods<M> = { far: "", floating: false, snap: undefined, onDrop: [], during: [], chaining: false }
  const r = evaluate(m, m.root, "", p, commit, mods)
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
      const next = toward(leaf.eff, leaf.target, d)
      leaf.eff = next.x === leaf.target.x && next.y === leaf.target.y ? leaf.target : next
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
    if (d < bestD) [bestD, best] = [d, leaf]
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
  if (scene === undefined) {
    leaf.check = "bad"
    return
  }
  leaf.used = ++m.tick
  leaf.scene = scene
  if (leaf.follow === undefined && !m.chains) leaf.next = undefined
  if (leaf.zone !== undefined) {
    if (leaf.zoneIn === "state") {
      leaf.box = boxOf(mainMark(scene, leaf.zone))
      if (leaf.effBox === undefined && leaf.box !== undefined) [leaf.effBox, leaf.penalty] = [leaf.box, ADMIT]
    }
  } else {
    leaf.target = grabIn(scene, leaf.part, m.grab)
    if (leaf.eff === undefined && leaf.target !== undefined) [leaf.eff, leaf.penalty] = [leaf.target, ADMIT]
  }
  adopt(m, leaf)
  let held = 0
  let far: Leaf<M> | undefined
  let farD = -1
  for (const l of m.list) {
    if (l.scene === undefined || l.choice.patch.length === 0) continue
    held++
    const d = l === m.shown.leaf ? -1 : distance(m, l)
    if (d > farD) [farD, far] = [d, l]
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
  const probe = dq.filter((d) => d !== 0).length === 1 ? dq.findIndex((d) => d !== 0) : -1
  if (probe >= 0 && v.slope[probe] === undefined) {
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
export const shift = (scene: Scene.Scene, part: string, d: Point): Scene.Scene =>
  d.x === 0 && d.y === 0
    ? scene
    : { ...scene, marks: scene.marks.map((mk) => (mk.part === part ? Scenes.move(mk, d.x, d.y) : mk)) }

/** A blend of scenes, marks matched by id: numbers interpolate, anything else comes from the heaviest. */
export const blend = (weights: ReadonlyArray<readonly [Scene.Scene, number]>): Scene.Scene | undefined => {
  let heaviest = weights[0]
  for (const w of weights) if (heaviest === undefined || w[1] > heaviest[1]) heaviest = w
  if (heaviest === undefined || weights.length === 1) return heaviest?.[0]
  const byId = weights.map(([s, w]) => [new Map(s.marks.map((mk) => [mk.id, mk] as const)), w] as const)
  const marks = heaviest[0].marks.map((mk): Mark => {
    const lerp = (get: (m: Mark) => number | undefined) => {
      let sum = 0
      let wsum = 0
      for (const [ids, w] of byId) {
        const other = ids.get(mk.id)
        const v = other === undefined ? undefined : get(other)
        if (v !== undefined) [sum, wsum] = [sum + v * w, wsum + w]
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
        const at = (i: number) =>
        (
          o: Mark
        ) => (o._tag === "Path" && o.outline.points.length === n ? o.outline.points[i] : undefined)
        return { ...mk, outline: { ...mk.outline, points: mk.outline.points.map((_, i) => lerp(at(i))) } }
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

/** The frame the memory shows: the state's render (or the scene on screen until it lands), the part floating. */
export const frame = <M>(m: Memory<M>): Frame => {
  const s = m.shown
  const leaf = s.leaf
  let scene: Scene.Scene = m.scene
  let part = m.part
  const blended = s.weights === undefined
    ? undefined
    : blend(s.weights.flatMap(([l, w]) => (l.scene === undefined ? [] : [[l.scene, w] as const])))
  if (blended !== undefined) {
    scene = blended
    part = s.weights?.[0]?.[0].part ?? part
  } else if (leaf?.scene !== undefined) {
    scene = leaf.scene
    part = leaf.part
    leaf.used = ++m.tick
  } else if (s.vary?.scene !== undefined) {
    scene = s.vary.scene
    part = partAfter(m.part, s.vary.choice)
  }
  if (s.floating || s.vary !== undefined) {
    const g = grabIn(scene, part, m.grab)
    if (g !== undefined && !snappedOf(m, s)) scene = shift(scene, part, { x: m.pointer.x - g.x, y: m.pointer.y - g.y })
  }
  let drawn = 0
  let settled = true
  for (const l of m.list) {
    if (l.check === "bad") continue
    if (l.drawn) drawn++
    const glided = l.zone === undefined ? l.eff === l.target : l.effBox === l.box
    if (!l.drawn || l.penalty > 0 || !glided) settled = false
  }
  for (const v of m.varies.values()) if (v.wanted !== undefined) settled = false
  const f: Frame = {
    choice: choiceOf(m),
    scene,
    pointer: m.pointer,
    drawn,
    states: m.list.length + m.varies.size,
    settled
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
