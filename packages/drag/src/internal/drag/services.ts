/**
 * What a drag reads from its context: the feel, in screen px (`Feel`, a reference with Dragology's defaults), and how a
 * `vary` is solved (`VarySolver`, read optionally: Levenberg-Marquardt where no layer gives one, so `start` never asks
 * for it). Both solvers are plain: a solve runs inside the actor's kernel step, many residuals a move.
 */
import * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import { type FeelConfig, tolerance, type VaryProblem } from "./dragTypes.ts"

/**
 * The feel a drag reads: Dragology's defaults unless a layer says otherwise (`layerFeel`).
 *
 * @stability unstable
 */
export class Feel extends /*#__PURE__*/ Context.Reference<FeelConfig>("~effect-diagram/drag/Feel", {
  defaultValue: () => ({
    admitPx: Units.ScreenPx.set(64),
    stickinessPx: Units.ScreenPx.set(8),
    farPx: Units.ScreenPx.set(48),
    jitterPx: Units.ScreenPx.set(2),
    admitMs: Units.Ms.set(120)
  })
}) {}

/**
 * A feel of one's own, over the defaults.
 *
 * @stability unstable
 */
export const layerFeel = (override: Partial<FeelConfig>): Layer.Layer<never> =>
  Layer.succeed(Feel, Feel.of({ ...Feel.defaultValue(), ...override }))

/** How a `vary` is solved: the numbers that put the grabbed point under the pointer, within the constraints. */
export interface VarySolverShape {
  readonly solve: (problem: VaryProblem) => ReadonlyArray<number>
}

/** Whether every constraint holds at `q`, to the one tolerance. */
const feasible = (p: VaryProblem, q: ReadonlyArray<number>): boolean =>
  Array.every(p.constraints, (c) => Number.isLessThanOrEqualTo(c(q), tolerance))

/** `q` within the constraints: as far towards it from `from` as they allow, then along each number in turn. */
export const within = (
  p: VaryProblem,
  from: ReadonlyArray<number>,
  q: ReadonlyArray<number>
): ReadonlyArray<number> => {
  if (feasible(p, q)) return q
  const line = (a: ReadonlyArray<number>, b: ReadonlyArray<number>, t: number) =>
    Array.map(a, (x, i) => x + t * ((b[i] ?? x) - x))
  const farthest = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): ReadonlyArray<number> => {
    if (feasible(p, b)) return b
    let [lo, hi] = [0, 1]
    for (let it = 0; it < 52; it++) {
      const t = (lo + hi) / 2
      if (feasible(p, line(a, b, t))) lo = t
      else hi = t
    }
    return line(a, b, lo)
  }
  let at = farthest(from, q)
  for (let i = 0; i < at.length; i++) at = farthest(at, Array.map(at, (x, j) => (j === i ? (q[i] ?? x) : x)))
  return at
}

const norm2 = (r: readonly [number, number]): number => r[0] * r[0] + r[1] * r[1]

const finite = (q: ReadonlyArray<number>): boolean => Array.every(q, globalThis.Number.isFinite)

/** The residual's Jacobian at `q`, by forward differences sized by each number's scale: two rows, one per axis. */
const jacobian = (p: VaryProblem, q: ReadonlyArray<number>, r0: readonly [number, number]) =>
  Array.map(q, (x, i) => {
    const h = 1e-3 * Math.max(1, Math.abs(x), 1 / Math.max(1e-9, p.scale[i] ?? 1))
    const r1 = p.residual(Array.map(q, (y, j) => (j === i ? y + h : y)))
    // The residual is pointer less point: the point's slope is its negative.
    return [(r0[0] - r1[0]) / h, (r0[1] - r1[1]) / h] as const
  })

/**
 * One damped step in the dual form: `dq = D·J̃ᵀ(J̃J̃ᵀ + μI)⁻¹·r`, with `J̃ = J·D` and `D` each number's px per unit
 * inverted. The 2×2 system is always invertible (μ > 0), so a rank-deficient or diagonal constraint never freezes.
 */
const dampedStep = (
  p: VaryProblem,
  J: ReadonlyArray<readonly [number, number]>,
  r: readonly [number, number],
  mu: number
): ReadonlyArray<number> => {
  const D = Array.map(J, (_, i) => 1 / Math.max(1e-9, p.scale[i] ?? 1))
  const Js = Array.map(J, (c, i) => [c[0] * (D[i] ?? 1), c[1] * (D[i] ?? 1)] as const)
  let [a, b, d] = [mu, 0, mu]
  for (const c of Js) [a, b, d] = [a + c[0] * c[0], b + c[0] * c[1], d + c[1] * c[1]]
  const det = a * d - b * b
  if (!globalThis.Number.isFinite(det) || Math.abs(det) < 1e-300) return Array.map(J, () => 0)
  const y0 = (d * r[0] - b * r[1]) / det
  const y1 = (a * r[1] - b * r[0]) / det
  return Array.map(Js, (c, i) => (c[0] * y0 + c[1] * y1) * (D[i] ?? 1))
}

/**
 * The numbers a step pushes against a constraint they are at already: moved alone the least bit its way (a billionth of
 * the step), one fails. A solve holds them and steps the others as the problem without them asks (an active set), so a
 * pull past a constraint slides along it to the nearest point it reaches, rather than creeping there a step a solve.
 */
const heldBy = (p: VaryProblem, q: ReadonlyArray<number>, dq: ReadonlyArray<number>): ReadonlyArray<boolean> =>
  Array.map(q, (x, i) => {
    const d = dq[i] ?? 0
    return d !== 0 && !feasible(p, Array.map(q, (y, j) => (j === i ? x + 1e-9 * d : y)))
  })

/** A damped step (`dampedStep`) with the numbers it pushes against a constraint held where they are (`heldBy`). */
const heldStep = (
  p: VaryProblem,
  q: ReadonlyArray<number>,
  J: ReadonlyArray<readonly [number, number]>,
  r: readonly [number, number],
  mu: number
): ReadonlyArray<number> => {
  const dq = dampedStep(p, J, r, mu)
  const held = heldBy(p, q, dq)
  return Array.some(held, (h) => h) ? dampedStep(p, Array.map(J, (c, i) => (held[i] ? [0, 0] as const : c)), r, mu) : dq
}

/**
 * Levenberg-Marquardt in the dual 2×2 form, each step held within the constraints: the numbers it pushes against one
 * held (`heldStep`), then projected (`within`).
 */
export const levenbergMarquardt: VarySolverShape = {
  solve: (p) => {
    let q = p.params
    let r = p.residual(q)
    if (!finite(r)) return p.params
    let mu = 1e-3
    for (let it = 0; it < 12 && norm2(r) > 1e-12; it++) {
      const dq = heldStep(p, q, jacobian(p, q, r), r, mu)
      const next = within(p, q, Array.map(q, (x, i) => x + (dq[i] ?? 0)))
      const rn = p.residual(next)
      if (finite(next) && norm2(rn) < norm2(r)) {
        const moved = Math.hypot(...Array.map(next, (x, i) => (x - (q[i] ?? 0)) * (p.scale[i] ?? 1)))
        ;[q, r, mu] = [next, rn, Math.max(1e-9, mu / 3)]
        if (moved < 1e-6) break
      } else {
        mu *= 10
        if (mu > 1e12) break
      }
    }
    return q
  }
}

/**
 * Constrained optimisation by linear approximations, derivative-free: a linear model of the residual read off a
 * simplex of `n + 1` points, a step on it within a trust radius `ρ` (in px), and `ρ` halved where the step fails.
 * Constraints are held as the default solve holds them. Not Powell's COBYLA yet (M6): the constraints are
 * projected onto, not modelled.
 */
export const cobyla: VarySolverShape = {
  solve: (p) => {
    let q = p.params
    let r = p.residual(q)
    if (!finite(r)) return p.params
    let rho = Math.max(1, Math.sqrt(norm2(r)))
    for (let it = 0; it < 40 && rho > 1e-6 && norm2(r) > 1e-12; it++) {
      // The simplex: q and one vertex `rho` px along each number.
      const J = Array.map(q, (_, i) => {
        const h = rho / Math.max(1e-9, p.scale[i] ?? 1)
        const r1 = p.residual(Array.map(q, (y, j) => (j === i ? y + h : y)))
        return [(r[0] - r1[0]) / h, (r[1] - r1[1]) / h] as const
      })
      const dq = heldStep(p, q, J, r, 1e-12)
      const len = Math.hypot(...Array.map(dq, (x, i) => x * (p.scale[i] ?? 1)))
      const s = len > rho ? rho / len : 1
      const next = within(p, q, Array.map(q, (x, i) => x + (dq[i] ?? 0) * s))
      const rn = p.residual(next)
      if (finite(next) && norm2(rn) < norm2(r)) [q, r] = [next, rn]
      else rho /= 2
    }
    return q
  }
}

/**
 * How a `vary` is solved. Read optionally (`Effect.serviceOption`), once when a session starts: Levenberg-Marquardt
 * where no layer gives one, so `start` never asks for it (B4).
 */
export class VarySolver extends /*#__PURE__*/ Context.Service<VarySolver, VarySolverShape>()(
  "~effect-diagram/drag/VarySolver"
) {}

/** Damped least squares, the solve used where no layer gives one, said outright. */
export const layerLevenbergMarquardt: Layer.Layer<VarySolver> = /*#__PURE__*/ Layer.succeed(
  VarySolver,
  levenbergMarquardt
)

/** The derivative-free solve by linear approximations: p4's constrained solver, the real COBYLA being M6's. */
export const layerCobyla: Layer.Layer<VarySolver> = /*#__PURE__*/ Layer.succeed(VarySolver, cobyla)
