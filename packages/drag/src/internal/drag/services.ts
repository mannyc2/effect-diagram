/**
 * What a drag reads from its context: the feel's distances in screen px (`Feel`, a reference with Dragology's
 * defaults), and the solver a `vary` is solved by (`VarySolver`): a damped least-squares (Levenberg-Marquardt) solve
 * by default, or a derivative-free one by linear approximations (`layerCobyla`). Both are plain: a match runs in one
 * step.
 */
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"

/** The feel's distances, in screen px; the engine divides them by the camera's zoom (`StartOptions.zoom`). */
export interface FeelConfig {
  /** Travel that pays a landed render in: a state enters over this much of the pointer's displacement (64). */
  readonly admitPx: number
  /** How much nearer another state must be before the shown one gives way (8). */
  readonly stickinessPx: number
  /** How far from every state a generated drag's background takes over (48). */
  readonly farPx: number
  /** Moves under this are hand tremor: they change nothing (2). */
  readonly jitterPx: number
  /** The least time a landed render takes to enter, however fast the pointer flicks, in ms (120). */
  readonly admitMs: number
}

/** The feel a drag reads, in screen px: Dragology's defaults unless a layer says otherwise (`layerFeel`). */
export class Feel extends /*#__PURE__*/ Context.Reference<FeelConfig>("~effect-diagram/drag/Feel", {
  defaultValue: () => ({ admitPx: 64, stickinessPx: 8, farPx: 48, jitterPx: 2, admitMs: 120 })
}) {}

/** A feel of one's own, over the defaults. */
export const layerFeel = (feel: Partial<FeelConfig>): Layer.Layer<never> =>
  Layer.succeed(Feel, { ...Feel.defaultValue(), ...feel })

/** The shared tolerance a constraint is held to, by the solver and by what a spec reaches alike. */
export const tolerance = 1e-6

/**
 * A `vary`'s solve: numbers to move (`params`, with `scale` px per unit each, so a solve weighs them alike), the
 * grabbed point's miss at some numbers (`residual`, px: where the pointer is less where the point is), and
 * constraints, each met where it is at most `tolerance`.
 */
export interface VaryProblem {
  readonly params: ReadonlyArray<number>
  readonly scale: ReadonlyArray<number>
  readonly residual: (params: ReadonlyArray<number>) => readonly [number, number]
  readonly constraints: ReadonlyArray<(params: ReadonlyArray<number>) => number>
}

/** How a `vary` is solved: the numbers that put the grabbed point under the pointer, within the constraints. */
export interface VarySolverService {
  readonly solve: (problem: VaryProblem) => ReadonlyArray<number>
}

const feasible = (p: VaryProblem, q: ReadonlyArray<number>): boolean =>
  Array.every(p.constraints, (c) => c(q) <= tolerance)

/** `q` within the constraints: as far towards it from `from` as they allow, then along each number in turn. */
export const within = (p: VaryProblem, from: ReadonlyArray<number>, q: ReadonlyArray<number>): ReadonlyArray<number> => {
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

/** Levenberg-Marquardt in the dual 2×2 form, each step held within the constraints. */
export const levenbergMarquardt: VarySolverService = {
  solve: (p) => {
    let q = p.params
    let r = p.residual(q)
    if (!Array.every([r[0], r[1]], globalThis.Number.isFinite)) return p.params
    let mu = 1e-3
    for (let it = 0; it < 12 && norm2(r) > 1e-12; it++) {
      const J = jacobian(p, q, r)
      const dq = dampedStep(p, J, r, mu)
      const next = within(p, q, Array.map(q, (x, i) => x + (dq[i] ?? 0)))
      const rn = p.residual(next)
      if (Array.every(next, globalThis.Number.isFinite) && norm2(rn) < norm2(r)) {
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
 * Constraints are held by the same projection as the default solve.
 */
export const cobyla: VarySolverService = {
  solve: (p) => {
    let q = p.params
    let r = p.residual(q)
    if (!Array.every([r[0], r[1]], globalThis.Number.isFinite)) return p.params
    let rho = Math.max(1, Math.sqrt(norm2(r)))
    for (let it = 0; it < 40 && rho > 1e-6 && norm2(r) > 1e-12; it++) {
      // The simplex: q and one vertex `rho` px along each number.
      const J = Array.map(q, (_, i) => {
        const h = rho / Math.max(1e-9, p.scale[i] ?? 1)
        const r1 = p.residual(Array.map(q, (y, j) => (j === i ? y + h : y)))
        return [(r[0] - r1[0]) / h, (r[1] - r1[1]) / h] as const
      })
      const dq = dampedStep(p, J, r, 1e-12)
      const len = Math.hypot(...Array.map(dq, (x, i) => x * (p.scale[i] ?? 1)))
      const s = len > rho ? rho / len : 1
      const next = within(p, q, Array.map(q, (x, i) => x + (dq[i] ?? 0) * s))
      const rn = p.residual(next)
      if (Array.every(next, globalThis.Number.isFinite) && norm2(rn) < norm2(r)) [q, r] = [next, rn]
      else rho /= 2
    }
    return q
  }
}

/** The solver a `vary` is solved by: Levenberg-Marquardt unless a layer swaps it (`layerCobyla`). */
export class VarySolver extends /*#__PURE__*/ Context.Reference<VarySolverService>("~effect-diagram/drag/VarySolver", {
  defaultValue: () => levenbergMarquardt
}) {}

/** The default solve, damped least squares, said outright. */
export const layerLevenbergMarquardt: Layer.Layer<never> = /*#__PURE__*/ Layer.succeed(VarySolver, levenbergMarquardt)

/** The derivative-free solve by linear approximations. */
export const layerCobyla: Layer.Layer<never> = /*#__PURE__*/ Layer.succeed(VarySolver, cobyla)

/** Whether every constraint holds at `q`, to the shared tolerance. */
export const holds = (constraints: ReadonlyArray<number>): boolean =>
  Array.every(constraints, Number.isLessThanOrEqualTo(tolerance))
