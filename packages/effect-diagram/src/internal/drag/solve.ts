/**
 * A `vary`'s solve: where its grabbed point sits at some numbers, from its guess or from the slope read off landed
 * renders, and the numbers that put it under the pointer (Gauss-Newton, then the constraint, then the check). Plain.
 */
import type * as Scene from "../../Scene.ts"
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
export const solve = (v: VaryMemory, p: Point): Params => {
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
export const kept = <M>(m: Memory<M>, v: VaryMemory, q: Params): Params =>
  q === v.params || v.node.constraint !== undefined || m.check(m.model, v.node.state(q).patch) !== undefined
    ? q
    : v.params
