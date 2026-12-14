/**
 * A `vary`'s solve: where its grabbed point sits at some numbers, from its guess or from the slope read off landed
 * renders, and the numbers that put it under the pointer (Gauss-Newton, then the constraint, then the check). Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import type { Memory, VaryMemory } from "./memory.ts"
import type { Params } from "./nodes.ts"

type Point = Scene.Point

/** Where a vary's grabbed point sits at some numbers, as far as is known without drawing them. */
export const predict = (v: VaryMemory, q: Params): Point | undefined => {
  const guess = v.node.guess
  if (guess !== undefined) {
    const g = guess(q)
    return { x: g.x + v.offset.x, y: g.y + v.offset.y }
  }
  const a = v.anchor
  if (a === undefined || Array.some(v.slope, (s) => s === undefined)) return undefined
  let x = a.grab.x
  let y = a.grab.y
  Array.forEach(v.slope, (s, i) => {
    const d = (q[i] ?? 0) - (a.params[i] ?? 0)
    x += (s?.x ?? 0) * d
    y += (s?.y ?? 0) * d
  })
  return { x, y }
}

/** Solves A·x = b for a few unknowns, by elimination with pivoting; a singular system gives no step. */
const linear = (A: Array<Array<number>>, b: Array<number>): Array<number> => {
  const n = b.length
  const rows = Array.map(A, (row, i) => [...row, b[i] ?? 0])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(rows[r]?.[c] ?? 0) > Math.abs(rows[p]?.[c] ?? 0)) p = r
    const pivot = rows[p]
    const here = rows[c]
    if (pivot === undefined || here === undefined || Math.abs(pivot[c] ?? 0) < 1e-12) return Array.map(b, () => 0)
    rows[c] = pivot
    rows[p] = here
    for (let r = 0; r < n; r++) {
      const row = rows[r]
      if (r === c || row === undefined) continue
      const f = (row[c] ?? 0) / (pivot[c] ?? 1)
      for (let k = c; k <= n; k++) row[k] = (row[k] ?? 0) - f * (pivot[k] ?? 0)
    }
  }
  return Array.map(rows, (row, i) => (row[n] ?? 0) / (row[i] ?? 1))
}

/** One Gauss-Newton step from `q` towards putting the grabbed point under `p`, on the prediction's slope there. */
export const gaussNewton = (v: VaryMemory, q: Params, p: Point): Array<number> => {
  const g0 = predict(v, q) ?? p
  const rx = p.x - g0.x
  const ry = p.y - g0.y
  const J = Array.map(q, (x, i) => {
    const h = 1e-3 * Math.max(1, Math.abs(x))
    const g1 = predict(v, Array.map(q, (y, j) => (j === i ? y + h : y))) ?? g0
    return [(g1.x - g0.x) / h, (g1.y - g0.y) / h] as const
  })
  const A = Array.map(J, (a, i) => Array.map(J, (b, j) => a[0] * b[0] + a[1] * b[1] + (i === j ? 1e-9 : 0)))
  return linear(A, Array.map(J, (d) => d[0] * rx + d[1] * ry))
}

/** `q` within the vary's constraint: as far towards it from `from` as the constraint allows, then along each number. */
export const within = (v: VaryMemory, from: Params, q: Params): Params => {
  const constraint = v.node.constraint
  const ok = (x: Params) => constraint === undefined || Array.every(constraint(x), Number.isLessThanOrEqualTo(1e-9))
  if (ok(q)) return q
  const line = (a: Params, b: Params, t: number) => Array.map(a, (x, i) => x + t * ((b[i] ?? x) - x))
  const farthest = (a: Params, b: Params): Params => {
    if (ok(b)) return b
    let lo = 0
    let hi = 1
    for (let it = 0; it < 52; it++) {
      const t = (lo + hi) / 2
      if (ok(line(a, b, t))) lo = t
      else hi = t
    }
    return line(a, b, lo)
  }
  let at = farthest(from, q)
  for (let i = 0; i < at.length; i++) at = farthest(at, Array.map(at, (x, j) => (j === i ? (q[i] ?? x) : x)))
  return at
}

/** The numbers that put the grabbed point under `p`: Gauss-Newton on the prediction, then the constraint. */
export const solve = (v: VaryMemory, p: Point): Params => {
  if (predict(v, v.params) === undefined) return v.params
  let q = [...v.params]
  for (let it = 0; it < 4; it++) {
    const dq = gaussNewton(v, q, p)
    q = Array.map(q, (x, i) => x + (dq[i] ?? 0))
    if (Math.hypot(...dq) < 1e-6) break
  }
  // A slope read off renders that saturate (a slice near the whole pie) can send a step past any number: kept.
  if (!Array.every(q, globalThis.Number.isFinite)) return v.params
  return within(v, v.params, q)
}

/**
 * A vary with no constraint of its own is kept to what the check accepts, as a discrete state is: a solve whose state
 * fails it (a slice's value below 0, its Schema's floor) keeps the numbers it had, so a drop is always one it accepts.
 */
export const kept = <M>(m: Memory<M>, v: VaryMemory, q: Params): Params =>
  q === v.params || v.node.constraint !== undefined || m.check(m.model, v.node.state(q).patch) !== undefined
    ? q
    : v.params
