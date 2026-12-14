/**
 * The pointer's velocity, in screen px per ms: a least-squares fit of degree 2 over its last 20 samples within 100 ms,
 * its slope at the newest; a line through two; zero after a 40 ms rest. A move's coalesced points (the samples a host
 * merged into it) feed it before the move's own point, so a 60 Hz pointer with its coalesced 120 Hz points moves as a
 * 120 Hz one does. Plain: the ring is the actor's.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"

type Point = Scene.Point

/** A point the pointer passed, in screen px, at `t` ms. */
export interface Sample {
  readonly at: Point
  readonly t: number
}

/** The samples a fit reads at most, how far back it reads, and the rest after which the pointer is still. */
const MOST = 20
const WINDOW_MS = 100
const REST_MS = 40

const ZERO: Point = { x: 0, y: 0 }

/** Adds a sample to the ring, newest last, and lets go of those the fit no longer reads. */
export const track = (ring: Array<Sample>, s: Sample): void => {
  if (!globalThis.Number.isFinite(s.t) || !globalThis.Number.isFinite(s.at.x) || !globalThis.Number.isFinite(s.at.y)) {
    return
  }
  const last = ring[ring.length - 1]
  // A sample from before the newest (out of order) is not one the pointer passed after it.
  if (last !== undefined && s.t < last.t) return
  ring.push(s)
  while (ring.length > MOST || s.t - (ring[0]?.t ?? s.t) > WINDOW_MS) ring.shift()
}

/** The least-squares line's slope through the samples, per ms. */
const line = (ring: ReadonlyArray<Sample>): Point => {
  const n = ring.length
  const [mt, mx, my] = Array.reduce(ring, [0, 0, 0], ([t, x, y], s) => [t + s.t / n, x + s.at.x / n, y + s.at.y / n])
  const [tt, tx, ty] = Array.reduce(ring, [0, 0, 0], ([a, b, c], s) => {
    const dt = s.t - mt
    return [a + dt * dt, b + dt * (s.at.x - mx), c + dt * (s.at.y - my)]
  })
  return tt <= 0 ? ZERO : { x: tx / tt, y: ty / tt }
}

/** The determinant of a 3×3 matrix by rows. */
const det3 = (m: ReadonlyArray<ReadonlyArray<number>>): number => {
  const [[a = 0, b = 0, c = 0] = [], [d = 0, e = 0, f = 0] = [], [g = 0, h = 0, i = 0] = []] = m
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
}

/**
 * The degree-2 fit's slope at the newest sample, per ms, by Cramer's rule on the normal equations, time measured back
 * from the newest in units of the window (so the sums stay near 1). Undefined where the times cannot fix a parabola.
 */
const parabola = (ring: ReadonlyArray<Sample>, last: Sample): Point | undefined => {
  const taus = Array.map(ring, (s) => (s.t - last.t) / WINDOW_MS)
  const S = Array.makeBy(5, (k) => Array.reduce(taus, 0, (sum, tau) => sum + tau ** k))
  const [s0, s1 = 0, s2 = 0, s3 = 0, s4 = 0] = S
  const normal = [[s0, s1, s2], [s1, s2, s3], [s2, s3, s4]]
  const d = det3(normal)
  if (!(Math.abs(d) > 1e-12)) return undefined
  const slope = (pick: (s: Sample) => number): number => {
    const r = Array.makeBy(3, (k) => Array.reduce(ring, 0, (sum, s, j) => sum + (taus[j] ?? 0) ** k * pick(s)))
    // The middle unknown (the slope): its column replaced by the right-hand side.
    return det3([[s0, r[0] ?? 0, s2], [s1, r[1] ?? 0, s3], [s2, r[2] ?? 0, s4]]) / d / WINDOW_MS
  }
  return { x: slope((s) => s.at.x), y: slope((s) => s.at.y) }
}

/** The pointer's velocity now, screen px per ms. */
export const velocityOf = (ring: ReadonlyArray<Sample>): Point => {
  const last = ring[ring.length - 1]
  const before = ring[ring.length - 2]
  if (last === undefined || before === undefined || last.t - before.t > REST_MS) return ZERO
  if (ring.length === 2) return line(ring)
  return parabola(ring, last) ?? line(ring)
}
