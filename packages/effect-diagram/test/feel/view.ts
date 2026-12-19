/**
 * What the hand-built engines draw with: the slider's drawings mixed mark by mark, a part moved or left out, and the
 * pointer's velocity by least squares. Plain.
 */
import * as Color from "effect-diagram/Color"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { isRect } from "../tags.ts"

type Point = Scene.Point

const lerpN = (a: number, b: number, t: number): number => a + (b - a) * t

/** Two fills a share `t` of the way apart in OKLab (the slider's are opaque), as `oklab()`; `b`'s at once if `now`. */
const mixFill = (a: string | undefined, b: string | undefined, t: number, now: boolean): string | undefined => {
  if (a === b || a === undefined || b === undefined || now) return now ? b : a
  const p = Color.toOklab(a)
  const q = Color.toOklab(b)
  if (Option.isNone(p) || Option.isNone(q)) return t < 0.5 ? a : b
  const x = p.value
  const y = q.value
  return `oklab(${lerpN(x[0], y[0], t)} ${lerpN(x[1], y[1], t)} ${lerpN(x[2], y[2], t)})`
}

/**
 * A mark a share `t` of the way to another of the same id: a box's edges and its fill, the rest of `a` kept; with
 * `paintAtOnce`, the fill `b`'s already.
 */
const mixMark = (a: Scene.Mark, b: Scene.Mark | undefined, t: number, paintAtOnce: boolean): Scene.Mark => {
  if (b === undefined || !isRect(a) || !isRect(b)) return t < 0.5 || b === undefined ? a : b
  const fill = mixFill(a.paint?.fill, b.paint?.fill, t, paintAtOnce)
  return {
    ...a,
    x: lerpN(a.x, b.x, t),
    y: lerpN(a.y, b.y, t),
    width: lerpN(a.width, b.width, t),
    height: lerpN(a.height, b.height, t),
    ...(fill === a.paint?.fill ? {} : { paint: { ...a.paint, fill } })
  }
}

/**
 * Two drawings mixed: each mark of `a` a share `t` of the way to `b`'s mark of the same id; with `paintAtOnce`, each
 * box mixed but its fill `b`'s already.
 */
export const mix = (a: Scene.Scene, b: Scene.Scene, t: number, paintAtOnce = false): Scene.Scene => {
  if (t <= 0) return a
  if (t >= 1) return b
  const byId = new Map(Array.map(b.marks, (m) => [m.id, m] as const))
  return Scene.modify(a, () => ({ marks: Array.map(a.marks, (m) => mixMark(m, byId.get(m.id), t, paintAtOnce)) }))
}

/** Drawings mixed by weights that sum to 1 (as `mix`, a mark at a time); the first drawing gives the marks' order. */
export const blend = (scenes: ReadonlyArray<Scene.Scene>, weights: ReadonlyArray<number>): Scene.Scene => {
  let out = scenes[0] ?? Scene.empty(0, 0)
  let sum = weights[0] ?? 0
  for (let i = 1; i < scenes.length; i++) {
    const w = weights[i] ?? 0
    const next = scenes[i]
    if (w <= 0 || next === undefined) continue
    sum += w
    out = mix(out, next, w / sum)
  }
  return out
}

/** The marks of a part moved by `d`. */
export const shiftPart = (scene: Scene.Scene, part: string, d: Point): Scene.Scene =>
  d.x === 0 && d.y === 0
    ? scene
    : Scene.modify(scene, (s) => ({ marks: Array.map(s.marks, (m) => (m.part === part ? Scene.move(m, d) : m)) }))

/** The drawing without the marks of a part. */
export const withoutPart = (scene: Scene.Scene, part: string): Scene.Scene =>
  Scene.filter(scene, (m) => m.part !== part)

/** Every mark not of `part` a share `t` of the way from `from` to `to`; the part's own marks as `to` draws them. */
export const reflow = (from: Scene.Scene, to: Scene.Scene, part: string, t: number): Scene.Scene => {
  if (t >= 1) return to
  const byId = new Map(Array.map(from.marks, (m) => [m.id, m] as const))
  return Scene.modify(to, (s) => ({
    marks: Array.map(s.marks, (m) => {
      const old = byId.get(m.id)
      return m.part === part || old === undefined ? m : mixMark(old, m, t, false)
    })
  }))
}

// ── Velocity ──────────────────────────────────────────────────────────────────

/** A point the pointer passed, in screen px, and when; `coalesced` when the host merged it into a later sample. */
export interface Passed {
  readonly at: Point
  readonly t: number
  readonly coalesced?: boolean
}

/** Solves a 3 by 3 system by Cramer's rule; none when it is singular. */
const solve3 = (
  m: ReadonlyArray<ReadonlyArray<number>>,
  r: ReadonlyArray<number>
): ReadonlyArray<number> | undefined => {
  const at = (i: number, j: number) => m[i]?.[j] ?? 0
  const det = (c: (i: number, j: number) => number) =>
    c(0, 0) * (c(1, 1) * c(2, 2) - c(1, 2) * c(2, 1)) - c(0, 1) * (c(1, 0) * c(2, 2) - c(1, 2) * c(2, 0)) +
    c(0, 2) * (c(1, 0) * c(2, 1) - c(1, 1) * c(2, 0))
  const d = det(at)
  if (Math.abs(d) < 1e-12) return undefined
  return Array.map([0, 1, 2], (k) => det((i, j) => (j === k ? r[i] ?? 0 : at(i, j))) / d)
}

/** The slope at τ = 0 of a least-squares polynomial (degree 1 or 2) through (τ, v). */
const slope = (ts: ReadonlyArray<number>, vs: ReadonlyArray<number>, degree: 1 | 2): number | undefined => {
  const n = degree + 1
  const m = Array.makeBy(n, (i) => Array.makeBy(n, (j) => Array.reduce(ts, 0, (s, t) => s + t ** (i + j))))
  const r = Array.makeBy(n, (i) => Array.reduce(ts, 0, (s, t, k) => s + (vs[k] ?? 0) * t ** i))
  if (degree === 2) return solve3(m, r)?.[1]
  const a = m[0]?.[0] ?? 0
  const b = m[0]?.[1] ?? 0
  const c = m[1]?.[0] ?? 0
  const d = m[1]?.[1] ?? 0
  const det = a * d - b * c
  return Math.abs(det) < 1e-12 ? undefined : (a * (r[1] ?? 0) - c * (r[0] ?? 0)) / det
}

/** The points within the last 100 ms, the newest 20 at most. */
export const window = (passed: ReadonlyArray<Passed>, now: number): ReadonlyArray<Passed> =>
  Array.takeRight(Array.filter(passed, (p) => Number.between(p.t, { minimum: now - 100, maximum: now })), 20)

/** When the pointer last moved: the newest point not where the one before it was. */
export const movedAt = (passed: ReadonlyArray<Passed>): number => {
  for (let i = passed.length - 1; i > 0; i--) {
    const a = passed[i]
    const b = passed[i - 1]
    if (a !== undefined && b !== undefined && (a.at.x !== b.at.x || a.at.y !== b.at.y)) return a.t
  }
  return -Infinity
}

/** Screen px per ms by a least-squares fit of `degree` over the window, zero after a 40 ms rest (C2's `velocity`). */
export const fitted = (degree: 1 | 2) => (passed: ReadonlyArray<Passed>, now: number): Point => {
  const w = window(passed, now)
  if (w.length < 2 || now - movedAt(passed) >= 40) return { x: 0, y: 0 }
  const ts = Array.map(w, (p) => p.t - now)
  const fit = (vs: ReadonlyArray<number>) =>
    (degree === 2 && w.length >= 3 ? slope(ts, vs, 2) : undefined) ?? slope(ts, vs, 1) ?? 0
  return { x: fit(Array.map(w, (p) => p.at.x)), y: fit(Array.map(w, (p) => p.at.y)) }
}

/** Screen px per ms from the last two samples alone, coalesced points left out: a rate that depends on the host's. */
export const lastTwo = (passed: ReadonlyArray<Passed>, now: number): Point => {
  const own = Array.filter(passed, (p) => p.coalesced !== true)
  const a = own[own.length - 2]
  const b = own[own.length - 1]
  if (a === undefined || b === undefined || b.t === a.t || now - movedAt(own) >= 40) return { x: 0, y: 0 }
  return { x: (b.at.x - a.at.x) / (b.t - a.t), y: (b.at.y - a.at.y) / (b.t - a.t) }
}
