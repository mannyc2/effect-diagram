/**
 * How many modes a sample's density has (`./stats.ts` calls a sample bimodal by it): a Gaussian kernel density estimate
 * on a grid, its local maxima, and of those the ones that stand on their own.
 *
 * Every function here is pure and deterministic.
 */
import * as Array from "effect/Array"
import * as Number from "effect/Number"

/** The points of the grid a density is estimated on. */
const GRID = 512
/** The least share of a sample, and the fewest values, a mode's basin holds. */
const MODE_SHARE = 0.05
const MODE_VALUES = 3
/** How high the valley beside a mode may rise, as a share of its peak. */
const MODE_VALLEY = 0.75

/**
 * A sorted sample's density on an even grid over its range and three bandwidths either side: a Gaussian kernel's
 * estimate, the values binned linearly onto the grid first (Wand's binned estimator), the kernel cut at four
 * bandwidths.
 */
const densityOf = (sorted: ReadonlyArray<number>, bandwidth: number): Float64Array => {
  const lo = (sorted[0] ?? 0) - 3 * bandwidth
  const step = ((sorted[sorted.length - 1] ?? 0) + 3 * bandwidth - lo) / (GRID - 1)
  const binned = new Float64Array(GRID)
  for (const x of sorted) {
    const at = Math.min(GRID - 2, Math.floor((x - lo) / step))
    const part = (x - lo) / step - at
    binned[at] = (binned[at] ?? 0) + 1 - part
    binned[at + 1] = (binned[at + 1] ?? 0) + part
  }
  const reach = Math.ceil((4 * bandwidth) / step)
  const kernel = new Float64Array(reach + 1)
  for (let d = 0; d <= reach; d++) kernel[d] = Math.exp(-0.5 * ((d * step) / bandwidth) ** 2)
  const density = new Float64Array(GRID)
  for (let g = 0; g < GRID; g++) {
    let sum = 0
    const last = Math.min(GRID - 1, g + reach)
    for (let k = Math.max(0, g - reach); k <= last; k++) sum += (binned[k] ?? 0) * (kernel[Math.abs(g - k)] ?? 0)
    density[g] = sum
  }
  return density
}

/** A mode of a density: its peak, the share of the sample in its basin, and the valley to the next mode (0 for the last). */
interface Mode {
  readonly peak: number
  readonly share: number
  readonly valley: number
}

/** A density's modes, left to right: each local maximum, its basin running to the lowest point between it and the next. */
const modesOf = (density: Float64Array): ReadonlyArray<Mode> => {
  const total = Number.sumAll(density)
  const tops: Array<number> = []
  for (let g = 0; g < GRID; g++) {
    const f = density[g] ?? 0
    if (f > (density[g - 1] ?? 0) && f >= (density[g + 1] ?? 0)) tops.push(g)
  }
  let from = 0
  return Array.map(tops, (top, i): Mode => {
    const next = tops[i + 1]
    let cut = next === undefined ? GRID : top
    for (let g = top; next !== undefined && g < next; g++) if ((density[g] ?? 0) < (density[cut] ?? 0)) cut = g
    const share = Number.sumAll(density.subarray(from, cut)) / total
    from = cut
    return { peak: density[top] ?? 0, share, valley: next === undefined ? 0 : density[cut] ?? 0 }
  })
}

/**
 * How many modes of a sample of `n` stand: those whose basin holds 5% of the sample and three of its values, with the
 * valley on each side that has a neighbour no higher than three quarters of the peak. Of the modes that do not, the
 * one of the least share merges into its neighbour across the higher valley, until all that are left stand.
 */
const standing = (found: ReadonlyArray<Mode>, n: number): number => {
  let modes = found
  const stands = (m: Mode, i: number): boolean =>
    m.share >= MODE_SHARE && m.share * n >= MODE_VALUES &&
    Math.max(modes[i - 1]?.valley ?? 0, m.valley) <= MODE_VALLEY * m.peak
  for (;;) {
    const weak = Array.filter(Array.map(modes, (m, i) => ({ m, i })), ({ i, m }) => !stands(m, i))
    const weakest = Array.reduce(
      weak,
      weak[0],
      (least, w) => least === undefined || w.m.share < least.m.share ? w : least
    )
    if (weakest === undefined || modes.length < 2) return modes.length
    const left = modes[weakest.i - 1]?.valley ?? -1
    const right = weakest.i < modes.length - 1 ? weakest.m.valley : -1
    const at = left >= right ? weakest.i - 1 : weakest.i
    const a = modes[at]
    const b = modes[at + 1]
    if (a === undefined || b === undefined) return modes.length
    const merged: Mode = { peak: Math.max(a.peak, b.peak), share: a.share + b.share, valley: b.valley }
    modes = [...Array.take(modes, at), merged, ...Array.drop(modes, at + 2)]
  }
}

/**
 * How many modes a sample's density has: a Gaussian kernel density estimate (`densityOf`), its bandwidth Silverman's
 * rule of thumb from the standard deviation, 0.9·σ·n^(−1/5), whose modes count as `standing` counts them.
 */
export const modeCount = (sorted: ReadonlyArray<number>, sd: number): number => {
  const bandwidth = 0.9 * sd * sorted.length ** -0.2
  return bandwidth > 0 ? standing(modesOf(densityOf(sorted, bandwidth)), sorted.length) : 0
}
