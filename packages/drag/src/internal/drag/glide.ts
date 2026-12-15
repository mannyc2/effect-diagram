/**
 * The pointer pays for every change. A move past the jitter pays its travel, a third of the admission at most a
 * sample, so a flick never lands a render whole; a sample within the jitter of where the pointer last moved is hand
 * tremor, which pays by time (the admission over `admitMs`) and never changes the match, nor makes the first, so a
 * press held still shows the start; time the pointer rests through with no sample at all pays so too (`restTill`). A
 * landed target glides from its guess by what is paid, a blend's new state fades in by it, so does a render landed
 * under the pointer over the scene that was on screen, and a target whose adoption would change nothing shown is
 * adopted at once. Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { activeLeaf, decide, gapOf, matchIdOf, sameActive } from "./match.ts"
import { heldAt, hyp, isFinitePoint, type Leaf, leafScene, type Memory, type Shown } from "./memory.ts"

type Point = Scene.Point
type Box = Scene.Box

const toward = (from: Point, to: Point, d: number): Point => {
  const left = hyp(from, to)
  return left <= d ? to : { x: from.x + ((to.x - from.x) * d) / left, y: from.y + ((to.y - from.y) * d) / left }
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

/** Where a held part an edit moved is home: drawn where its scene draws it (`Memory.hold`). */
const HOME: Point = { x: 0, y: 0 }

/**
 * Every gliding target moves toward its render by `d`, every penalty is paid down by it, every fade grows by it, and a
 * held part an edit moved, once the pointer has moved, goes home by it.
 */
export const glide = <M, A>(m: Memory<M, A>, d: number): void => {
  if (!(d > 0)) return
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
  const display = m.display
  if (display !== undefined) {
    display.fade = Math.min(1, display.fade + d / (m.feel.admit * display.span))
    if (display.fade >= 1) m.display = undefined
  }
  const hold = m.hold
  if (hold?.free === true) {
    hold.by = toward(hold.by, HOME, d)
    if (hold.by === HOME) m.hold = undefined
  }
}

/**
 * The pointer rested till `t` (ms, the drag's time) with no sample: paid as tremor pays, by time, and nothing else
 * moves. What the actor's timer pays while a fade is under way and no sample comes.
 */
export const restTill = <M, A>(m: Memory<M, A>, t: number): void => {
  const elapsed = t - m.t
  if (!(elapsed > 0)) return
  const { admit, admitMs } = m.feel
  m.t = t
  glide(m, m.kernel.admission(admit * Math.min(1, elapsed / admitMs), admit))
}

/** Whether a floating part snaps to its place in the state shown: its grabbed point, where held, within the radius. */
export const snappedOf = <M, A>(m: Memory<M, A>, s: Shown<M, A>): boolean => {
  if (s.snap === undefined) return false
  const leaf = activeLeaf(s.active)
  return leaf?.geom._tag === "Point" && leaf.geom.eff !== undefined && hyp(leaf.geom.eff, heldAt(m)) <= s.snap
}

const sameFar = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && Array.every(Array.fromIterable(a), (path) => b.has(path))

/**
 * Takes a landed target at once when the match at the pointer stays as it is (the same state shown, the same
 * backgrounds on, snapped or not), so nothing shown moves; otherwise it keeps gliding at the pointer's pace. A blend's
 * targets only glide. The trial runs without tremor's hold: a target is adopted only where the plain match keeps it.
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
  const d = decide(m, m.pointer, { commit: false, hold: false })
  const s = m.shown
  if (sameActive(d.active, s.active) && sameFar(d.far, s.far) && snappedOf(m, d) === snappedOf(m, s)) return
  if (g._tag === "Point") g.eff = savedEff
  else g.effBox = savedBox
  leaf.penalty = penalty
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
  const at = heldAt(m)
  for (const leaf of m.list) {
    if (!owes(leaf)) continue
    const gap = gapOf(m, leaf, at)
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

/**
 * A pointer sample at `p` (the scene's space) at `t` ms: tremor within the jitter of where the pointer last moved,
 * else a move. Either way the match runs at `p`, once, but for tremor before any match: no tremor sample makes the
 * first, so a press held still matches nothing (drag-semantics 1). Under tremor nothing shown gives way, nor does it
 * give way back to what it changed from within the stickiness of where it changed, whichever combinator changed it
 * (law 3: a trial match finds the way back first). Plain, O(states).
 */
export const step = <M, A>(m: Memory<M, A>, p: Point, t: number): void => {
  if (!isFinitePoint(p)) return
  const { admit, admitMs, jitter } = m.feel
  const tremor = hyp(p, m.anchor) <= jitter
  const elapsed = globalThis.Number.isFinite(t) ? Math.max(0, t - m.t) : 0
  const paid = tremor
    ? m.kernel.admission(admit * Math.min(1, elapsed / admitMs), admit)
    : m.kernel.admission(hyp(p, m.pointer), admit)
  if (!tremor) {
    m.anchor = p
    if (m.hold !== undefined) m.hold.free = true
  }
  m.pointer = p
  if (globalThis.Number.isFinite(t)) m.t = Math.max(m.t, t)
  glide(m, paid)
  if (tremor && !m.matched) return
  m.matched = true
  const [held, was, last] = [heldAt(m, p), matchIdOf(m), m.switched]
  const back = !tremor && m.kernel.hysteresis && last !== undefined && hyp(held, last.at) < last.within &&
    matchIdOf(m, decide(m, p, { commit: false, hold: false }).active) === last.from
  m.shown = decide(m, p, { commit: true, hold: tremor || back })
  if (matchIdOf(m) !== was) m.switched = { at: held, from: was, within: m.shown.within ?? m.feel.stickiness }
  adoptPending(m)
}
