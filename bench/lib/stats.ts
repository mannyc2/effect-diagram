/**
 * Summary statistics shared by the yardstick, the runner and the drag scripts. Plain: the runner computes them between
 * its measurements, in the process it times.
 */
// pattern-exception: PAT-04 — medians and spreads, computed inside the runner's and press.ts's measured processes too (bench: measure.ts layout, drag, typeDraw, hot, motion, firstDraw and firstBoard, and press.ts; no harness code inside a measurement)
/* oxlint-disable effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-number */
const sortedCopy = (values: ReadonlyArray<number>): Array<number> => [...values].sort((a, b) => a - b)

/** Nearest-rank quantile over an already-sorted ascending array. */
export const quantileSorted = (sorted: ReadonlyArray<number>, q: number): number =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))] ?? NaN

/** Median: middle element, or mean of the two middles (`NaN` when empty). */
export const median = (values: ReadonlyArray<number>): number => {
  const s = sortedCopy(values)
  const m = Math.floor(s.length / 2)
  return s.length === 0 ? NaN : s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/** Upper median: `sorted[Math.floor(len / 2)]` (`NaN` when empty). */
export const upperMedian = (values: ReadonlyArray<number>): number => {
  const s = sortedCopy(values)
  return s[Math.floor(s.length / 2)] ?? NaN
}

/** Quartile spread by nearest rank, with `n`, `min` and `max`. */
export const spread = (values: ReadonlyArray<number>) => {
  const s = sortedCopy(values)
  return {
    n: s.length,
    min: s[0] ?? NaN,
    p25: quantileSorted(s, 0.25),
    p75: quantileSorted(s, 0.75),
    max: s.at(-1) ?? NaN
  }
}

/** Nearest-rank percentiles (`p50`, `p95`, `p99`, `max`). */
export const percentiles = (values: ReadonlyArray<number>) => {
  const s = sortedCopy(values)
  return {
    n: s.length,
    p50: quantileSorted(s, 0.5),
    p95: quantileSorted(s, 0.95),
    p99: quantileSorted(s, 0.99),
    max: s.at(-1) ?? NaN
  }
}
