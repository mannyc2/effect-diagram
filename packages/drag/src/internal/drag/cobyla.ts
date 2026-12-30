/**
 * Powell's COBYLA (Constrained Optimization BY Linear Approximations; Powell 1994, "A direct search optimization
 * method that models the objective and constraint functions by linear interpolation"), for a few variables. Derivative
 * free: a simplex of `n + 1` points is kept about the best one, the objective and every constraint are each read as
 * the linear function through their values there, and each round takes one of two steps:
 *
 * - a trust-region step (`trustStep.ts`): the linear objective made least within the linear constraints and `rho` of
 *   the best point, or, where they cannot all be met there, the largest excess made least. The point it reaches takes
 *   the place of a vertex where that betters the merit or the simplex's shape;
 * - a geometry step, where a vertex lies too far from the best point or too near the face opposite it for the linear
 *   functions to be read well: that vertex is moved square to the face.
 *
 * Points are weighed by the merit `f + mu · max(0, largest excess)`, `mu` raised where a step that meets the
 * constraints better would be weighed worse, and lowered with `rho`. Where a step no longer pays in a well shaped
 * simplex, `rho` is halved, from `rhoBeg` to `rhoEnd`; a budget of values bounds the whole. Constraints are met where
 * they are at most 0, as a `vary`'s are. Two changes from Powell's: a first vertex past a constraint is tried on the
 * other side of the start, where a value past a constraint may not mean anything; and it stops once a point within the
 * constraints is as good as `target`. Plain.
 */
import * as Array from "effect/Array"
import { dot, lengthOf, plus, trustStep, type Vector } from "./trustStep.ts"

/** What COBYLA makes least. */
export interface Program {
  readonly start: Vector
  /** The objective, then every constraint (met at most 0), at a point. */
  readonly valuesAt: (x: Vector) => Vector
  readonly rhoBeg: number
  readonly rhoEnd: number
  /** Good enough: a point within the constraints with an objective no more than this ends the search. */
  readonly target?: number | undefined
  /** The most points valued. */
  readonly budget: number
}

/** Where a search ended: the best point, and its values. */
export interface Answer {
  readonly x: Vector
  readonly values: Vector
}

/** A vertex's least distance from the face opposite it, of `rho` (Powell's alpha). */
const NEAREST = 0.25
/** A vertex's most distance from the best point, of `rho` (Powell's beta). */
const FARTHEST = 2.1
/** A geometry step's length, of `rho` (Powell's gamma). */
const GEOMETRY = 0.5
/** How far past the trust region a vertex counts as far, when a step takes one's place (Powell's delta). */
const FAR = 1.1

const scaled = (a: Vector, s: number): Vector => Array.map(a, (x) => x * s)

interface Search {
  readonly program: Program
  /** The best point, and its values. */
  base: Vector
  values: Vector
  /** Every other vertex from the best point, its values, and the inverse of them all (a row a vertex). */
  readonly edges: Array<Vector>
  readonly rows: Array<Vector>
  readonly inverse: Array<Vector>
  rho: number
  mu: number
  valued: number
}

/** The largest excess of some values' constraints: none below 0. */
const excessOf = (values: Vector): number => {
  let most = 0
  for (let k = 1; k < values.length; k++) most = Math.max(most, values[k] ?? 0)
  return most
}

const merit = (s: Search, values: Vector): number => (values[0] ?? 0) + s.mu * excessOf(values)

/**
 * A point's values, each a number: one whose values are not all numbers is worse than any met, so the search turns from
 * it, its constraints read as the best point's.
 */
const valuesAt = (s: Search, x: Vector): Vector => {
  s.valued++
  const values = s.program.valuesAt(x)
  let sound = true
  for (const v of values) sound &&= globalThis.Number.isFinite(v)
  if (sound) return values
  let worst = s.values[0] ?? 0
  for (const row of s.rows) worst = Math.max(worst, row[0] ?? 0)
  return [worst + Math.abs(worst) + s.rho, ...s.values.slice(1)]
}

/** The vertex a point takes the place of, and the inverse kept in step. */
const replace = (s: Search, j: number, edge: Vector, values: Vector): void => {
  const own = s.inverse[j] ?? []
  const pivot = scaled(own, 1 / dot(own, edge))
  for (let i = 0; i < s.edges.length; i++) {
    const row = s.inverse[i] ?? []
    s.inverse[i] = i === j ? pivot : plus(row, pivot, -dot(row, edge))
  }
  s.edges[j] = edge
  s.rows[j] = values
}

/** The start and a vertex `rho` along each variable: on, or back where on leaves the constraints and back does not. */
const simplexOf = (program: Program, values: Vector): Search => {
  const { rhoBeg: rho, start } = program
  const s: Search = { program, base: start, values, edges: [], rows: [], inverse: [], rho, mu: 0, valued: 1 }
  const met = excessOf(values) === 0
  for (let i = 0; i < start.length; i++) {
    const along = (by: number) => Array.map(start, (_, j) => (i === j ? by : 0))
    let sign = 1
    let row = valuesAt(s, plus(start, along(rho), 1))
    if (met && excessOf(row) > 0) {
      const back = valuesAt(s, plus(start, along(-rho), 1))
      if (excessOf(back) < excessOf(row)) {
        sign = -1
        row = back
      }
    }
    s.edges.push(along(sign * rho))
    s.rows.push(row)
    s.inverse.push(along(sign / rho))
  }
  return s
}

/** Makes the vertex of least merit the best point; of equals with no penalty, the one that meets the constraints best. */
const rebase = (s: Search): void => {
  let best = -1
  let values = s.values
  for (let j = 0; j < s.rows.length; j++) {
    const row = s.rows[j] ?? []
    const a = merit(s, row)
    const b = merit(s, values)
    if (a > b || (a === b && (s.mu !== 0 || excessOf(row) >= excessOf(values)))) continue
    best = j
    values = row
  }
  const to = s.edges[best]
  if (to === undefined) return
  const n = s.edges.length
  let turned: Vector = scaled(s.base, 0)
  for (let j = 0; j < n; j++) {
    turned = plus(turned, s.inverse[j] ?? [], -1)
    if (j !== best) s.edges[j] = plus(s.edges[j] ?? [], to, -1)
  }
  s.edges[best] = scaled(to, -1)
  s.inverse[best] = turned
  s.rows[best] = s.values
  s.base = plus(s.base, to, 1)
  s.values = values
}

/** The slope of value `k` (0 the objective) through its values at the vertices. */
const slopeOf = (s: Search, k: number): Vector => {
  let out: Vector = scaled(s.base, 0)
  for (let j = 0; j < s.edges.length; j++) {
    out = plus(out, s.inverse[j] ?? [], (s.rows[j]?.[k] ?? 0) - (s.values[k] ?? 0))
  }
  return out
}

/** How far vertex `j` is from the face opposite it. */
const heightOf = (s: Search, j: number): number => 1 / lengthOf(s.inverse[j] ?? [])

/** The vertex a geometry step moves: the farthest, where too far, else the flattest, where too flat; none in shape. */
const misshapen = (s: Search): number => {
  let far = -1
  let most = FARTHEST * s.rho
  let flat = -1
  let least = NEAREST * s.rho
  for (let j = 0; j < s.edges.length; j++) {
    const length = lengthOf(s.edges[j] ?? [])
    const height = heightOf(s, j)
    if (length > most) {
      far = j
      most = length
    }
    if (height < least) {
      flat = j
      least = height
    }
  }
  return far >= 0 ? far : flat
}

/** Moves vertex `j` square to the face opposite it, to the side the linear functions read better. */
const mend = (s: Search, j: number, slopes: ReadonlyArray<Vector>): void => {
  const edge = scaled(s.inverse[j] ?? [], GEOMETRY * s.rho * heightOf(s, j))
  const excess = (sign: number): number => {
    let most = 0
    for (let k = 1; k < slopes.length; k++) {
      most = Math.max(most, (s.values[k] ?? 0) + sign * dot(slopes[k] ?? [], edge))
    }
    return most
  }
  const on = dot(slopes[0] ?? [], edge) + s.mu * excess(1)
  const back = -dot(slopes[0] ?? [], edge) + s.mu * excess(-1)
  const to = back < on ? scaled(edge, -1) : edge
  replace(s, j, to, valuesAt(s, plus(s.base, to, 1)))
}

/**
 * The vertex a point `d` from the best takes the place of, if any (Powell's §3): one the point is as far from the face
 * opposite as keeps the simplex's shape, the farthest first; else, where the point is better, the one whose place
 * keeps the most volume.
 */
const dropped = (s: Search, d: Vector, better: boolean): number => {
  let out = -1
  let most = better ? 0 : 1
  let far = -1
  let farthest = FAR * s.rho
  for (let j = 0; j < s.edges.length; j++) {
    const volume = Math.abs(dot(s.inverse[j] ?? [], d))
    if (volume > most) {
      out = j
      most = volume
    }
    const height = heightOf(s, j)
    if (volume * height < NEAREST * s.rho && volume < 1) continue
    const length = lengthOf(better ? plus(s.edges[j] ?? [], d, -1) : s.edges[j] ?? [])
    if (length <= farthest) continue
    far = j
    farthest = length
  }
  return far >= 0 ? far : out
}

/**
 * The penalty raised, where the step's linear gain in the constraints, weighed by it, would not pay for what it costs
 * the objective: whether another vertex is now the best.
 */
const penalised = (s: Search, cost: number, gain: number): boolean => {
  const least = gain > 0 ? cost / gain : 0
  if (s.mu >= 1.5 * least) return false
  s.mu = 2 * least
  const best = merit(s, s.values)
  for (const row of s.rows) if (merit(s, row) < best) return true
  return false
}

/** `rho` halved, and the penalty lowered to what the values about the best point call for. */
const shrink = (s: Search): void => {
  const { rhoEnd } = s.program
  s.rho /= 2
  if (s.rho <= 1.5 * rhoEnd) s.rho = rhoEnd
  if (s.mu === 0) return
  let least = Infinity
  const span = (k: number): readonly [number, number] => {
    let lo = s.values[k] ?? 0
    let hi = lo
    for (const row of s.rows) {
      lo = Math.min(lo, row[k] ?? 0)
      hi = Math.max(hi, row[k] ?? 0)
    }
    return [lo, hi]
  }
  for (let k = 1; k < s.values.length; k++) {
    const [lo, hi] = span(k)
    if (hi > lo / 2) least = Math.min(least, Math.max(0, -lo) + hi)
  }
  const [lo, hi] = span(0)
  s.mu = least === Infinity ? 0 : Math.min(s.mu, (hi - lo) / least)
}

/**
 * A trust-region step, valued, and the vertex it takes the place of. Whether the round paid: the step bettered the
 * merit by a tenth of what the linear functions promised, or the penalty rose so that another vertex is now the best.
 */
const stepped = (s: Search, slopes: ReadonlyArray<Vector>): boolean => {
  const [objective = [], ...constraints] = slopes
  const bounds: Array<number> = []
  for (let k = 1; k < s.values.length; k++) bounds.push(-(s.values[k] ?? 0))
  const d = trustStep(objective, constraints, bounds, s.rho)
  if (!(lengthOf(d) >= s.rho / 2)) return false
  let left = 0
  for (let k = 0; k < constraints.length; k++) {
    left = Math.max(left, (s.values[k + 1] ?? 0) + dot(constraints[k] ?? [], d))
  }
  const cost = dot(objective, d)
  const gain = excessOf(s.values) - left
  if (penalised(s, cost, gain)) return true
  const values = valuesAt(s, plus(s.base, d, 1))
  const tied = s.mu === 0 && values[0] === s.values[0]
  const promised = tied ? gain : s.mu * gain - cost
  const gained = tied ? excessOf(s.values) - excessOf(values) : merit(s, s.values) - merit(s, values)
  const j = dropped(s, d, gained > 0)
  if (j < 0) return false
  replace(s, j, d, values)
  return gained > 0 && gained >= 0.1 * promised
}

const done = (s: Search): boolean =>
  s.valued >= s.program.budget ||
  ((s.values[0] ?? 0) <= (s.program.target ?? -Infinity) && excessOf(s.values) === 0)

/**
 * A point where the objective is least within the constraints, near the start. Total: a value that is no number is
 * turned from, and the point answered is one that was valued, the start itself where its own values are no numbers.
 */
export const minimize = (program: Program): Answer => {
  const first = program.valuesAt(program.start)
  if (program.start.length === 0 || !Array.every(first, globalThis.Number.isFinite)) {
    return { x: program.start, values: first }
  }
  const s = simplexOf(program, first)
  // A step that did not pay asks for the simplex's shape before `rho` is halved: the linear functions may be read badly.
  let mends = false
  // A round that only raises the penalty values no point, so rounds are bounded too.
  for (let round = 0; round < 4 * program.budget; round++) {
    // The best point first: it is the one that may be good enough.
    rebase(s)
    if (done(s)) break
    const slopes: Array<Vector> = []
    for (let k = 0; k < s.values.length; k++) slopes.push(slopeOf(s, k))
    const off = misshapen(s)
    if (mends && off >= 0) {
      mend(s, off, slopes)
      mends = false
      continue
    }
    if (stepped(s, slopes)) continue
    if (off >= 0) mends = true
    else if (s.rho <= program.rhoEnd) break
    else shrink(s)
  }
  rebase(s)
  return { x: s.base, values: s.values }
}
