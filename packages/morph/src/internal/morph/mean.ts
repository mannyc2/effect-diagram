/**
 * What every number of a blend is: lists of numbers read once, averaged by weight. A box, a contour's points, a pose,
 * where it turns and a transform's parts are each read into a list, and drawn from their mean. Plain.
 */
import * as Array from "effect/Array"

export type Numbers = ReadonlyArray<number>

/** Where the most of some weights is: the earlier of two alike. */
export const mostOf = (weights: Numbers): number =>
  Array.reduce(weights, 0, (most, w, k) => (w > (weights[most] ?? 0) ? k : most))

/** Lists of as many values alike, or both none. */
export const sameList = <A>(a: ReadonlyArray<A> | undefined, b: ReadonlyArray<A> | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && Array.every(a, (v, i) => v === b[i]))

/** Lists of as many numbers read to be averaged at any weights. */
export interface Means {
  readonly rows: ReadonlyArray<Numbers>
  /** Where among the weights each list's is; none where each is at its own place. */
  readonly places: Numbers | undefined
  /** The list that stands where the weights sum to nothing, or where every list is it (`still`). */
  readonly own: Numbers
  readonly still: boolean
}

/** Lists read for `meanAt`: `own`, the base's, is the first unless given. */
export const meansOf = (rows: ReadonlyArray<Numbers>, own: Numbers = rows[0] ?? [], places?: Numbers): Means => ({
  rows,
  places: places !== undefined && Array.every(places, (at, k) => at === k) ? undefined : places,
  own,
  still: Array.every(rows, (r) => sameList(r, own))
})

/** The lists averaged by weight, number by number. */
export const meanAt = ({ own, places, rows, still }: Means, weights: Numbers): Numbers => {
  if (still) return own
  // Plain loops: per number of every mark of every frame (bench/measure.ts, `motion`).
  const ws = places === undefined ? weights : Array.map(places, (j) => weights[j] ?? 0)
  let total = 0
  for (let k = 0; k < rows.length; k++) total += ws[k] ?? 0
  if (total === 0) return own
  const out: Array<number> = []
  for (let i = 0; i < own.length; i++) {
    let sum = 0
    for (let k = 0; k < rows.length; k++) sum += (rows[k]?.[i] ?? 0) * (ws[k] ?? 0)
    // Weights that sum to one divide by nothing, so either end lands on its own numbers exactly.
    out.push(total === 1 ? sum : sum / total)
  }
  return out
}
