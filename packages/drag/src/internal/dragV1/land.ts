/**
 * Renders landing. Which state the engine draws next (nearest the pointer first) and the model it draws; each landed
 * render's target, admitted at the pointer's pace; a `vary`'s probes and solutions; a switch's new start. Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type { Choice } from "./dragTypes.ts"
import { activeLeaf, adopt, checked, press } from "./match.ts"
import {
  ADMIT,
  type BlendMemory,
  boxOf,
  grabIn,
  hyp,
  isBad,
  isDrawn,
  type Leaf,
  leafScene,
  mainMark,
  type Memory,
  partAfter,
  reading,
  type VaryMemory
} from "./memory.ts"
import { type Node, nodeOf, type Params } from "./nodes.ts"
import { predict } from "./solve.ts"

type Point = Scene.Point
type Box = Scene.Box

/** A vary's solution to draw. */
export interface VaryJob {
  readonly vary: VaryMemory
  readonly params: Params
}

/** A blend by the join to draw. */
export interface BlendJob {
  readonly blend: BlendMemory
  readonly choice: Choice
}

export type Job<M> = { readonly leaf: Leaf<M> } | VaryJob | BlendJob

const boxGap = (b: Box, p: Point) =>
  Math.hypot(Math.max(b.x - p.x, 0, p.x - b.x - b.width), Math.max(b.y - p.y, 0, p.y - b.y - b.height))

/** How far a leaf is from the pointer, by what the match uses now: the order renders run in. */
export const distance = <M>(m: Memory<M>, leaf: Leaf<M>): number => {
  const g = leaf.geom
  if (g._tag === "Point") return g.eff !== undefined ? hyp(g.eff, m.pointer) : 1e9
  return g.effBox !== undefined ? boxGap(g.effBox, m.pointer) : 1e9
}

/** The nearest state undrawn that `keep` keeps. */
const nearest = <M>(m: Memory<M>, keep: (leaf: Leaf<M>) => boolean): Leaf<M> | undefined => {
  let best: Leaf<M> | undefined
  let bestD = Infinity
  for (const leaf of m.list) {
    if (isDrawn(leaf) || isBad(leaf) || !keep(leaf)) continue
    const d = distance(m, leaf)
    if (d < bestD) [bestD, best] = [d, leaf]
  }
  return best
}

/**
 * The next render: the shown state's if it has none; a vary's newest solution; else the nearest state undrawn. With
 * a join, a `between`'s states come first and then its newest blend, so the blend never waits behind other states.
 */
export const next = <M>(m: Memory<M>): Job<M> | undefined => {
  const shown = activeLeaf(m.shown.active)
  if (shown !== undefined && !isBad(shown) && shown.status._tag !== "Pending" && leafScene(shown) === undefined) {
    return { leaf: shown }
  }
  for (const v of m.varies.values()) if (v.wanted !== undefined) return { vary: v, params: v.wanted }
  if (m.blend !== undefined) {
    const blended = nearest(m, (leaf) => leaf.blended)
    if (blended !== undefined) return { leaf: blended }
    for (const b of m.blends.values()) if (b.wanted !== undefined) return { blend: b, choice: b.wanted }
  }
  const best = nearest(m, () => true)
  return best === undefined ? undefined : { leaf: best }
}

/** A blend's render landed: it is shown from now on, till a newer one lands. */
export const landBlend = (b: BlendMemory, choice: Choice, scene: Scene.Scene | undefined): void => {
  if (b.wanted === choice) b.wanted = undefined
  if (scene !== undefined) b.scene = scene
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

/** A switch, a chain and a blend by the join go on from a state's model, once it is drawn; any other lets it go. */
const keepsModel = <M>(m: Memory<M>, leaf: Leaf<M>): boolean =>
  leaf.follow !== undefined || m.chains || (leaf.blended && m.blend !== undefined)

/**
 * A leaf's render landed: its target is read from the scene. Nothing the match uses moves until the pointer does: a
 * guessed target glides from its guess, an unguessed one enters owing `ADMIT`, and a blend's weight fades in. The
 * state's model is let go (a switch keeps it), and scenes are kept for the nearest `keep` states only.
 */
export const land = <M>(m: Memory<M>, leaf: Leaf<M>, scene: Scene.Scene | undefined): void => {
  if (scene === undefined) return void (leaf.status = { _tag: "Bad" })
  const st = leaf.status
  const prevNext = st._tag === "Checked" || st._tag === "Drawn" ? st.next : undefined
  leaf.status = { _tag: "Drawn", scene, next: keepsModel(m, leaf) ? prevNext : undefined }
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

const markProbe = (v: VaryMemory, probe: number, delta: number, slope?: Point): void => {
  v.probed[probe] = (v.probed[probe] ?? 0) | (delta > 0 ? 1 : 2)
  if (slope !== undefined) v.slope[probe] = slope
  v.wanted = nextMissingProbe(v)
}

/** A vary's render landed: the offset (or, with no guess, the slope) the next solves correct by. */
export const landVary = <M>(m: Memory<M>, v: VaryMemory, params: Params, scene: Scene.Scene | undefined): void => {
  if (v.wanted === params) v.wanted = undefined
  const a = v.anchor
  const dq = a === undefined ? undefined : Array.map(a.params, (x, i) => (params[i] ?? 0) - x)
  // A probe's render: the one number that moved since the anchor, while its slope is unknown.
  const probe = dq === undefined ? Option.none<number>() : Option.filter(
    Array.findFirstIndex(dq, (d) => d !== 0),
    (k) => v.slope[k] === undefined && Array.every(dq, (d, i) => i === k || d === 0)
  )
  if (scene === undefined) {
    if (v.node.guess === undefined && Option.isSome(probe)) markProbe(v, probe.value, dq?.[probe.value] ?? 0)
    return
  }
  ;[v.scene, v.sceneParams] = [scene, params]
  const g = v.grab = grabIn(scene, partAfter(m.part, v.node.state(params), m.grab), m.grab)
  if (g === undefined) return
  if (v.node.guess !== undefined) {
    const at = v.node.guess(params)
    v.offset = { x: g.x - at.x, y: g.y - at.y }
    return
  }
  if (a === undefined || dq === undefined) return
  if (Option.isSome(probe)) {
    const d = dq[probe.value] ?? 1
    return markProbe(v, probe.value, d, { x: (g.x - a.grab.x) / d, y: (g.y - a.grab.y) / d })
  }
  const [p, dd] = [predict(v, params), Number.sumAll(Array.map(dq, (d) => d * d))]
  if (p !== undefined && dd > 0) {
    v.slope = Array.map(v.slope, (s, i) => ({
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
    blend: m.blend,
    before: [...m.before, ...leaf.choice.patch],
    beforeKeys: [...m.beforeKeys, leaf.key]
  })
}
