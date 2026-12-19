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
import * as Option from "effect/Option"
import { minimize } from "./cobyla.ts"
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
    let lo = 0
    let hi = 1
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

const dot = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): number =>
  Number.sumAll(Array.map(a, (x, i) => x * (b[i] ?? 0)))

/** A number's units per screen px of the grabbed point's move. */
const unitsPerPx = (p: VaryProblem, i: number): number => 1 / Math.max(1e-9, p.scale[i] ?? 1)

/** A number's step for a slope by differences: a thousandth of it, of a unit, or of a px's worth, whichever is most. */
const stepOf = (p: VaryProblem, x: number, i: number): number => 1e-3 * Math.max(1, Math.abs(x), unitsPerPx(p, i))

/**
 * A number's step `h` for a slope from `q`: on, or back where on leaves the constraints and back stays within them. At
 * their edge a guess may hold the numbers within them, drawing the part a step past it as at it: no slope there
 * (memory.ts `reading` reads a guess-less vary's slope so).
 */
const inward = (p: VaryProblem, q: ReadonlyArray<number>, i: number, h: number): number => {
  const by = (d: number) => Array.map(q, (y, j) => (j === i ? y + d : y))
  return feasible(p, by(h)) || !feasible(p, by(-h)) ? h : -h
}

/**
 * The residual's Jacobian at `q`, by differences sized by each number's scale, a step on or back (`inward`): two rows,
 * one per axis.
 */
const jacobian = (p: VaryProblem, q: ReadonlyArray<number>, r0: readonly [number, number]) =>
  Array.map(q, (x, i) => {
    const h = inward(p, q, i, stepOf(p, x, i))
    const r1 = p.residual(Array.map(q, (y, j) => (j === i ? y + h : y)))
    // The residual is pointer less point: the point's slope is its negative.
    return [(r0[0] - r1[0]) / h, (r0[1] - r1[1]) / h] as const
  })

/** How near a constraint, in screen px, a solve's numbers count as at it: a step pushing on past it slides along it. */
const AT_PX = 1e-3

/** A constraint a solve's numbers are at, and its slope per screen px each number moves the grabbed point. */
interface Bound {
  readonly c: (q: ReadonlyArray<number>) => number
  readonly slope: ReadonlyArray<number>
}

/** A constraint's slope at `q`, per screen px each number moves the grabbed point, by central differences. */
const slopeOf = (p: VaryProblem, c: Bound["c"], q: ReadonlyArray<number>): ReadonlyArray<number> =>
  Array.map(q, (x, i) => {
    const h = stepOf(p, x, i)
    const at = (d: number) => c(Array.map(q, (y, j) => (j === i ? y + d : y)))
    return ((at(h) - at(-h)) / (2 * h)) * unitsPerPx(p, i)
  })

/** The constraints the numbers are at: each met within `AT_PX` of where it stops them, by its slope. */
const boundsAt = (p: VaryProblem, q: ReadonlyArray<number>): ReadonlyArray<Bound> =>
  Array.flatMap(p.constraints, (c) => {
    const slope = slopeOf(p, c, q)
    const n = Math.hypot(...slope)
    return finite(slope) && n > 0 && c(q) >= -AT_PX * n ? [{ c, slope }] : []
  })

/** `v` with its part along each of `basis` (orthonormal) taken out: what of a move goes along every constraint held. */
const along = (v: ReadonlyArray<number>, basis: ReadonlyArray<ReadonlyArray<number>>): ReadonlyArray<number> =>
  Array.reduce(basis, v, (w, u) => {
    const d = dot(w, u)
    return Array.map(w, (x, i) => x - d * (u[i] ?? 0))
  })

const NO_BASIS: ReadonlyArray<ReadonlyArray<number>> = []

/** An orthonormal basis of the slopes of the constraints held, by Gram-Schmidt: one that adds nothing is left out. */
const basisOf = (held: ReadonlyArray<Bound>): ReadonlyArray<ReadonlyArray<number>> =>
  Array.reduce(held, NO_BASIS, (basis, b) => {
    const w = along(b.slope, basis)
    const n = Math.hypot(...w)
    return n > 1e-9 * Math.hypot(...b.slope) ? [...basis, Array.map(w, (x) => x / n)] : basis
  })

/**
 * One damped step in the dual form, in screen px each number moves the grabbed point: `x = J̃ᵀ(J̃J̃ᵀ + μI)⁻¹·r`, with
 * `J̃` the Jacobian per px each number moves it, its rows taken along the constraints held. The 2×2 system is always
 * invertible (μ > 0), so a rank-deficient or diagonal constraint never freezes.
 */
const dual = (
  rows: readonly [ReadonlyArray<number>, ReadonlyArray<number>],
  held: ReadonlyArray<Bound>,
  r: readonly [number, number],
  mu: number
): ReadonlyArray<number> => {
  const basis = basisOf(held)
  const u = along(rows[0], basis)
  const v = along(rows[1], basis)
  // Held constraints can leave the two rows alike: damped by less than a billionth of their size, the step would be
  // rounding, the residual's part off the constraints magnified into it.
  const m = Math.max(mu, 1e-9 * (dot(u, u) + dot(v, v)))
  const a = m + dot(u, u)
  const b = dot(u, v)
  const d = m + dot(v, v)
  const det = a * d - b * b
  if (!globalThis.Number.isFinite(det) || Math.abs(det) < 1e-300) return Array.map(u, () => 0)
  const y0 = (d * r[0] - b * r[1]) / det
  const y1 = (a * r[1] - b * r[0]) / det
  return Array.map(u, (x, i) => x * y0 + (v[i] ?? 0) * y1)
}

/** How hard a step pushes on past a constraint the numbers are at: its px along the constraint's slope. */
const pushOf = (b: Bound, x: ReadonlyArray<number>): number => dot(b.slope, x) / Math.hypot(...b.slope)

/** Whether a step pushes on past a constraint the numbers are at. */
const pushes = (b: Bound, x: ReadonlyArray<number>): boolean => pushOf(b, x) > 0

/**
 * A damped step (`dual`) that slides along the constraints the numbers are at and it would push past: held one at a
 * time, the one pushed hardest first, and let go where the step without it draws away from it (an active set), so a
 * pull past a constraint slides along it to the nearest point it reaches, rather than creeping there a step a solve.
 * Each number's change, and the constraints it slides along.
 */
const heldStep = (
  p: VaryProblem,
  q: ReadonlyArray<number>,
  J: ReadonlyArray<readonly [number, number]>,
  r: readonly [number, number],
  mu: number
): { readonly dq: ReadonlyArray<number>; readonly held: ReadonlyArray<Bound> } => {
  const rows = [
    Array.map(J, (c, i) => c[0] * unitsPerPx(p, i)),
    Array.map(J, (c, i) => c[1] * unitsPerPx(p, i))
  ] as const
  const bounds = boundsAt(p, q)
  let held: ReadonlyArray<Bound> = []
  let x = dual(rows, held, r, mu)
  for (let k = 0; k < 2 * bounds.length; k++) {
    let hardest: Bound | undefined
    for (const b of bounds) {
      if (!held.includes(b) && pushes(b, x) && (hardest === undefined || pushOf(b, x) > pushOf(hardest, x))) hardest = b
    }
    if (hardest !== undefined) {
      held = [...held, hardest]
      x = dual(rows, held, r, mu)
      continue
    }
    const freed = Array.findFirst(held, (b) => !pushes(b, dual(rows, Array.filter(held, (h) => h !== b), r, mu)))
    if (Option.isNone(freed)) break
    held = Array.filter(held, (h) => h !== freed.value)
    x = dual(rows, held, r, mu)
  }
  return { dq: Array.map(x, (xi, i) => xi * unitsPerPx(p, i)), held }
}

/**
 * The numbers a step slid along constraints, back on any it went past (a slide along a curved one leaves it): a few
 * rounds of a Newton step along each one's slope. `within` keeps what is left over within them.
 */
const restore = (p: VaryProblem, q: ReadonlyArray<number>, held: ReadonlyArray<Bound>): ReadonlyArray<number> => {
  let at = q
  for (let round = 0; round < 4; round++) {
    const past = Array.filter(held, (b) => b.c(at) > tolerance)
    if (past.length === 0) break
    for (const b of past) {
      const v = b.c(at)
      const g = slopeOf(p, b.c, at)
      const n2 = dot(g, g)
      if (finite(g) && n2 > 0) at = Array.map(at, (y, i) => y - ((g[i] ?? 0) * v * unitsPerPx(p, i)) / n2)
    }
  }
  return at
}

/** A step's landing: the numbers it reaches, and the residual there (the pointer less the grabbed point). */
type Landing = readonly [ReadonlyArray<number>, readonly [number, number]]

/** How far a landing leaves the grabbed point from the pointer, squared: endless where it is not a number. */
const missOf = ([q, r]: Landing): number => (finite(q) && finite(r) ? norm2(r) : Infinity)

/**
 * Where a step lands: `q` moved by `dq`, back on the constraints it slid along (`restore`) and within them all
 * (`within`). A slide reads a curved constraint as straight, so where the pointer is far past it the slide overshoots
 * the nearest point: a step that slid tries its halves too, keeping each that comes nearer the pointer.
 */
const landing = (
  p: VaryProblem,
  q: ReadonlyArray<number>,
  dq: ReadonlyArray<number>,
  held: ReadonlyArray<Bound>
): Landing => {
  const at = (s: number): Landing => {
    const next = within(p, q, restore(p, Array.map(q, (x, i) => x + (dq[i] ?? 0) * s), held))
    return [next, p.residual(next)]
  }
  let best = at(1)
  for (let s = 0.5; held.length > 0 && s > 1e-3; s /= 2) {
    const half = at(s)
    if (missOf(half) >= missOf(best)) break
    best = half
  }
  return best
}

/**
 * Levenberg-Marquardt in the dual 2×2 form, each step held within the constraints: the numbers it pushes against one
 * held (`heldStep`), then landed within them (`landing`).
 */
export const levenbergMarquardt: VarySolverShape = {
  solve: (p) => {
    let q = p.params
    let r = p.residual(q)
    if (!finite(r)) return p.params
    let mu = 1e-3
    for (let it = 0; it < 12 && norm2(r) > 1e-12; it++) {
      const { dq, held } = heldStep(p, q, jacobian(p, q, r), r, mu)
      const [next, rn] = landing(p, q, dq, held)
      if (finite(next) && norm2(rn) < norm2(r)) {
        const moved = Math.hypot(...Array.map(next, (x, i) => (x - (q[i] ?? 0)) * (p.scale[i] ?? 1)))
        q = next
        r = rn
        mu = Math.max(1e-9, mu / 3)
        if (moved < 1e-6) break
      } else {
        mu *= 10
        if (mu > 1e12) break
      }
    }
    return q
  }
}

/** Where COBYLA's trust radius ends, in screen px, and the most points it values a number: the finish goes on from there. */
const RHO_END = 5e-2
const BUDGET = 60

/** How far, in screen px, a solve short of the pointer must move the grabbed point to change the numbers. */
const REST_PX = 1e-2

/** The largest excess of the constraints at `q`: none below 0. */
const excessAt = (p: VaryProblem, q: ReadonlyArray<number>): number =>
  Array.reduce(p.constraints, 0, (most, c) => Math.max(most, c(q)))

/**
 * The end of a COBYLA solve, from the point its linear functions put least: the residual's two axes read as linear
 * across a simplex a thousandth as wide, and the least of them taken along the constraints met there (`heldStep`,
 * `landing`), a few times over. The length of a miss is too blunt a number to compare points by past the constraints:
 * 100 px past a track, 1e-6 px along it changes the length by less than a double holds.
 */
const finish = (p: VaryProblem, from: ReadonlyArray<number>): ReadonlyArray<number> => {
  let q = from
  let r = p.residual(q)
  for (let it = 0; it < 4 && finite(r) && norm2(r) > 1e-14; it++) {
    const { dq, held } = heldStep(p, q, jacobian(p, q, r), r, 1e-12)
    // Square to the constraints held once more: where they leave the two axes alike, the step's rounding is off them.
    const x = along(Array.map(dq, (d, i) => d / unitsPerPx(p, i)), basisOf(held))
    const [next, rn] = landing(p, q, Array.map(x, (xi, i) => xi * unitsPerPx(p, i)), held)
    if (!(missOf([next, rn]) < norm2(r))) break
    q = next
    r = rn
  }
  return q
}

/**
 * Powell's COBYLA (`cobyla.ts`) on the length of the grabbed point's miss, each number in screen px of the point's
 * move, every constraint modelled as the miss is: from a trust radius of half the miss down to `RHO_END`, then
 * `finish`. From numbers past a constraint it goes back within them first. It answers the numbers it was given where
 * it finds none nearer, and, held off the pointer by the constraints, where it moves the point less than `REST_PX`: a
 * pointer at rest asks nothing new, though more numbers than axes may put the point where it is many ways.
 */
export const cobyla: VarySolverShape = {
  solve: (p) => {
    const r0 = p.residual(p.params)
    const miss = Math.sqrt(norm2(r0))
    const met = feasible(p, p.params)
    if (!globalThis.Number.isFinite(miss) || (met && miss < 1e-6)) return p.params
    const units = Array.map(p.params, (_, i) => unitsPerPx(p, i))
    const numbers = (x: ReadonlyArray<number>) => Array.map(x, (xi, i) => xi * (units[i] ?? 1))
    const { x } = minimize({
      start: Array.map(p.params, (q, i) => q / (units[i] ?? 1)),
      valuesAt: (at) => {
        const q = numbers(at)
        return [Math.sqrt(norm2(p.residual(q))), ...Array.map(p.constraints, (c) => c(q))]
      },
      // A start past its constraints is as far from them as its miss says nothing of.
      rhoBeg: Math.max(miss / 2, met ? 2 * RHO_END : 8),
      rhoEnd: RHO_END,
      target: RHO_END,
      budget: BUDGET * (p.params.length + 1)
    })
    const q = numbers(x)
    const on = restore(p, q, boundsAt(p, q))
    if (!met && !feasible(p, on)) return excessAt(p, on) < excessAt(p, p.params) ? on : p.params
    const end = finish(p, within(p, met ? p.params : on, on))
    const r = p.residual(end)
    const moved = Math.hypot(r[0] - r0[0], r[1] - r0[1])
    return met && (!(norm2(r) < norm2(r0)) || (moved < REST_PX && norm2(r) > 1e-8)) ? p.params : end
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

/** Powell's COBYLA: derivative free, the miss and every constraint modelled as linear within a trust radius. */
export const layerCobyla: Layer.Layer<VarySolver> = /*#__PURE__*/ Layer.succeed(VarySolver, cobyla)
