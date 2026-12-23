/**
 * The statistics the dev tools judge runs with. A sample's `summary`. Whether two samples differ, and by how much:
 * `mannWhitney`, `cliffsDelta` and `bootstrapDiff`, which `compare` puts together and `compareBundles` runs span name by
 * span name. The shape of one sample: `bimodality` and `changePoints`. And a bundle's triage list: `anomalies`.
 *
 * Every function here is pure and deterministic. The bootstrap draws from a seeded generator (xoshiro128**), so a
 * report comes out the same each time it is made.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Fibers from "./fibers.ts"
import * as Modes from "./modes.ts"
import * as Resample from "./resample.ts"

// ── Summaries ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A sample's size, mean, median, 90th and 99th percentiles, least and greatest values, and median absolute deviation. */
export interface Summary {
  readonly n: number
  readonly mean: number
  readonly median: number
  readonly p90: number
  readonly p99: number
  readonly min: number
  readonly max: number
  readonly mad: number
}

const isFinite = (x: number): boolean => globalThis.Number.isFinite(x)

/** A sample's values that are numbers proper: NaN and ±Infinity have no place in an order or a mean, and are left out. */
const finite = (xs: ReadonlyArray<number>): ReadonlyArray<number> =>
  Array.every(xs, isFinite) ? xs : Array.filter(xs, isFinite)

const ascending = (xs: ReadonlyArray<number>): ReadonlyArray<number> => Array.sort(xs, Order.Number)

/**
 * The `q` quantile of sorted values, interpolated linearly between order statistics (Hyndman and Fan's type 7). At an
 * order statistic, or between equal ones, it is that value itself, so an infinite one never turns into NaN (0·∞).
 */
const quantileOf = (sorted: ReadonlyArray<number>, q: number): number => {
  if (sorted.length === 0) return 0
  const h = (sorted.length - 1) * q
  const below = Math.floor(h)
  const lo = sorted[below] ?? 0
  const hi = sorted[Math.min(below + 1, sorted.length - 1)] ?? lo
  return lo === hi || h === below ? lo : lo + (h - below) * (hi - lo)
}

const meanOf = (xs: ReadonlyArray<number>): number =>
  Option.getOrElse(Number.divide(Number.sumAll(xs), xs.length), () => 0)

const medianOf = (xs: ReadonlyArray<number>): number => quantileOf(ascending(xs), 0.5)

/** The median of the absolute deviations from the median, unscaled. */
const madOf = (xs: ReadonlyArray<number>, median: number): number =>
  medianOf(Array.map(xs, (x) => Math.abs(x - median)))

/**
 * A sample's summary. The percentiles interpolate between order statistics, as R's and NumPy's do by default. The MAD
 * is the median absolute deviation from the median, unscaled; multiply it by 1.4826 to estimate a normal sample's
 * standard deviation. Values that are not finite are left out. An empty sample summarises to zeros, its `n` 0.
 */
export const summary = (xs: ReadonlyArray<number>): Summary => {
  const sorted = ascending(finite(xs))
  const n = sorted.length
  if (n === 0) return { n: 0, mean: 0, median: 0, p90: 0, p99: 0, min: 0, max: 0, mad: 0 }
  const median = quantileOf(sorted, 0.5)
  return {
    n,
    mean: meanOf(sorted),
    median,
    p90: quantileOf(sorted, 0.9),
    p99: quantileOf(sorted, 0.99),
    min: sorted[0] ?? 0,
    max: sorted[n - 1] ?? 0,
    mad: madOf(sorted, median)
  }
}

// ── Mann-Whitney U ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The Mann-Whitney U test of two samples. `u` is the first sample's statistic, the pairs `(a, b)` with `a > b` plus
 * half of the tied pairs. `z` is its standard score under the null hypothesis, tie-corrected and continuity-corrected:
 * positive when the first sample's values tend to be the greater. `p` is two-sided.
 */
export interface MannWhitney {
  readonly u: number
  readonly z: number
  readonly p: number
}

/** Below this many values in each sample, with no ties, the p value is exact (as R's `wilcox.test` has it). */
const EXACT_BELOW = 50

/** The first sample's rank sum in the two samples pooled (tied values take their mean rank), and the ties' Σ(t³ − t). */
const rankSum = (a: ReadonlyArray<number>, b: ReadonlyArray<number>) => {
  const pooled = Array.sort(
    [...Array.map(a, (v) => ({ v, first: true })), ...Array.map(b, (v) => ({ v, first: false }))],
    Order.mapInput(Order.Number, (x: { readonly v: number }) => x.v)
  )
  let sum = 0
  let ties = 0
  for (let i = 0; i < pooled.length;) {
    let j = i
    while (j + 1 < pooled.length && pooled[j + 1]?.v === pooled[i]?.v) j++
    const t = j - i + 1
    const rank = (i + j) / 2 + 1
    for (let k = i; k <= j; k++) if (pooled[k]?.first === true) sum += rank
    ties += t * t * t - t
    i = j + 1
  }
  return { sum, ties }
}

/**
 * P(U ≤ k) under the null hypothesis for samples of `m` and `n` distinct values: U's exact distribution, from the
 * recurrence p(i, j; u) = i/(i+j)·p(i−1, j; u−j) + j/(i+j)·p(i, j−1; u) (the greatest value pooled is the first
 * sample's with probability i/(i+j), and then it exceeds all `j` of the second's), kept to u ≤ k. It keeps two rows of
 * the recurrence, for `i − 1` and `i`, each the `n + 1` distributions of `j` side by side.
 */
const exactCdf = (m: number, n: number, k: number): number => {
  const width = k + 1
  let previous = new Float64Array((n + 1) * width)
  let row = new Float64Array((n + 1) * width)
  for (let j = 0; j <= n; j++) previous[j * width] = 1
  row[0] = 1
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const at = j * width
      const left = at - width
      for (let u = 0; u <= k; u++) {
        const up = u >= j ? i * (previous[at + u - j] ?? 0) : 0
        row[at + u] = (j * (row[left + u] ?? 0) + up) / (i + j)
      }
    }
    const done = row
    row = previous
    previous = done
  }
  return Number.sumAll(previous.subarray(n * width, (n + 1) * width))
}

/**
 * The complementary error function, by Numerical Recipes' Chebyshev fit (`erfcc`): a relative error below 1.2e-7
 * everywhere, so a p value keeps six significant figures however small it is.
 */
const erfc = (x: number): number => {
  const z = Math.abs(x)
  const t = 1 / (1 + 0.5 * z)
  const poly = -1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 +
                    t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))
  const r = t * Math.exp(-z * z + poly)
  return x >= 0 ? r : 2 - r
}

/** The standard normal distribution's cumulative probability. */
const normalCdf = (z: number): number => 0.5 * erfc(-z / Math.SQRT2)

/**
 * The two-sided Mann-Whitney U test (Wilcoxon rank-sum) of `a` against `b`. The p value is exact when neither sample
 * has 50 values or more and no value is tied. Otherwise it comes from the normal approximation, with the tie
 * correction to U's variance and a continuity correction of one half. Values that are not finite are left out. Two
 * samples with no values, or with every value tied, give `z` 0 and `p` 1.
 */
export const mannWhitney = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): MannWhitney => {
  const xs = finite(a)
  const ys = finite(b)
  const n1 = xs.length
  const n2 = ys.length
  if (n1 === 0 || n2 === 0) return { u: 0, z: 0, p: 1 }
  const ranked = rankSum(xs, ys)
  const u = ranked.sum - (n1 * (n1 + 1)) / 2
  const n = n1 + n2
  const sigma = Math.sqrt(((n1 * n2) / 12) * (n + 1 - ranked.ties / (n * (n - 1))))
  const d = u - (n1 * n2) / 2
  const z = sigma > 0 ? (Math.sign(d) * Math.max(0, Math.abs(d) - 0.5)) / sigma : 0
  if (ranked.ties === 0 && n1 < EXACT_BELOW && n2 < EXACT_BELOW) {
    return { u, z, p: Math.min(1, 2 * exactCdf(n1, n2, Math.min(u, n1 * n2 - u))) }
  }
  return { u, z, p: sigma > 0 ? Math.min(1, 2 * normalCdf(-Math.abs(z))) : 1 }
}

// ── Cliff's delta ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Cliff's delta, P(a > b) − P(a < b) over every pair, and its size as Romano et al. (2006) name it. */
export interface Cliff {
  readonly delta: number
  readonly magnitude: "negligible" | "small" | "medium" | "large"
}

/** How many of the sorted values are below `x` (`strict`) or at most `x`. */
const countBelow = (sorted: ReadonlyArray<number>, x: number, strict: boolean): number => {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    const v = sorted[mid] ?? 0
    if (strict ? v < x : v <= x) lo = mid + 1
    else hi = mid
  }
  return lo
}

const magnitudeOf = (delta: number): Cliff["magnitude"] => {
  const size = Math.abs(delta)
  return size < 0.147 ? "negligible" : size < 0.33 ? "small" : size < 0.474 ? "medium" : "large"
}

/**
 * Cliff's delta of `a` against `b`: positive when `a`'s values tend to be the greater. `delta` equals 2U/(n₁n₂) − 1
 * for the U of `mannWhitney(a, b)`. Its magnitude is negligible below 0.147, small below 0.33, medium below 0.474 and
 * large from there. Values that are not finite are left out. Two samples with no values give 0.
 */
export const cliffsDelta = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): Cliff => {
  const xs = finite(a)
  const ys = finite(b)
  if (xs.length === 0 || ys.length === 0) return { delta: 0, magnitude: "negligible" }
  const sorted = ascending(ys)
  let more = 0
  let less = 0
  for (const x of xs) {
    more += countBelow(sorted, x, true)
    less += sorted.length - countBelow(sorted, x, false)
  }
  const delta = (more - less) / (xs.length * ys.length)
  return { delta, magnitude: magnitudeOf(delta) }
}

// ── The bootstrap ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** An estimate and its confidence interval, at `level` (0.95 is 95%). */
export interface Interval {
  readonly estimate: number
  readonly lo: number
  readonly hi: number
  readonly level: number
}

/**
 * The bootstrap's options: how many resamples (2000; at most 100 000, at least 1, the default for NaN), the interval's
 * level (0.95; one outside 0 < level < 1 gives the default), and the generator's seed (1).
 */
interface BootstrapOptions {
  readonly resamples?: number
  readonly level?: number
  readonly seed?: number
}

/**
 * What a bootstrap estimates of a sample: a function of its values, or a quantile (`{ quantile: 0.5 }` is the median,
 * interpolated as `summary`'s), whose resamples take linear time, none of them sorted.
 */
export type Statistic = ((xs: ReadonlyArray<number>) => number) | { readonly quantile: number }

const RESAMPLES = 2000
const MAX_RESAMPLES = 100_000
const LEVEL = 0.95
const SEED = 1

/** A statistic as a resampler: draws one resample of the sample and gives the statistic of it. */
const resamplerOf = (
  xs: ReadonlyArray<number>,
  stat: Statistic,
  draw: Resample.Generator
): () => number =>
  Predicate.isFunction(stat)
    ? () => stat(Resample.resample(xs, draw))
    : Resample.quantileResampler(xs, Number.clamp(stat.quantile, { minimum: 0, maximum: 1 }), draw)

/** A statistic of the sample itself. */
const statOf = (xs: ReadonlyArray<number>, stat: Statistic): number =>
  Predicate.isFunction(stat)
    ? stat(xs)
    : quantileOf(ascending(xs), Number.clamp(stat.quantile, { minimum: 0, maximum: 1 }))

/** The percentile interval of the replicates at `level` around `estimate`; just the estimate when none is finite. */
const percentile = (estimate: number, replicates: ReadonlyArray<number>, level: number): Interval => {
  const kept = ascending(finite(replicates))
  if (kept.length === 0) return { estimate, lo: estimate, hi: estimate, level }
  const tail = (1 - level) / 2
  return { estimate, lo: quantileOf(kept, tail), hi: quantileOf(kept, 1 - tail), level }
}

const settingsOf = (options: BootstrapOptions | undefined) => {
  const resamples = options?.resamples ?? RESAMPLES
  const level = options?.level ?? LEVEL
  return {
    resamples: globalThis.Number.isNaN(resamples)
      ? RESAMPLES
      : Number.clamp(Math.floor(resamples), { minimum: 1, maximum: MAX_RESAMPLES }),
    level: level > 0 && level < 1 ? level : LEVEL,
    draw: Resample.generator(options?.seed ?? SEED)
  }
}

/**
 * `stat` of `xs`, with its bootstrap percentile interval: `stat` of each of `resamples` resamples, drawn with a
 * generator seeded by `seed`, so the same arguments give the same interval. Values that are not finite are left out.
 * An empty sample gives zeros.
 */
export const bootstrap = (
  xs: ReadonlyArray<number>,
  stat: Statistic,
  options?: BootstrapOptions
): Interval => {
  const { draw, level, resamples } = settingsOf(options)
  const sample = finite(xs)
  if (sample.length === 0) return { estimate: 0, lo: 0, hi: 0, level }
  const next = resamplerOf(sample, stat, draw)
  const replicates: Array<number> = []
  for (let r = 0; r < resamples; r++) replicates.push(next())
  return percentile(statOf(sample, stat), replicates, level)
}

/**
 * `stat(b) − stat(a)`, with its bootstrap percentile interval: each replicate resamples `a` and `b` apart (the samples
 * are independent), seeded as `bootstrap` is. A quantile's replicates take linear time. Values that are not finite are
 * left out. Either sample empty gives zeros.
 */
export const bootstrapDiff = (
  a: ReadonlyArray<number>,
  b: ReadonlyArray<number>,
  stat: Statistic,
  options?: BootstrapOptions
): Interval => {
  const { draw, level, resamples } = settingsOf(options)
  const xs = finite(a)
  const ys = finite(b)
  if (xs.length === 0 || ys.length === 0) return { estimate: 0, lo: 0, hi: 0, level }
  const before = resamplerOf(xs, stat, draw)
  const after = resamplerOf(ys, stat, draw)
  const replicates: Array<number> = []
  for (let r = 0; r < resamples; r++) {
    const was = before()
    replicates.push(after() - was)
  }
  return percentile(statOf(ys, stat) - statOf(xs, stat), replicates, level)
}

// ── Shape ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Sarle's bimodality coefficient, and whether the sample looks bimodal: the coefficient above 5/9 (a uniform
 * distribution's), and two modes or more in the sample's density (`./modes.ts`).
 */
export interface Modality {
  readonly coefficient: number
  readonly bimodal: boolean
}

/**
 * Sarle's bimodality coefficient b = (G₁² + 1) / (G₂ + 3(n−1)²/((n−2)(n−3))). G₁ is the sample skewness and G₂ the
 * sample excess kurtosis, both with the sample-size correction (SAS's and Excel's `SKEW` and `KURT`, SciPy's
 * `bias=False`), and both of the values scaled into [−1, 1] first, so no power of them overflows. Above 5/9 the sample
 * may be bimodal, but a very skewed unimodal sample (as latencies are) can be too, so the sample is called bimodal only
 * when its density also has two modes that stand on their own (`Modes.modeCount`). Values that are not finite are left out. Fewer than four values,
 * or no spread, give 0.
 */
export const bimodality = (xs: ReadonlyArray<number>): Modality => {
  const sample = finite(xs)
  const n = sample.length
  const scale = Array.reduce(sample, 0, (most, x) => Math.max(most, Math.abs(x)))
  if (n < 4 || scale === 0) return { coefficient: 0, bimodal: false }
  const scaled = Array.map(sample, (x) => x / scale)
  const mean = meanOf(scaled)
  const deviations = Array.map(scaled, (x) => x - mean)
  const moment = (k: number): number => Number.sumAll(Array.map(deviations, (d) => d ** k)) / n
  const m2 = moment(2)
  if (m2 === 0) return { coefficient: 0, bimodal: false }
  const skew = (moment(3) / m2 ** 1.5) * (Math.sqrt(n * (n - 1)) / (n - 2))
  const kurtosis = ((n - 1) / ((n - 2) * (n - 3))) * ((n + 1) * (moment(4) / (m2 * m2) - 3) + 6)
  const coefficient = (skew * skew + 1) / (kurtosis + (3 * (n - 1) ** 2) / ((n - 2) * (n - 3)))
  return { coefficient, bimodal: coefficient > 5 / 9 && Modes.modeCount(ascending(scaled), Math.sqrt(m2)) >= 2 }
}

/** The shortest segment `changePoints` makes, by default, and the most change points it finds. */
const MIN_SEGMENT = 5
const MAX_CHANGES = 32

/**
 * A sample's noise: its standard deviation from its successive differences, which a shift in its mean barely moves:
 * their MAD / (0.6745·√2). When more than half the differences are the same (their MAD is 0), it is the root mean
 * square of their deviations from the median difference, the largest tenth left out (the steps themselves, which would
 * swamp the rest), over √2.
 */
const noiseOf = (xs: ReadonlyArray<number>): number => {
  const diffs: Array<number> = []
  for (let i = 1; i < xs.length; i++) diffs.push((xs[i] ?? 0) - (xs[i - 1] ?? 0))
  const center = medianOf(diffs)
  const robust = madOf(diffs, center) / (0.6745 * Math.SQRT2)
  if (robust > 0) return robust
  const deviations = ascending(Array.map(diffs, (d) => Math.abs(d - center)))
  const kept = Array.take(deviations, deviations.length - Math.ceil(deviations.length / 10))
  return Math.sqrt(meanOf(Array.map(kept, (d) => d * d)) / 2)
}

/** A segment's best split: where, and how much it lowers the summed squared deviations from the segments' means. */
interface Split {
  readonly from: number
  readonly to: number
  readonly at: number
  readonly gain: number
}

/**
 * The indices where the mean of `xs` shifts, ascending: each the first index of a new segment. Binary segmentation:
 * split the series where the split lowers the summed squared deviations from the segments' means the most, if it
 * lowers them by more than `penalty` (and by more than a ten-billionth of the segment's own, which rounding cannot),
 * then split each part the same way, the part whose split gains the most first, up to `maxChanges` (32) change points,
 * so the work is at most `maxChanges` + 1 passes over the series. No segment is shorter than `minSize` (5). Each segment's
 * sums are taken about its own mean, so a small shift after a large one is measured as precisely as the large one.
 * The default penalty is 3·σ²·ln n, a modified BIC; σ is the noise (`noiseOf`), estimated from the successive
 * differences.
 */
export const changePoints = (
  xs: ReadonlyArray<number>,
  options?: { readonly minSize?: number; readonly penalty?: number; readonly maxChanges?: number }
): ReadonlyArray<number> => {
  const n = xs.length
  const minSize = Math.max(1, Math.floor(options?.minSize ?? MIN_SEGMENT))
  if (n < 2 * minSize) return []
  const penalty = options?.penalty ?? 3 * noiseOf(xs) ** 2 * Math.log(n)
  const most = Math.max(0, Math.floor(options?.maxChanges ?? MAX_CHANGES))
  const s1 = new Float64Array(n + 1)
  const s2 = new Float64Array(n + 1)
  const splitOf = (from: number, to: number): Split | undefined => {
    if (to - from < 2 * minSize) return undefined
    let total = 0
    for (let i = from; i < to; i++) total += xs[i] ?? 0
    const mean = total / (to - from)
    for (let i = from; i < to; i++) {
      const v = (xs[i] ?? 0) - mean
      s1[i + 1 - from] = (s1[i - from] ?? 0) + v
      s2[i + 1 - from] = (s2[i - from] ?? 0) + v * v
    }
    const cost = (lo: number, hi: number): number => {
      const s = (s1[hi] ?? 0) - (s1[lo] ?? 0)
      return (s2[hi] ?? 0) - (s2[lo] ?? 0) - (s * s) / (hi - lo)
    }
    const whole = cost(0, to - from)
    let best = -1
    let gain = 0
    for (let t = minSize; t <= to - from - minSize; t++) {
      const g = whole - cost(0, t) - cost(t, to - from)
      if (g > gain) {
        gain = g
        best = t
      }
    }
    return best < 0 || gain <= Math.max(penalty, 1e-10 * whole) ? undefined : { from, to, at: from + best, gain }
  }
  const found: Array<number> = []
  let candidates = Array.filter([splitOf(0, n)], (c): c is Split => c !== undefined)
  while (found.length < most && candidates.length > 0) {
    const best = Array.reduce(candidates, 0, (b, c, i) => c.gain > (candidates[b]?.gain ?? 0) ? i : b)
    const split = candidates[best]
    if (split === undefined) break
    found.push(split.at)
    const parts = [splitOf(split.from, split.at), splitOf(split.at, split.to)]
    candidates = [...Array.remove(candidates, best), ...Array.filter(parts, (c): c is Split => c !== undefined)]
  }
  return ascending(found)
}

// ── Comparing runs ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Two samples of one measure compared, `b` (after) against `a` (before). Each measure reads positive when `b` took
 * longer. `deltaPct` is the change in the median, in percent; from a median of 0, the change in the mean; and from
 * nothing but zeros to something, ±1 000 000 (`NO_BASE_PCT`), more than any ratio of real samples. `cliff` is Cliff's
 * delta of `b` against `a`. `ci` is the bootstrap interval of the medians' difference, b − a. `test` is
 * `mannWhitney(b, a)`: its `u` is `b`'s, and its `z` is positive when `b` took longer. The verdict is `slower` or
 * `faster` when the test's p is below alpha and the effect is not negligible, and `same` otherwise.
 */
export interface Comparison {
  readonly name: string
  readonly a: Summary
  readonly b: Summary
  readonly deltaPct: number
  readonly test: MannWhitney
  readonly cliff: Cliff
  readonly ci: Interval
  readonly verdict: "faster" | "slower" | "same"
  readonly bimodal: { readonly a: boolean; readonly b: boolean }
}

const ALPHA = 0.05

/** The change `deltaPct` gives from a sample of nothing but zeros to one with something in it: no ratio, but more than any. */
export const NO_BASE_PCT = 1_000_000

const MEDIAN: Statistic = { quantile: 0.5 }

/** The change from `before` to `after` in percent: in the medians; from a median of 0, in the means. */
const deltaPctOf = (before: Summary, after: Summary): number => {
  if (before.median !== 0) return ((after.median - before.median) / Math.abs(before.median)) * 100
  if (before.mean !== 0) return ((after.mean - before.mean) / Math.abs(before.mean)) * 100
  return Math.sign(after.median !== 0 ? after.median : after.mean) * NO_BASE_PCT
}

/**
 * Two samples of one measure compared (`Comparison`), at significance `alpha` (0.05), the bootstrap seeded by `seed`.
 * Values that are not finite are left out.
 */
export const compare = (
  name: string,
  a: ReadonlyArray<number>,
  b: ReadonlyArray<number>,
  options?: { readonly alpha?: number; readonly seed?: number }
): Comparison => {
  const xs = finite(a)
  const ys = finite(b)
  const before = summary(xs)
  const after = summary(ys)
  const test = mannWhitney(ys, xs)
  const cliff = cliffsDelta(ys, xs)
  const differs = test.p < (options?.alpha ?? ALPHA) && cliff.magnitude !== "negligible"
  return {
    name,
    a: before,
    b: after,
    deltaPct: deltaPctOf(before, after),
    test,
    cliff,
    ci: bootstrapDiff(xs, ys, MEDIAN, options?.seed === undefined ? {} : { seed: options.seed }),
    verdict: differs ? (cliff.delta > 0 ? "slower" : "faster") : "same",
    bimodal: { a: bimodality(xs).bimodal, b: bimodality(ys).bimodal }
  }
}

/** Each span name's durations (ms), in the order the spans began. */
const durationsByName = (spans: ReadonlyArray<Observe.SpanData>): ReadonlyMap<string, ReadonlyArray<number>> => {
  const byName = new Map<string, Array<number>>()
  for (const span of Array.sort(spans, Order.mapInput(Order.Number, (s: Observe.SpanData) => s.start))) {
    const known = byName.get(span.name)
    if (known === undefined) byName.set(span.name, [span.ms])
    else known.push(span.ms)
  }
  return byName
}

const VERDICT_RANK = { slower: 0, same: 1, faster: 2 } as const

/**
 * Two bundles' spans compared, name by name: every name with at least `minSamples` (5) spans in each. The slower
 * names come first, then the same, then the faster, each by `deltaPct` from the greatest.
 */
export const compareBundles = (
  a: Observe.TraceBundle,
  b: Observe.TraceBundle,
  options?: { readonly alpha?: number; readonly seed?: number; readonly minSamples?: number }
): ReadonlyArray<Comparison> => {
  const before = durationsByName(a.spans)
  const after = durationsByName(b.spans)
  const least = options?.minSamples ?? 5
  const comparisons: Array<Comparison> = []
  for (const [name, xs] of before) {
    const ys = after.get(name)
    if (ys === undefined || xs.length < least || ys.length < least) continue
    comparisons.push(compare(name, xs, ys, {
      ...(options?.alpha === undefined ? {} : { alpha: options.alpha }),
      ...(options?.seed === undefined ? {} : { seed: options.seed })
    }))
  }
  return Array.sort(
    comparisons,
    Order.combine(
      Order.mapInput(Order.Number, (c: Comparison) => VERDICT_RANK[c.verdict]),
      Order.combine(
        Order.flip(Order.mapInput(Order.Number, (c: Comparison) => c.deltaPct)),
        Order.mapInput(Order.String, (c: Comparison) => c.name)
      )
    )
  )
}

// ── Anomalies ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Something in a bundle worth a look: its kind, how bad it is, what it is, the span or entry it is about, and its
 * score. Scores rank the triage list: an error scores from 200 up, a warning from 100, an info from 0, each higher the
 * further past its threshold it is (below the next severity's base).
 */
export interface Anomaly {
  readonly kind:
    | "slow-span"
    | "failed-span"
    | "kernel-overrun"
    | "dropped-frames"
    | "pool-wait"
    | "cache-collapse"
    | "open-scope"
    | "deadlock"
    | "defect"
    | "change-point"
    | "bimodal"
    | "exhausted-detour"
    | "unhonored-rule"
    | "dropped-events"
  readonly severity: "info" | "warning" | "error"
  readonly message: string
  readonly span?: string
  readonly seq?: number
  readonly score: number
}

const BASE = { error: 200, warning: 100, info: 0 } as const

/**
 * A score: the severity's base, and how far past its threshold (`excess`, 0 at it) mapped into the next 100 by
 * excess/(1 + excess), kept below it (at most 99.999 above the base, however far past, infinitely far included). A
 * negative excess, or NaN, is at the threshold.
 */
const scoreOf = (severity: Anomaly["severity"], excess: number): number => {
  const over = excess > 0 ? excess : 0
  const past = over === Infinity ? 1 : over / (1 + over)
  return Math.min(BASE[severity] + 99.999, Number.round(BASE[severity] + 100 * past, 3))
}

const anomaly = (
  kind: Anomaly["kind"],
  severity: Anomaly["severity"],
  excess: number,
  message: string,
  at?: { readonly span?: string | undefined; readonly seq?: number | undefined }
): Anomaly => ({
  kind,
  severity,
  message,
  ...(at?.span === undefined ? {} : { span: at.span }),
  ...(at?.seq === undefined ? {} : { seq: at.seq }),
  score: scoreOf(severity, excess)
})

const ms = (x: number): string => `${Number.round(x, 2)} ms`
const pct = (x: number): string => `${Number.round(x * 100, 1)}%`

/** The modified z-score above which a span is slow (Iglewicz and Hoaglin). */
const ROBUST_Z = 3.5
/** The fewest spans of a name its slow spans are judged by. */
const MIN_ROBUST = 5
/** The fewest spans of a name its shape (change points, modality) is judged by. */
const MIN_SHAPE = 20
/** The least shift in the mean a change point is reported for: a tenth. */
const MIN_SHIFT = 0.1

/** Spans by name, each name's in the order they began. */
const spansByName = (spans: ReadonlyArray<Observe.SpanData>): ReadonlyMap<string, ReadonlyArray<Observe.SpanData>> => {
  const byName = new Map<string, Array<Observe.SpanData>>()
  for (const span of Array.sort(spans, Order.mapInput(Order.Number, (s: Observe.SpanData) => s.start))) {
    const known = byName.get(span.name)
    if (known === undefined) byName.set(span.name, [span])
    else known.push(span)
  }
  return byName
}

/**
 * Spans far slower than their name's usual: a modified z-score 0.6745·(x − median)/MAD above 3.5. When the MAD is 0,
 * the score is (x − median)/(1.2533·mean absolute deviation) instead.
 */
const slowSpans = (byName: ReadonlyMap<string, ReadonlyArray<Observe.SpanData>>): ReadonlyArray<Anomaly> =>
  Array.flatMap([...byName], ([name, spans]) => {
    if (spans.length < MIN_ROBUST) return []
    const times = Array.map(spans, (s) => s.ms)
    const median = medianOf(times)
    const mad = madOf(times, median)
    const meanAd = meanOf(Array.map(times, (x) => Math.abs(x - median)))
    const scale = mad > 0 ? mad / 0.6745 : 1.2533 * meanAd
    if (scale <= 0) return []
    return Array.flatMap(spans, (span) => {
      const z = (span.ms - median) / scale
      if (z <= ROBUST_Z) return []
      const message = `${name} took ${ms(span.ms)}, ${Number.round(z, 1)} robust z above its median of ${ms(median)}`
      return [anomaly("slow-span", "warning", z / ROBUST_Z - 1, message, { span: span.id })]
    })
  })

const keyOf = (trace: string, id: string): string => `${trace}\u0000${id}`

/**
 * Each span's parent (its index), when the spans hold it, with the cycles parents can make cut: a walk up from each
 * span in turn that comes back to a span it passed makes that span a root. A span that names itself has no parent.
 */
const parentsOf = (spans: ReadonlyArray<Observe.SpanData>): ReadonlyArray<number | undefined> => {
  const byKey = new Map(Array.map(spans, (s, i) => [keyOf(s.trace, s.id), i] as const))
  const parent = Array.map(spans, (s, i) => {
    const p = s.parent === undefined ? undefined : byKey.get(keyOf(s.trace, s.parent))
    return p === i ? undefined : p
  })
  /** 0 not walked yet, 1 on the walk under way, 2 walked. */
  const state = new Uint8Array(spans.length)
  Array.forEach(spans, (_, i) => {
    const walk: Array<number> = []
    let at = parent[i] === undefined ? undefined : i
    for (; at !== undefined && state[at] === 0; at = parent[at]) {
      state[at] = 1
      walk.push(at)
    }
    if (at !== undefined && state[at] === 1) parent[at] = undefined
    for (const w of walk) state[w] = 2
  })
  return parent
}

/**
 * The failures' origins: each failed span none of whose children failed, scored by the failed spans above it. Parents
 * that make a cycle are cut first (`parentsOf`), so a cycle of failed spans still has an origin.
 */
const failedSpans = (spans: ReadonlyArray<Observe.SpanData>): ReadonlyArray<Anomaly> => {
  const parent = parentsOf(spans)
  const failed = (i: number | undefined): boolean => i !== undefined && spans[i]?.ok === false
  const failedParents = new Set(Array.flatMap(spans, (s, i) => !s.ok && failed(parent[i]) ? [parent[i] ?? i] : []))
  return Array.flatMap(spans, (span, i) => {
    if (span.ok || failedParents.has(i)) return []
    let above = 0
    for (let p = parent[i]; p !== undefined; p = parent[p]) if (failed(p)) above++
    const message = `${span.name} failed${above === 0 ? "" : `, and ${above} span(s) above it failed with it`}`
    return [anomaly("failed-span", "error", above, message, { span: span.id })]
  })
}

type Case<T extends Observe.Event["_tag"]> = Extract<Observe.Event, { readonly _tag: T }>

/** A recording's entries of one case, each with the entry it came in. */
const casesOf = <T extends Observe.Event["_tag"]>(
  entries: ReadonlyArray<Observe.Entry>,
  tag: T
): ReadonlyArray<{ readonly entry: Observe.Entry; readonly event: Case<T> }> => {
  const isCase = (event: Observe.Event): event is Case<T> => Predicate.isTagged(event, tag)
  return Array.flatMap(entries, (entry) => isCase(entry.event) ? [{ entry, event: entry.event }] : [])
}

/** Items grouped by a key, each group in order. */
const groupBy = <A>(items: ReadonlyArray<A>, key: (a: A) => string): ReadonlyMap<string, ReadonlyArray<A>> => {
  const groups = new Map<string, Array<A>>()
  for (const item of items) {
    const k = key(item)
    const known = groups.get(k)
    if (known === undefined) groups.set(k, [item])
    else known.push(item)
  }
  return groups
}

/** The item of a group with the greatest measure (the first of equals). */
const worstOf = <A>(items: ReadonlyArray<A>, measure: (a: A) => number): A | undefined =>
  Array.reduce(
    items,
    undefined,
    (best: A | undefined, a) => best === undefined || measure(a) > measure(best) ? a : best
  )

/** Kernel runs whose slices overran their budget, one anomaly a run, at its worst slice. */
const kernelOverruns = (entries: ReadonlyArray<Observe.Entry>): ReadonlyArray<Anomaly> =>
  Array.flatMap([...groupBy(casesOf(entries, "KernelSlice"), (c) => c.event.run)], ([run, slices]) => {
    const over = Array.filter(slices, (c) => c.event.overrun)
    const ratio = (c: (typeof slices)[number]) => c.event.budgetMs > 0 ? c.event.ms / c.event.budgetMs : 1
    const worst = worstOf(over, ratio)
    if (worst === undefined) return []
    const message = `kernel run ${run}: ${over.length} of ${slices.length} slices overran their budget, the worst ${
      ms(worst.event.ms)
    } against ${ms(worst.event.budgetMs)}`
    return [anomaly("kernel-overrun", "warning", ratio(worst) - 1, message, { seq: worst.entry.seq })]
  })

/** Fibers that ran past the starvation threshold without yielding: an overrun of the runtime's own slice. */
const starvingFibers = (report: Fibers.FiberReport): ReadonlyArray<Anomaly> =>
  Array.map(report.starving, (s) =>
    anomaly(
      "kernel-overrun",
      "warning",
      s.spins - 1,
      `fiber ${s.fiber} ran past the starvation threshold ${s.spins} time(s) without yielding, the longest ${
        ms(s.longestMs)
      }`
    ))

/** Motion sources that dropped frames, and drag sessions whose render cost's moving average went over its budget. */
const droppedFrames = (entries: ReadonlyArray<Observe.Entry>): ReadonlyArray<Anomaly> => {
  const motion = Array.flatMap(
    [...groupBy(casesOf(entries, "MotionFrame"), (c) => c.event.source)],
    ([source, all]) => {
      const dropped = Number.sumAll(Array.map(all, (c) => c.event.dropped))
      const first = Array.findFirst(all, (c) => c.event.dropped > 0)
      if (dropped === 0 || Option.isNone(first)) return []
      const share = dropped / (dropped + all.length)
      const message = `motion ${source} dropped ${dropped} frame(s) over ${all.length} drawn (${pct(share)})`
      return [anomaly("dropped-frames", "warning", share / (1 - share), message, { seq: first.value.entry.seq })]
    }
  )
  const drag = Array.flatMap([...groupBy(casesOf(entries, "DragFrame"), (c) => c.event.session)], ([session, all]) => {
    const ratio = (c: (typeof all)[number]) =>
      c.event.ewmaMs !== undefined && c.event.budgetMs !== undefined && c.event.budgetMs > 0
        ? c.event.ewmaMs / c.event.budgetMs
        : 0
    const over = Array.filter(all, (c) => ratio(c) > 1)
    const worst = worstOf(over, ratio)
    if (worst === undefined) return []
    const message = `drag ${session}: render cost over budget in ${over.length} of ${all.length} frames, the worst ${
      ms(worst.event.ewmaMs ?? 0)
    } against ${ms(worst.event.budgetMs ?? 0)}`
    return [anomaly("dropped-frames", "warning", ratio(worst) - 1, message, { seq: worst.entry.seq })]
  })
  return [...motion, ...drag]
}

/** A pool wait worth a look (ms), and one worth a warning. */
const POOL_WAIT = 1
const POOL_WAIT_WARNING = 100

/** The ms a span waited for a pool's lease (its `pool` and `waitMs`): 0 for one that asked none. */
const waitOf = ({ attrs: { pool, waitMs } }: Observe.SpanData): number =>
  pool !== undefined && Predicate.isNumber(waitMs) ? waitMs : 0

/** Pools whose leases waited, one anomaly a pool at its longest wait: a warning from 100 ms, an info from 1 ms. */
const poolWaits = (spans: ReadonlyArray<Observe.SpanData>): ReadonlyArray<Anomaly> =>
  Array.flatMap(
    [...groupBy(Array.filter(spans, (s) => waitOf(s) > 0), (s) => `${s.attrs["pool"]}`)],
    ([pool, waited]) => {
      const worst = worstOf(waited, waitOf)
      const longest = worst === undefined ? 0 : waitOf(worst)
      if (worst === undefined || longest < POOL_WAIT) return []
      const severity = longest >= POOL_WAIT_WARNING ? "warning" : "info"
      const total = Number.sumAll(Array.map(waited, waitOf))
      const message = `pool ${pool}: ${waited.length} lease(s) waited ${ms(total)} in all, the longest ${ms(longest)}`
      const threshold = severity === "warning" ? POOL_WAIT_WARNING : POOL_WAIT
      return [anomaly("pool-wait", severity, longest / threshold - 1, message, { span: worst.id })]
    }
  )

/** The fewest lookups in each half a cache's hit rate is judged by, the least fall, and the z it must pass (p < .005). */
const CACHE_HALF = 10
const CACHE_FALL = 0.2
const CACHE_Z = 2.576

/**
 * Caches whose hit rate fell between the halves of their lookups (hits and misses, in order): by at least 20 points,
 * and significantly (a two-proportion z test, one-sided p below 0.005).
 */
const cacheCollapses = (entries: ReadonlyArray<Observe.Entry>): ReadonlyArray<Anomaly> => {
  const lookups = Array.filter(casesOf(entries, "CacheOp"), (c) => c.event.op === "hit" || c.event.op === "miss")
  return Array.flatMap([...groupBy(lookups, (c) => c.event.cache)], ([cache, ops]) => {
    const half = Math.floor(ops.length / 2)
    if (half < CACHE_HALF) return []
    const hits = (part: typeof ops) => Array.filter(part, (c) => c.event.op === "hit").length
    const first = Array.take(ops, half)
    const second = Array.drop(ops, half)
    const before = hits(first) / first.length
    const after = hits(second) / second.length
    const pooled = (hits(first) + hits(second)) / ops.length
    const se = Math.sqrt(pooled * (1 - pooled) * (1 / first.length + 1 / second.length))
    const fall = before - after
    if (fall < CACHE_FALL || se === 0 || fall / se < CACHE_Z) return []
    const message = `cache ${cache}: hit rate fell from ${pct(before)} to ${
      pct(after)
    } between the halves of its lookups`
    return [anomaly("cache-collapse", "warning", fall / CACHE_FALL - 1, message, { seq: second[0]?.entry.seq })]
  })
}

/** Scopes that opened and never closed, scored by how long they stayed open (in seconds) before the recording ended. */
const openScopes = (entries: ReadonlyArray<Observe.Entry>): ReadonlyArray<Anomaly> => {
  const last = Array.reduce(entries, 0, (end, e) => Math.max(end, e.at))
  return Array.map(Observe.openScopes(entries), (scope) =>
    anomaly(
      "open-scope",
      "warning",
      (last - scope.at) / 1000,
      `scope ${scope.scope} opened and never closed (${ms(last - scope.at)} before the recording ended)`,
      { span: scope.span, seq: scope.seq }
    ))
}

/** Deadlocks and defects: the fiber report's, and the defects an error reporter was told of that it does not hold. */
const fiberTrouble = (entries: ReadonlyArray<Observe.Entry>, report: Fibers.FiberReport): ReadonlyArray<Anomaly> => {
  const told = new Set(Array.map(report.unjoinedDefects, (d) => d.fiber))
  const reported = Array.flatMap(
    casesOf(entries, "Failure"),
    ({ entry, event }) =>
      event.defect && (event.fiber === undefined || !told.has(event.fiber))
        ? [anomaly("defect", "error", 0, `${event.tag}: ${event.message}`, { span: entry.span, seq: entry.seq })]
        : []
  )
  return [
    ...Array.map(
      report.deadlocks,
      (cycle) =>
        anomaly("deadlock", "error", cycle.length, `deadlock: ${Array.join([...cycle, cycle[0] ?? ""], " -> ")}`)
    ),
    ...Array.map(
      report.unjoinedDefects,
      (d) => anomaly("defect", "error", 0, `fiber ${d.fiber} died and no one joined it: ${d.message}`)
    ),
    ...reported
  ]
}

/**
 * Shifts in a span name's mean duration (`changePoints`) of a tenth or more: a warning when slower, an info when faster.
 * A shift from a mean of 0 is no ratio but past every one, and scores the most its severity can.
 */
const shifts = (byName: ReadonlyMap<string, ReadonlyArray<Observe.SpanData>>): ReadonlyArray<Anomaly> =>
  Array.flatMap([...byName], ([name, spans]) => {
    if (spans.length < MIN_SHAPE) return []
    const times = Array.map(spans, (s) => s.ms)
    const cuts = [0, ...changePoints(times), times.length]
    const segment = (from: number, to: number) => meanOf(Array.take(Array.drop(times, from), to - from))
    return Array.flatMap(Array.drop(Array.dropRight(cuts, 1), 1), (at, k) => {
      const before = segment(cuts[k] ?? 0, at)
      const after = segment(at, cuts[k + 2] ?? times.length)
      const shift = before !== 0 ? (after - before) / Math.abs(before) : after === 0 ? 0 : Math.sign(after) * Infinity
      if (Math.abs(shift) < MIN_SHIFT) return []
      const message = `${name}: mean moved from ${ms(before)} to ${ms(after)} at its span ${at + 1} of ${times.length}`
      return [
        anomaly("change-point", shift > 0 ? "warning" : "info", Math.abs(shift), message, { span: spans[at]?.id })
      ]
    })
  })

/** Span names whose durations look bimodal (Sarle's coefficient above 5/9). */
const bimodal = (byName: ReadonlyMap<string, ReadonlyArray<Observe.SpanData>>): ReadonlyArray<Anomaly> =>
  Array.flatMap([...byName], ([name, spans]) => {
    if (spans.length < MIN_SHAPE) return []
    const shape = bimodality(Array.map(spans, (s) => s.ms))
    if (!shape.bimodal) return []
    const message = `${name}: durations look bimodal (Sarle's b = ${
      Number.round(shape.coefficient, 3)
    } over ${spans.length} spans)`
    return [anomaly("bimodal", "info", shape.coefficient / (5 / 9) - 1, message)]
  })

/** Lines whose detour ran out of tries, one anomaly a line. */
const exhaustedDetours = (entries: ReadonlyArray<Observe.Entry>): ReadonlyArray<Anomaly> => {
  const exhausted = Array.filter(casesOf(entries, "DetourStep"), (c) => c.event.exhausted)
  return Array.flatMap([...groupBy(exhausted, (c) => c.event.edge)], ([edge, steps]) => {
    const worst = worstOf(steps, (c) => c.event.tries)
    if (worst === undefined) return []
    const message = `detour for ${edge} ran out of tries ${steps.length} time(s), at most ${worst.event.tries} tries ` +
      `around ${worst.event.obstacles} obstacle(s)`
    return [anomaly("exhausted-detour", "warning", steps.length - 1, message, { seq: steps[0]?.entry.seq })]
  })
}

/** Look rules that went unhonored, one anomaly a rule. */
const unhonoredRules = (entries: ReadonlyArray<Observe.Entry>): ReadonlyArray<Anomaly> => {
  const unhonored = Array.filter(casesOf(entries, "RuleEval"), (c) => c.event.outcome === "unhonored")
  return Array.map([...groupBy(unhonored, (c) => c.event.rule)], ([rule, evals]) => {
    const targets = new Set(Array.map(evals, (c) => c.event.target)).size
    const message = `look rule ${rule} went unhonored ${evals.length} time(s), on ${targets} target(s)`
    return anomaly("unhonored-rule", "warning", evals.length - 1, message, { seq: evals[0]?.entry.seq })
  })
}

/**
 * A recording that could not keep every event, scored by the odds of an event's being dropped, the dropped over the
 * kept; when it kept none, by the number dropped.
 */
const droppedEvents = (bundle: Observe.TraceBundle): ReadonlyArray<Anomaly> => {
  if (bundle.dropped <= 0) return []
  const kept = bundle.entries.length
  const share = bundle.dropped / (bundle.dropped + kept)
  const message = `the recorder dropped ${bundle.dropped} event(s) (${pct(share)}): the bundle is incomplete`
  return [anomaly("dropped-events", "warning", bundle.dropped / Math.max(1, kept), message)]
}

const byScore = Order.combine(
  Order.flip(Order.mapInput(Order.Number, (a: Anomaly) => a.score)),
  Order.combine(
    Order.mapInput(Order.String, (a: Anomaly) => a.kind),
    Order.combine(
      Order.mapInput(Order.Number, (a: Anomaly) => a.seq ?? -1),
      Order.mapInput(Order.String, (a: Anomaly) => `${a.span ?? ""}\u0000${a.message}`)
    )
  )
)

/**
 * A bundle's triage list, the highest score first. It holds slow spans (a robust z-score by span name), the failures'
 * origins, kernel overruns and starving fibers, dropped motion frames and drags over their render budget, pool waits,
 * collapsed cache hit rates, open scopes, deadlocks and defects, shifts in a span name's mean, bimodal span names,
 * exhausted detours, unhonored look rules, and events the recorder dropped.
 */
export const anomalies = (bundle: Observe.TraceBundle): ReadonlyArray<Anomaly> => {
  const byName = spansByName(bundle.spans)
  const report = Fibers.fiberReport(bundle.entries)
  return Array.sort(
    [
      ...slowSpans(byName),
      ...failedSpans(bundle.spans),
      ...kernelOverruns(bundle.entries),
      ...starvingFibers(report),
      ...droppedFrames(bundle.entries),
      ...poolWaits(bundle.spans),
      ...cacheCollapses(bundle.entries),
      ...openScopes(bundle.entries),
      ...fiberTrouble(bundle.entries, report),
      ...shifts(byName),
      ...bimodal(byName),
      ...exhaustedDetours(bundle.entries),
      ...unhonoredRules(bundle.entries),
      ...droppedEvents(bundle)
    ],
    byScore
  )
}
