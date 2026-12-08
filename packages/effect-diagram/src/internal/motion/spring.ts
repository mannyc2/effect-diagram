/**
 * Springs in closed form: a spring's state `dt` ms later is the same at any frame rate, so a dropped frame never
 * changes its path.
 */
import { nonNeg } from "./curve.ts"
import type * as Motion from "./motionTypes.ts"

/** The offset from the target and the velocity `t` s later, for natural frequency `w` (rad/s) and damping ratio `z`. */
const springStep = (x0: number, v0: number, w: number, z: number, t: number): readonly [number, number] => {
  if (w <= 0) return [x0 + v0 * t, v0]
  if (z < 1) {
    const [wd, e] = [w * Math.sqrt(1 - z * z), Math.exp(-z * w * t)]
    const [c, sn, b] = [Math.cos(wd * t), Math.sin(wd * t), (v0 + z * w * x0) / wd]
    return [e * (x0 * c + b * sn), e * ((b * wd - z * w * x0) * c - (x0 * wd + z * w * b) * sn)]
  }
  if (z === 1) {
    const [e, b] = [Math.exp(-w * t), v0 + w * x0]
    return [(x0 + b * t) * e, (v0 - w * b * t) * e]
  }
  const r2 = -w * (z + (z > 1e150 ? z : Math.sqrt(z * z - 1)))
  const finite = Number.isFinite(r2)
  const r1 = finite ? (w * w) / r2 : 0
  const c1 = !finite || r1 === r2 ? x0 : (v0 - r2 * x0) / (r1 - r2)
  const [e1, e2] = [Math.exp(r1 * t), finite ? Math.exp(r2 * t) : 0]
  return [c1 * e1 + (x0 - c1) * e2, r1 * c1 * e1 + (e2 === 0 ? 0 : r2 * (x0 - c1) * e2)]
}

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
