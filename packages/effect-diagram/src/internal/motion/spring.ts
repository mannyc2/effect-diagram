/**
 * Springs in closed form: a spring's state `dt` ms later is the same at any frame rate, so a dropped frame never
 * changes its path.
 */
import { nonNeg, springStep } from "./curve.ts"
import type * as Motion from "./motionTypes.ts"

/** Closed-form damped spring with non-finite/negative guards and cancellation-free overdamped roots. */
export const spring = (s: Motion.Spring, dt: number, rest = 0.01): Motion.Spring & { readonly settled: boolean } => {
  if (!Number.isFinite(s.value) || !Number.isFinite(s.velocity) || !Number.isFinite(s.target)) {
    const target = Number.isFinite(s.target) ? s.target : 0
    return { ...s, target, value: target, velocity: 0, settled: true }
  }
  const [t, w, z, eps] = [
    nonNeg(dt, 0) / 1000,
    2 * Math.PI * nonNeg(s.frequency, 0),
    nonNeg(s.damping, 0),
    nonNeg(rest, 0.01)
  ]
  const [x, v] = springStep(s.value - s.target, s.velocity, w, z, t)
  if (!Number.isFinite(x) || !Number.isFinite(v)) return { ...s, value: s.target, velocity: 0, settled: true }
  const settled = Math.abs(x) < eps && Math.abs(v) < eps
  return { ...s, value: settled ? s.target : s.target + x, velocity: settled ? 0 : v, settled }
}
