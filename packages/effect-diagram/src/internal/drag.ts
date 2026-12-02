/**
 * The drag algebra's plain core (L-plain): specs as data, a drag's memory, the match per pointer move, the glide that
 * admits each landed render at the pointer's pace, the blend and the `vary` solve. The engine in `Drag.ts` only
 * schedules: it renders the leaves this module ranks and hands each scene to `land`.
 */
import { pipeArguments } from "effect/Pipeable"
import type * as Scene from "../Scene.ts"
import * as Keys from "./keys.ts"
import * as Plain from "./patch.ts"
import * as Scenes from "./scene.ts"

type Point = Scene.Point
type Box = Scene.Box
type Mark = Scene.Mark
type Patch = Plain.Patch

export type Gesture = "into" | "order" | "move" | "value" | "end" | "custom"

export interface Choice {
  readonly key: string
  readonly gesture: Gesture
  readonly label: string
  readonly patch: Patch
  readonly layout: ReadonlyArray<{ readonly _tag: string }>
}

export const SpecTypeId = "~effect-diagram/Drag/Spec" as const

export type Node =
  | { readonly _tag: "Fixed"; readonly state: Choice; readonly guess: Point | undefined }
  | {
    readonly _tag: "Vary"
    readonly params: ReadonlyArray<number>
    readonly state: (params: ReadonlyArray<number>) => Choice
    readonly constraint: ((params: ReadonlyArray<number>) => ReadonlyArray<number>) | undefined
    readonly guess: ((params: ReadonlyArray<number>) => Point) | undefined
    readonly step: ReadonlyArray<number> | undefined
  }
  | { readonly _tag: "DropTarget"; readonly zone: string; readonly state: Choice; readonly in: "state" | "start" }
  | { readonly _tag: "Closest"; readonly specs: ReadonlyArray<Spec>; readonly stickiness: number }
  | { readonly _tag: "Between"; readonly specs: ReadonlyArray<Spec>; readonly sharpness: number }
  | { readonly _tag: "WhenFar"; readonly spec: Spec; readonly background: Spec; readonly gap: number }
  | { readonly _tag: "Switch"; readonly state: Choice; readonly follow: (model: unknown) => Spec }
  | { readonly _tag: "Floating"; readonly spec: Spec; readonly snap: number | undefined }
  | { readonly _tag: "OnDrop"; readonly spec: Spec; readonly f: (choice: Choice, model: unknown) => Choice }
  | { readonly _tag: "During"; readonly spec: Spec; readonly f: (scene: Scene.Scene, frame: unknown) => Scene.Scene }
  | { readonly _tag: "Chaining"; readonly spec: Spec }
  | { readonly _tag: "Transition"; readonly spec: Spec; readonly which: "drop" | "branch"; readonly options: unknown }

export type Spec = Node & {
  readonly [SpecTypeId]: (m: unknown) => unknown
  pipe(...fs: ReadonlyArray<unknown>): unknown
}

const Proto = {
  [SpecTypeId]: (m: unknown) => m,
  pipe() {
    return pipeArguments(this, arguments)
  }
}
export const make = (node: Node): Spec => Object.assign(Object.create(Proto), node)

// ---------------------------------------------------------------------------------------------------------------
// Memory
// ---------------------------------------------------------------------------------------------------------------

/** Every number in px. The pointer pays for a landed render: it is admitted over this much travel. */
export const ADMIT = 64

/** One discrete state of the spec, with what is known of its target. */
export interface Leaf {
  readonly key: string
  readonly choice: Choice
  readonly zone: string | undefined
  readonly zoneIn: "state" | "start"
  readonly switchTo: ((model: unknown) => Spec) | undefined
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
  next: unknown
  scene: Scene.Scene | undefined
  used: number
  drawn: boolean
}

export interface VaryMemory {
  readonly key: string
  readonly node: Extract<Node, { _tag: "Vary" }>
  params: ReadonlyArray<number>
  /** The grabbed point's offset from `guess`, as the last landed render showed it. */
  offset: Point
  choice: Choice
  scene: Scene.Scene | undefined
  sceneParams: ReadonlyArray<number> | undefined
  grab: Point | undefined
  wanted: ReadonlyArray<number> | undefined
}

/** The check a state passes before it may be shown: the next model, or undefined. */
export type Check = (model: unknown, patch: Patch) => { readonly next: unknown } | undefined

export interface Grab {
  /** Where the press fell in the part's main mark, 0 to 1 on each axis; or the line's end it holds. */
  readonly u: number
  readonly v: number
  readonly end: "from" | "to" | undefined
}

export interface Memory {
  readonly model: unknown
  readonly scene: Scene.Scene
  readonly part: string
  readonly grab: Grab
  readonly spec: Spec
  readonly leaves: Map<string, Leaf>
  readonly list: Array<Leaf>
  readonly varies: Map<string, VaryMemory>
  readonly winners: Map<string, number>
  readonly check: Check
  readonly keep: number
  /** The drop's patch so far, when a switch has moved the start. */
  readonly before: Patch
  readonly beforeKeys: ReadonlyArray<string>
  pointer: Point
  tick: number
  shown: Shown
}

/** What a frame shows, before its scene is composed. */
export interface Shown {
  readonly leaf: Leaf | undefined
  readonly vary: VaryMemory | undefined
  readonly weights: ReadonlyArray<readonly [Leaf, number]> | undefined
  readonly floating: boolean
  readonly snap: number | undefined
  readonly during: ReadonlyArray<(scene: Scene.Scene, frame: unknown) => Scene.Scene>
  readonly onDrop: ReadonlyArray<(choice: Choice, model: unknown) => Choice>
  readonly chaining: boolean
  /** Which `whenFar` backgrounds are on, by path: part of the match, so adopting a target never flips one. */
  readonly far: string
}

const hyp = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const inBox = (b: Box, p: Point) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height

/** The part's main mark: the one whose id is the part's key. */
export const mainMark = (scene: Scene.Scene, part: string): Mark | undefined => {
  for (const m of scene.marks) if (m.id === part) return m
  return undefined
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

export const grabOf = (scene: Scene.Scene, part: string, at: Point): Grab => {
  const m = mainMark(scene, part)
  if (m?._tag === "Path") {
    const p = m.outline.points
    const from = { x: p[0] ?? 0, y: p[1] ?? 0 }
    const to = { x: p[p.length - 2] ?? 0, y: p[p.length - 1] ?? 0 }
    return { u: 0, v: 0, end: hyp(at, from) <= hyp(at, to) ? "from" : "to" }
  }
  const b = m === undefined ? { x: at.x, y: at.y, width: 0, height: 0 } : Scenes.bounds([m])
  const rel = (d: number, size: number) => (size <= 0 ? 0.5 : Math.min(1, Math.max(0, d / size)))
  return { u: rel(at.x - b.x, b.width), v: rel(at.y - b.y, b.height), end: undefined }
}

const leafOf = (
  state: Choice,
  part: string,
  guess: Point | undefined,
  zone?: { readonly zone: string; readonly in: "state" | "start"; readonly box: Box | undefined },
  switchTo?: (model: unknown) => Spec
): Leaf => ({
  key: state.key,
  choice: state,
  zone: zone?.zone,
  zoneIn: zone?.in ?? "state",
  switchTo,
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
const partAfter = (part: string, choice: Choice): string => {
  const slash = part.indexOf("/")
  const id = part.slice(slash + 1)
  const arrow = id.indexOf("->")
  if (arrow < 0 || choice.gesture !== "end") return part
  const op = choice.patch[0]
  if (op === undefined || op.op === "remove") return part
  const to = String(op.value)
  return op.path.endsWith("/from")
    ? `${part.slice(0, slash)}/${to}->${id.slice(arrow + 2)}`
    : `${part.slice(0, slash + 1)}${id.slice(0, arrow)}->${to}`
}

/** Builds a drag's memory: one leaf per discrete state, with its guess; nothing is drawn. Plain, O(states). */
export const press = (options: {
  readonly model: unknown
  readonly scene: Scene.Scene
  readonly part: string
  readonly at: Point
  readonly spec: Spec
  readonly check: Check
  readonly keep?: number | undefined
  readonly grab?: Grab | undefined
  readonly before?: Patch | undefined
  readonly beforeKeys?: ReadonlyArray<string> | undefined
}): Memory => {
  const { model, scene, part, spec } = options
  const grab = options.grab ?? grabOf(scene, part, options.at)
  const leaves = new Map<string, Leaf>()
  const varies = new Map<string, VaryMemory>()
  let blended = false
  const walk = (s: Spec, path: string): void => {
    switch (s._tag) {
      case "Fixed":
      case "Switch": {
        if (leaves.has(s.state.key)) return void (blended && (leaves.get(s.state.key)!.blended = true))
        const guess = s._tag === "Fixed" ? s.guess : undefined
        const leaf = leafOf(
          s.state,
          partAfter(part, s.state),
          guess,
          undefined,
          s._tag === "Switch" ? s.follow : undefined
        )
        if (s.state.patch.length === 0) {
          leaf.target = grabIn(scene, part, grab)
          leaf.eff = leaf.target
          leaf.scene = scene
          leaf.drawn = true
          leaf.fade = 1
          leaf.next = model
        }
        leaf.blended = blended
        leaves.set(s.state.key, leaf)
        return
      }
      case "DropTarget": {
        if (leaves.has(s.state.key)) return
        const m = mainMark(scene, s.zone)
        const box = m === undefined ? undefined : Scenes.bounds([m])
        leaves.set(s.state.key, leafOf(s.state, partAfter(part, s.state), undefined, { zone: s.zone, in: s.in, box }))
        return
      }
      case "Vary": {
        const choice = s.state(s.params)
        varies.set(path, {
          key: path,
          node: s,
          params: s.params,
          offset: { x: 0, y: 0 },
          choice,
          scene: undefined,
          sceneParams: undefined,
          grab: undefined,
          wanted: s.params
        })
        return
      }
      case "Closest":
        return s.specs.forEach((c, i) => walk(c, `${path}.${i}`))
      case "Between": {
        const was = blended
        blended = true
        s.specs.forEach((c, i) => walk(c, `${path}.${i}`))
        blended = was
        return
      }
      case "WhenFar":
        walk(s.spec, `${path}.s`)
        return walk(s.background, `${path}.b`)
      default:
        return walk(s.spec, path)
    }
  }
  walk(spec, "")
  const memory: Memory = {
    model,
    scene,
    part,
    grab,
    spec,
    leaves,
    list: [...leaves.values()],
    varies,
    winners: new Map(),
    check: options.check,
    keep: options.keep ?? 32,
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

interface Result {
  readonly gap: number
  /** The nearest target anywhere below, sticky or not: what `whenFar` measures. */
  readonly near: number
  readonly area: number
  readonly leaf: Leaf | undefined
  readonly vary: VaryMemory | undefined
  readonly weights: ReadonlyArray<readonly [Leaf, number]> | undefined
}

const none: Result = {
  gap: Infinity,
  near: Infinity,
  area: Infinity,
  leaf: undefined,
  vary: undefined,
  weights: undefined
}

/** A leaf's gap as the match sees it now: its effective target plus what it still owes, or 0 inside its zone. */
export const gapOf = (leaf: Leaf, p: Point): number => {
  if (leaf.check === "bad") return Infinity
  if (leaf.zone !== undefined) return leaf.effBox !== undefined && inBox(leaf.effBox, p) ? leaf.penalty : Infinity
  return leaf.eff === undefined ? Infinity : hyp(leaf.eff, p) + leaf.penalty
}

const areaOf = (leaf: Leaf) => (leaf.effBox === undefined ? Infinity : leaf.effBox.width * leaf.effBox.height)

/** Checks a state before it may be shown; a state that fails never wins. */
const checked = (m: Memory, leaf: Leaf): boolean => {
  if (leaf.check === "unknown") {
    const r = m.check(m.model, leaf.choice.patch)
    leaf.check = r === undefined ? "bad" : "ok"
    leaf.next = r?.next
  }
  return leaf.check === "ok"
}

const solve = (node: Extract<Node, { _tag: "Vary" }>, v: VaryMemory, p: Point): ReadonlyArray<number> => {
  const guess = node.guess
  if (guess === undefined) return v.params
  const at = (q: ReadonlyArray<number>) => {
    const g = guess(q)
    return { x: g.x + v.offset.x, y: g.y + v.offset.y }
  }
  let q = [...v.params]
  // Gauss-Newton on the guess, slopes by finite differences: a few plain calls, no render.
  for (let it = 0; it < 4; it++) {
    const g0 = at(q)
    const r = [p.x - g0.x, p.y - g0.y]
    const J = q.map((_, i) => {
      const h = 1e-3 * Math.max(1, Math.abs(q[i] ?? 0))
      const g1 = at(q.map((x, j) => (j === i ? x + h : x)))
      return [(g1.x - g0.x) / h, (g1.y - g0.y) / h] as const
    })
    const n = q.length
    const A = Array.from(
      { length: n },
      (_, i) => Array.from({ length: n }, (_, j) => J[i]![0] * J[j]![0] + J[i]![1] * J[j]![1] + (i === j ? 1e-9 : 0))
    )
    const b = J.map((d) => d[0] * r[0]! + d[1] * r[1]!)
    const dq = gauss(A, b)
    q = q.map((x, i) => x + (dq[i] ?? 0))
    if (Math.hypot(...dq) < 1e-6) break
  }
  // The constraint: the farthest point on the way from the last params that keeps every entry at most 0.
  const constraint = node.constraint
  if (constraint !== undefined && constraint(q).some((c) => c > 1e-9)) {
    let lo = 0
    let hi = 1
    const from = v.params
    const mid = (t: number) => from.map((x, i) => x + t * ((q[i] ?? x) - x))
    for (let it = 0; it < 30; it++) {
      const t = (lo + hi) / 2
      if (constraint(mid(t)).every((c) => c <= 1e-9)) lo = t
      else hi = t
    }
    q = mid(lo)
  }
  return q
}

const gauss = (A: Array<Array<number>>, b: Array<number>): Array<number> => {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]!])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r
    ;[M[c], M[p]] = [M[p]!, M[c]!]
    const d = M[c]![c]!
    if (Math.abs(d) < 1e-12) return Array(n).fill(0)
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r]![c]! / d
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!
    }
  }
  return M.map((row, i) => row[n]! / row[i]!)
}

const evaluate = (m: Memory, s: Spec, path: string, p: Point, commit: boolean, out: Mods): Result => {
  switch (s._tag) {
    case "Fixed":
    case "Switch":
    case "DropTarget": {
      const leaf = m.leaves.get(s.state.key)!
      const gap = gapOf(leaf, p)
      return { gap, near: gap, area: areaOf(leaf), leaf, vary: undefined, weights: undefined }
    }
    case "Vary": {
      const v = m.varies.get(path)!
      const q = solve(s, v, p)
      if (commit) {
        v.params = q
        v.choice = s.state(q)
        v.wanted = q
      }
      const g = s.guess === undefined ? v.grab : s.guess(q)
      const at = g === undefined ? undefined : { x: g.x + v.offset.x, y: g.y + v.offset.y }
      const gap = at === undefined ? Infinity : hyp(at, p)
      return { gap, near: gap, area: Infinity, leaf: undefined, vary: v, weights: undefined }
    }
    case "Closest": {
      const results = s.specs.map((c, i) => evaluate(m, c, `${path}.${i}`, p, commit, out))
      const pick = (): number => {
        let best = -1
        for (let i = 0; i < results.length; i++) {
          const r = results[i]!
          if (r.gap === Infinity) continue
          const b = best < 0 ? undefined : results[best]!
          if (b === undefined || r.gap < b.gap || (r.gap === b.gap && r.area < b.area)) best = i
        }
        const was = m.winners.get(path)
        if (was !== undefined && best >= 0 && was !== best) {
          const w = results[was]
          if (w !== undefined && w.gap !== Infinity && w.gap - results[best]!.gap < s.stickiness) best = was
        }
        return best
      }
      let best = pick()
      // A state is checked before it is first shown; one that fails is out, and the next nearest is tried.
      while (commit && best >= 0) {
        const leaf = results[best]!.leaf
        if (leaf === undefined || checked(m, leaf)) break
        results[best] = none
        best = pick()
      }
      if (commit && best >= 0) m.winners.set(path, best)
      const near = Math.min(...results.map((r) => r.near))
      return best < 0 ? { ...none, near } : { ...results[best]!, near }
    }
    case "Between": {
      const results = s.specs.map((c, i) => evaluate(m, c, `${path}.${i}`, p, commit, out))
      let total = 0
      const weights: Array<readonly [Leaf, number]> = []
      for (const r of results) {
        const leaf = r.leaf
        if (leaf === undefined || r.gap === Infinity || leaf.scene === undefined || (commit && !checked(m, leaf))) {
          continue
        }
        const w = leaf.fade / Math.max(1e-6, r.gap) ** s.sharpness
        if (w > 0) (weights.push([leaf, w]), (total += w))
      }
      const near = Math.min(...results.map((r) => r.near))
      if (total === 0) return { ...none, near }
      let heaviest = weights[0]!
      for (const w of weights) if (w[1] > heaviest[1]) heaviest = w
      const gap = Math.min(...results.map((r) => r.gap))
      return {
        gap,
        near,
        area: Infinity,
        leaf: heaviest[0],
        vary: undefined,
        weights: weights.map(([l, w]) => [l, w / total] as const)
      }
    }
    case "WhenFar": {
      const r = evaluate(m, s.spec, `${path}.s`, p, commit, out)
      if (r.near <= s.gap) return r
      out.far += `${path};`
      return evaluate(m, s.background, `${path}.b`, p, commit, out)
    }
    case "Floating":
      out.floating = true
      if (s.snap !== undefined) out.snap = s.snap
      return evaluate(m, s.spec, path, p, commit, out)
    case "OnDrop":
      out.onDrop.push(s.f)
      return evaluate(m, s.spec, path, p, commit, out)
    case "During":
      out.during.push(s.f)
      return evaluate(m, s.spec, path, p, commit, out)
    case "Chaining":
      out.chaining = true
      return evaluate(m, s.spec, path, p, commit, out)
    case "Transition":
      return evaluate(m, s.spec, path, p, commit, out)
  }
}

interface Mods {
  far: string
  floating: boolean
  snap: number | undefined
  onDrop: Array<(choice: Choice, model: unknown) => Choice>
  during: Array<(scene: Scene.Scene, frame: unknown) => Scene.Scene>
  chaining: boolean
}

/** The state the pointer is matched to under the targets in force. `commit` keeps winners and checks. */
export const decide = (m: Memory, p: Point, commit: boolean): Shown => {
  const mods: Mods = { far: "", floating: false, snap: undefined, onDrop: [], during: [], chaining: false }
  const r = evaluate(m, m.spec, "", p, commit, mods)
  return { leaf: r.leaf, vary: r.vary, weights: r.weights, ...mods }
}

/** A pointer move: the targets glide by the distance travelled, then the match runs. Plain, O(states). */
export const step = (m: Memory, p: Point): void => {
  if (!glide(m, p)) return
  m.shown = decide(m, p, true)
  adoptPending(m)
}

/** The pointer moved: every gliding target moves toward its render by the distance travelled. */
export const glide = (m: Memory, p: Point): boolean => {
  const d = hyp(p, m.pointer)
  m.pointer = p
  if (d === 0) return false
  for (const leaf of m.list) {
    if (leaf.penalty > 0) leaf.penalty = Math.max(0, leaf.penalty - d)
    if (leaf.fade < 1 && leaf.scene !== undefined) leaf.fade = Math.min(1, leaf.fade + d / ADMIT)
    if (leaf.target !== undefined && leaf.eff !== undefined && leaf.eff !== leaf.target) {
      const left = hyp(leaf.eff, leaf.target)
      leaf.eff = left <= d
        ? leaf.target
        : {
          x: leaf.eff.x + ((leaf.target.x - leaf.eff.x) * d) / left,
          y: leaf.eff.y + ((leaf.target.y - leaf.eff.y) * d) / left
        }
    }
    if (leaf.box !== undefined && leaf.effBox !== undefined && leaf.effBox !== leaf.box) {
      leaf.effBox = glideBox(leaf.effBox, leaf.box, d)
    }
  }
  return true
}

/** Targets still gliding are adopted the moment adopting them no longer changes the match: nearest first, a few. */
export const adoptPending = (m: Memory): void => {
  let tries = 0
  for (const leaf of pending(m)) {
    if (tries++ >= 8) break
    adopt(m, leaf)
  }
}

const pending = (m: Memory): Array<Leaf> =>
  m.list
    .filter((l) =>
      !l.blended &&
      (l.penalty > 0 || (l.target !== undefined && l.eff !== l.target) || (l.box !== undefined && l.effBox !== l.box))
    )
    .sort((a, b) => gapOf(a, m.pointer) - gapOf(b, m.pointer))

const snappedOf = (m: Memory, s: Shown): boolean =>
  s.snap !== undefined && s.leaf?.eff !== undefined && hyp(s.leaf.eff, m.pointer) <= s.snap

/**
 * Takes a landed target at once when the match at the pointer stays as it is (the same state shown, snapped or
 * not), so nothing shown moves; otherwise it keeps gliding at the pointer's pace. A blend's targets only glide.
 */
const adopt = (m: Memory, leaf: Leaf): boolean => {
  if (leaf.blended) return false
  const eff = leaf.eff
  const effBox = leaf.effBox
  const penalty = leaf.penalty
  if (leaf.target !== undefined) leaf.eff = leaf.target
  if (leaf.box !== undefined) leaf.effBox = leaf.box
  leaf.penalty = 0
  const d = decide(m, m.pointer, false)
  if (
    d.leaf === m.shown.leaf && d.vary === m.shown.vary && d.far === m.shown.far &&
    snappedOf(m, d) === snappedOf(m, m.shown)
  ) return true
  leaf.eff = eff
  leaf.effBox = effBox
  leaf.penalty = penalty
  return false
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

/** The next leaf to draw: the nearest to the pointer by what the match uses now; a vary's newest solution first. */
export const next = (m: Memory): { readonly leaf: Leaf } | { readonly vary: VaryMemory } | undefined => {
  const shown = m.shown.leaf
  if (shown !== undefined && shown.scene === undefined && shown.check === "ok") return { leaf: shown }
  for (const v of m.varies.values()) if (v.wanted !== undefined) return { vary: v }
  let best: Leaf | undefined
  let bestD = Infinity
  for (const leaf of m.list) {
    if (leaf.drawn || leaf.check === "bad") continue
    const d = leaf.eff !== undefined
      ? hyp(leaf.eff, m.pointer)
      : leaf.effBox !== undefined
      ? boxGap(leaf.effBox, m.pointer)
      : 1e9
    if (d < bestD) (bestD = d), (best = leaf)
  }
  return best === undefined ? undefined : { leaf: best }
}

const boxGap = (b: Box, p: Point) =>
  Math.hypot(Math.max(b.x - p.x, 0, p.x - b.x - b.width), Math.max(b.y - p.y, 0, p.y - b.y - b.height))

/** The model a leaf's render draws, checked; undefined when the state fails the check. */
export const nextModel = (m: Memory, leaf: Leaf): unknown => (checked(m, leaf) ? leaf.next : undefined)

/**
 * A leaf's render landed: its target is read from the scene. Nothing the match uses moves until the pointer does: a
 * guessed target glides from its guess, an unguessed one enters owing `ADMIT`, and a blend's weight fades in.
 */
export const land = (m: Memory, leaf: Leaf, scene: Scene.Scene | undefined): void => {
  leaf.drawn = true
  if (scene === undefined) {
    leaf.check = "bad"
    return
  }
  leaf.used = ++m.tick
  leaf.scene = scene
  if (leaf.zone !== undefined) {
    if (leaf.zoneIn === "state") {
      const z = mainMark(scene, leaf.zone)
      leaf.box = z === undefined ? undefined : Scenes.bounds([z])
      if (leaf.effBox === undefined && leaf.box !== undefined) (leaf.effBox = leaf.box), (leaf.penalty = ADMIT)
    }
  } else {
    leaf.target = grabIn(scene, leaf.part, m.grab)
    if (leaf.eff === undefined && leaf.target !== undefined) (leaf.eff = leaf.target), (leaf.penalty = ADMIT)
  }
  adopt(m, leaf)
  // Scenes are kept for the nearest `keep` leaves; targets for all.
  let held = 0
  for (const l of m.list) if (l.scene !== undefined && l.choice.patch.length > 0) held++
  if (held > m.keep) {
    let far: Leaf | undefined
    let farD = -1
    for (const l of m.list) {
      if (l.scene === undefined || l === m.shown.leaf || l.choice.patch.length === 0) continue
      const d = l.eff === undefined ? Infinity : hyp(l.eff, m.pointer)
      if (d > farD) (farD = d), (far = l)
    }
    if (far !== undefined) far.scene = undefined
  }
}

/** A vary's render landed: the offset between its guess and the drawn grab is what the next solves correct by. */
export const landVary = (m: Memory, v: VaryMemory, params: ReadonlyArray<number>, scene: Scene.Scene): void => {
  const node = v.node
  v.scene = scene
  v.sceneParams = params
  const g = grabIn(scene, partAfter(m.part, v.choice), m.grab)
  v.grab = g
  if (g !== undefined && node.guess !== undefined) {
    const at = node.guess(params)
    v.offset = { x: g.x - at.x, y: g.y - at.y }
  }
  if (v.wanted === params) v.wanted = undefined
}

/**
 * When the shown state is a switch (or the spec chains) and its render has landed, the drag goes on from it: a new
 * memory whose start is that state, so what is shown stays the same state and nothing jumps.
 */
export const switched = (
  m: Memory,
  respec: (model: unknown, scene: Scene.Scene, part: string) => Spec
): Memory | undefined => {
  const leaf = m.shown.leaf
  if (leaf === undefined || leaf.choice.patch.length === 0 || leaf.scene === undefined || leaf.check !== "ok") {
    return undefined
  }
  const follow = leaf.switchTo ??
    (m.shown.chaining ? (model: unknown) => respec(model, leaf.scene!, leaf.part) : undefined)
  if (follow === undefined) return undefined
  return press({
    model: leaf.next,
    scene: leaf.scene,
    part: leaf.part,
    at: m.pointer,
    spec: follow(leaf.next),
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
export const blend = (weights: ReadonlyArray<readonly [Scene.Scene, number]>): Scene.Scene => {
  const [base] = weights.reduce((a, b) => (b[1] > a[1] ? b : a))
  if (weights.length === 1) return base
  const byId = weights.map(([s, w]) => [new Map(s.marks.map((mk) => [mk.id, mk] as const)), w] as const)
  const marks = base.marks.map((mk) => {
    const lerp = (get: (m: Mark) => number | undefined) => {
      let sum = 0
      let wsum = 0
      for (const [ids, w] of byId) {
        const other = ids.get(mk.id)
        const v = other === undefined ? undefined : get(other)
        if (v !== undefined) (sum += v * w), (wsum += w)
      }
      return wsum === 0 ? get(mk)! : sum / wsum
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
        const points = mk.outline.points.map((_, i) =>
          lerp((o) => (o._tag === "Path" && o.outline.points.length === n ? o.outline.points[i] : undefined))
        )
        return { ...mk, outline: { ...mk.outline, points } }
      }
      case "Rect":
        return {
          ...mk,
          x: lerp((o) => (o._tag === "Rect" ? o.x : undefined)),
          y: lerp((o) => (o._tag === "Rect" ? o.y : undefined)),
          width: lerp((o) => (o._tag === "Rect" ? o.width : undefined)),
          height: lerp((o) => (o._tag === "Rect" ? o.height : undefined))
        }
      default:
        return { ...mk, x: lerp((o) => ("x" in o ? o.x : undefined)), y: lerp((o) => ("y" in o ? o.y : undefined)) }
    }
  })
  return { ...base, marks }
}

export interface Frame {
  readonly choice: Choice | undefined
  readonly scene: Scene.Scene
  readonly pointer: Point
  readonly drawn: number
  readonly states: number
  readonly settled: boolean
}

/** The frame the memory shows: the state's render (or the scene on screen until it lands), the part floating. */
export const frame = (m: Memory): Frame => {
  const s = m.shown
  const leaf = s.leaf
  let scene: Scene.Scene = m.scene
  let part = m.part
  if (s.weights !== undefined && s.weights.length > 0) {
    scene = blend(s.weights.filter(([l]) => l.scene !== undefined).map(([l, w]) => [l.scene!, w] as const))
    part = s.weights[0]![0].part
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
    const snapped = s.snap !== undefined && leaf?.eff !== undefined && hyp(leaf.eff, m.pointer) <= s.snap
    if (g !== undefined && !snapped) scene = shift(scene, part, { x: m.pointer.x - g.x, y: m.pointer.y - g.y })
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
  const base = s.vary?.choice ?? leaf?.choice
  const own = base === undefined || base.patch.length === 0 ? undefined : s.onDrop.reduce((c, f) => f(c, m.model), base)
  const choice = own === undefined
    ? m.before.length === 0
      ? undefined
      : { key: m.beforeKeys.join(">"), gesture: "custom" as const, label: "", patch: m.before, layout: [] }
    : m.before.length === 0
    ? own
    : { ...own, key: [...m.beforeKeys, own.key].join(">"), patch: [...m.before, ...own.patch] }
  const f: Frame = { choice, scene, pointer: m.pointer, drawn, states: m.list.length + m.varies.size, settled }
  return s.during.length === 0 ? f : { ...f, scene: s.during.reduce((sc, fn) => fn(sc, f), scene) }
}

/** Every discrete state the spec reaches, in key order of the walk; a vary adds its state nudged per number. */
export const reach = (spec: Spec): ReadonlyArray<Choice> => {
  const out: Array<Choice> = []
  const seen = new Set<string>()
  const walk = (s: Spec): void => {
    switch (s._tag) {
      case "Fixed":
      case "Switch":
      case "DropTarget":
        if (!seen.has(s.state.key)) (seen.add(s.state.key), out.push(s.state))
        return
      case "Vary":
        return s.params.forEach((_, i) => {
          for (const sign of [-1, 1]) {
            const q = s.params.map((x, j) => (j === i ? x + sign * (s.step?.[i] ?? 8) : x))
            if (s.constraint === undefined || s.constraint(q).every((c) => c <= 0)) out.push(s.state(q))
          }
        })
      case "Closest":
      case "Between":
        return s.specs.forEach(walk)
      case "WhenFar":
        walk(s.spec)
        return walk(s.background)
      default:
        return walk(s.spec)
    }
  }
  walk(spec)
  return out.filter((c) => c.patch.length > 0)
}

/** The plain check a Schema-free drawable has: the patch applies. */
export const applies = (catalog: Parameters<typeof Keys.collsOf>[0]): Check => (model, patch) => {
  const r = Plain.apply(Keys.collsOf(catalog), model, patch)
  return "doc" in r ? { next: r.doc } : undefined
}
