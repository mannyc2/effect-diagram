import type * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Schema from "effect/Schema"
import * as Stats from "../../src/dev/stats.ts"
import * as Schemas from "../../src/dev/workbench/schemas.ts"

const mean = (xs: ReadonlyArray<number>): number => Number.sumAll(xs) / xs.length
const median = (xs: ReadonlyArray<number>): number => Stats.summary(xs).median
/** `times` copies of `value` (none for 0: `Array.makeBy(0, f)` makes one). */
const repeat = (value: number, times: number): ReadonlyArray<number> =>
  times <= 0 ? [] : Array.makeBy(times, () => value)

/** Within `digits` significant figures of `expected`, for p values far below 1. */
const closeRelative = (actual: number, expected: number, digits: number) =>
  expect(Math.abs(actual - expected) / Math.abs(expected)).toBeLessThan(10 ** -digits)

describe("summary", () => {
  it("interpolates percentiles between order statistics and takes the MAD about the median", () => {
    // Sorted, 2 4 4 4 5 5 7 9. The median sits between the 4th and 5th values: 4.5. p90 sits at h = 7·0.9 = 6.3, so
    // 7 + 0.3·(9 − 7) = 7.6. p99 sits at h = 6.93: 7 + 0.93·2 = 8.86. The deviations from 4.5 are 2.5, then .5 five
    // times, then 2.5 and 4.5, so their median is .5. (NumPy agrees: median 4.5, percentile 90 7.6, 99 8.86.)
    const s = Stats.summary([5, 2, 9, 4, 4, 7, 4, 5])
    expect([s.n, s.mean, s.median, s.min, s.max, s.mad]).toEqual([8, 5, 4.5, 2, 9, 0.5])
    expect(s.p90).toBeCloseTo(7.6, 12)
    expect(s.p99).toBeCloseTo(8.86, 12)
  })

  it("summarises nothing to zeros", () => {
    expect(Stats.summary([])).toEqual({ n: 0, mean: 0, median: 0, p90: 0, p99: 0, min: 0, max: 0, mad: 0 })
  })

  it("leaves out the values that are not finite", () => {
    // What is left is 1 2 3: mean and median 2, p90 at h = 1.8, 2 + 0.8 = 2.8, p99 at h = 1.98, 2.98, and the
    // deviations from 2 are 1, 0 and 1, so the MAD is 1. With NaN and the infinities kept, the mean was NaN.
    const s = Stats.summary([3, NaN, 1, Infinity, 2, -Infinity])
    expect([s.n, s.mean, s.median, s.min, s.max, s.mad]).toEqual([3, 2, 2, 1, 3, 1])
    expect(s.p90).toBeCloseTo(2.8, 12)
    expect(s.p99).toBeCloseTo(2.98, 12)
  })
})

describe("mannWhitney", () => {
  it("gives the exact p for small samples without ties (a textbook case)", () => {
    // Pooled and ranked: 11b 12b 16a 17b 19a 20b 22a 24a 29a, so a's rank sum is 3 + 5 + 7 + 8 + 9 = 32 and
    // U = 32 − 5·6/2 = 17 (the other sample's is 20 − 17 = 3). Under the null hypothesis each of the C(9, 4) = 126
    // orderings is equally likely; U ≤ 3 in 1 + 1 + 2 + 3 = 7 of them, so the two-sided p is 2·7/126 = 1/9.
    // z = (17 − 10 − 0.5)/√(5·4·10/12) = 6.5/√(50/3) = 1.592168. (SciPy's exact p: 0.1111111111111111.)
    const r = Stats.mannWhitney([19, 22, 16, 29, 24], [20, 11, 17, 12])
    expect(r.u).toBe(17)
    expect(r.p).toBeCloseTo(1 / 9, 12)
    expect(r.z).toBeCloseTo(1.5921683328090657, 9)
  })

  it("matches SciPy's exact distribution on larger samples", () => {
    const a = [3.1, 4.5, 2.2, 8.9, 5.5, 6.1, 7.3, 1.9, 9.4, 4.8, 6.6, 5.9]
    const b = [7.7, 8.2, 9.9, 6.8, 10.4, 8.8, 7.1, 11.2, 9.1, 8.5]
    const r = Stats.mannWhitney(a, b)
    // scipy.stats.mannwhitneyu(a, b, method="exact"): statistic 15.0, pvalue 0.0020134664097512397.
    expect(r.u).toBe(15)
    closeRelative(r.p, 0.0020134664097512397, 9)
    // At the largest size still exact, 49 against 49, far in the tail. SciPy, exact: 300.0, 5.2231324504642846e-12.
    const far = Stats.mannWhitney(Array.makeBy(49, (i) => i * 1.01), Array.makeBy(49, (i) => i * 1.01 + 24.3))
    expect(far.u).toBe(300)
    closeRelative(far.p, 5.2231324504642846e-12, 9)
  })

  it("corrects the variance for ties and the statistic for continuity", () => {
    // Pooled: 1a, 2a 2a, 3a 3b, 4a 4b, 5a 5a 5b, 6a 6b, 7b 7b, 8b, 9b. Midranks give a the ranks 1, 2.5, 2.5, 4.5, 6.5,
    // 9, 9 and 11.5: 46.5 in all, so U = 46.5 − 36 = 10.5. The ties come in groups of 2, 2, 2, 3, 2 and 2, so
    // Σ(t³ − t) = 5·6 + 24 = 54. σ² = (64/12)·(17 − 54/240) = 89.4667, σ = 9.45864. Then z = −(32 − 10.5 − 0.5)/σ
    // = −2.22019 and p = 2Φ(−2.22019). (SciPy, asymptotic with continuity: 0.026406384788933455.)
    const r = Stats.mannWhitney([1, 2, 2, 3, 4, 5, 5, 6], [3, 4, 5, 6, 7, 7, 8, 9])
    expect(r.u).toBe(10.5)
    expect(r.z).toBeCloseTo(-21 / Math.sqrt((64 / 12) * (17 - 54 / 240)), 9)
    closeRelative(r.p, 0.026406384788933455, 6)
  })

  it("uses the normal approximation from 50 values a sample, down to tiny p values", () => {
    // a is 0..59 and b is 30.5..89.5: a_i beats b_j when j ≤ i − 31, so U = 1 + 2 + ... + 29 = 435, and
    // z = (435 − 1800 + 0.5)/√(3600·121/12) = −7.16177. (SciPy: pvalue 7.964332670470499e-13.)
    const a = Array.makeBy(60, (i) => i)
    const b = Array.makeBy(60, (i) => i + 30.5)
    const r = Stats.mannWhitney(a, b)
    expect(r.u).toBe(435)
    expect(r.z).toBeCloseTo(-7.1617676573567675, 9)
    closeRelative(r.p, 7.964332670470499e-13, 6)
  })

  it("finds nothing in samples all tied, or empty", () => {
    expect(Stats.mannWhitney([3, 3, 3], [3, 3])).toEqual({ u: 3, z: 0, p: 1 })
    expect(Stats.mannWhitney([], [1, 2])).toEqual({ u: 0, z: 0, p: 1 })
  })

  it("leaves out the values that are not finite", () => {
    // [1, 2] against [3, 4]: U = 0, and the exact p is 2·P(U ≤ 0) = 2/C(4, 2) = 1/3. A NaN ranked anywhere (it
    // compares equal to everything) and counted in n₁ made it 0.1.
    const r = Stats.mannWhitney([1, 2, NaN], [3, Infinity, 4])
    expect(r).toEqual(Stats.mannWhitney([1, 2], [3, 4]))
    expect(r.u).toBe(0)
    expect(r.p).toBeCloseTo(1 / 3, 12)
  })
})

describe("cliffsDelta", () => {
  it("counts the pairs each way", () => {
    // Of the 9 pairs of [1, 2, 3] and [2, 3, 4], a is greater in one (3 > 2) and less in six, so δ = (1 − 6)/9.
    expect(Stats.cliffsDelta([1, 2, 3], [2, 3, 4])).toEqual({ delta: -5 / 9, magnitude: "large" })
    expect(Stats.cliffsDelta([], [1])).toEqual({ delta: 0, magnitude: "negligible" })
  })

  it("leaves out the values that are not finite", () => {
    // [5] against [1, 2]: greater in both pairs, δ = 1. The NaN counted as less than all of b, which made it −1/3.
    expect(Stats.cliffsDelta([NaN, 5], [1, 2, Infinity])).toEqual({ delta: 1, magnitude: "large" })
  })

  it("names its size by Romano's thresholds, 0.147, 0.33 and 0.474", () => {
    // One value against 1000: k of them below it and the rest above give δ = (2k − 1000)/1000.
    const size = (k: number) => Stats.cliffsDelta([0], [...repeat(-1, k), ...repeat(1, 1000 - k)])
    expect(size(573)).toEqual({ delta: 0.146, magnitude: "negligible" })
    expect(size(574)).toEqual({ delta: 0.148, magnitude: "small" })
    expect(size(664).magnitude).toBe("small")
    expect(size(665)).toEqual({ delta: 0.33, magnitude: "medium" })
    expect(size(736).magnitude).toBe("medium")
    expect(size(737)).toEqual({ delta: 0.474, magnitude: "large" })
    expect(size(0)).toEqual({ delta: -1, magnitude: "large" })
  })

  const samples = Arbitrary.all([
    Arbitrary.array(Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: -20, maximum: 20 }))), {
      minLength: 1,
      maxLength: 30
    }),
    Arbitrary.array(Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: -20, maximum: 20 }))), {
      minLength: 1,
      maxLength: 30
    })
  ])

  it.effect("is antisymmetric, and is 2U/(n₁n₂) − 1 for the Mann-Whitney U", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(samples, ([a, b]) => {
        const ab = Stats.cliffsDelta(a, b).delta
        const ba = Stats.cliffsDelta(b, a).delta
        const fromU = (2 * Stats.mannWhitney(a, b).u) / (a.length * b.length) - 1
        return Math.abs(ab + ba) < 1e-12 && Math.abs(ab - fromU) < 1e-12 && Math.abs(ab) <= 1
      }, { seed: 11, runs: 300 })
      expect(result._tag).toBe("Passed")
    }))
})

describe("bootstrap", () => {
  it("brackets a two-point sample's mean by its values", () => {
    // Resampled, [0, 1] has mean 0 with probability 1/4, 0.5 with 1/2 and 1 with 1/4: the 2.5th and 97.5th
    // percentiles of the means are 0 and 1.
    expect(Stats.bootstrap([0, 1], mean)).toEqual({ estimate: 0.5, lo: 0, hi: 1, level: 0.95 })
  })

  it("is a point for a sample with no spread, and zeros for none", () => {
    expect(Stats.bootstrap([4, 4, 4], median, { resamples: 50 })).toEqual({ estimate: 4, lo: 4, hi: 4, level: 0.95 })
    expect(Stats.bootstrap([], mean)).toEqual({ estimate: 0, lo: 0, hi: 0, level: 0.95 })
  })

  it("draws the same resamples from the same seed", () => {
    const xs = [12, 15, 9, 22, 13, 18, 11, 30, 14, 16]
    const once = Stats.bootstrap(xs, median, { seed: 42, level: 0.9 })
    expect(Stats.bootstrap(xs, median, { seed: 42, level: 0.9 })).toEqual(once)
    expect(once.level).toBe(0.9)
    expect(Stats.bootstrap(xs, mean, { seed: 1 })).not.toEqual(Stats.bootstrap(xs, mean, { seed: 2 }))
  })

  it("takes the difference b − a, resampling each apart", () => {
    const a = [10, 11, 12, 13, 14, 15, 16]
    const b = Array.map(a, (x) => x + 10)
    const diff = Stats.bootstrapDiff(a, b, mean, { seed: 3 })
    expect(diff.estimate).toBe(10)
    expect(diff.lo).toBeLessThan(10)
    expect(diff.hi).toBeGreaterThan(10)
    // The spread of a difference of two means: each resampled mean varies about 0.76 here (σ 2 over √7).
    expect(diff.lo).toBeGreaterThan(6)
    expect(diff.hi).toBeLessThan(14)
    expect(Stats.bootstrapDiff(a, b, mean, { seed: 3 })).toEqual(diff)
  })

  it("takes a resample count or a level it cannot use as the default, and bounds the count", () => {
    const xs = [1, 2, 3, 4, 9]
    const usual = Stats.bootstrap(xs, mean, { seed: 4 })
    expect(usual.lo).toBeLessThan(usual.hi)
    // NaN resamples drew none (a point interval); a level of 1.5 or 0 gave the range or the median of the replicates.
    expect(Stats.bootstrap(xs, mean, { seed: 4, resamples: NaN })).toEqual(usual)
    expect(Stats.bootstrap(xs, mean, { seed: 4, level: 1.5 })).toEqual(usual)
    expect(Stats.bootstrap(xs, mean, { seed: 4, level: 0 })).toEqual(usual)
    expect(Stats.bootstrap(xs, mean, { seed: 4, level: NaN })).toEqual(usual)
    // Infinitely many resamples never ended; they are now the most there can be, 100 000.
    expect(Stats.bootstrap([0, 1], mean, { seed: 4, resamples: Infinity }))
      .toEqual(Stats.bootstrap([0, 1], mean, { seed: 4, resamples: 100_000 }))
    expect(Stats.bootstrapDiff(xs, xs, mean, { seed: 4, resamples: NaN })).toEqual(
      Stats.bootstrapDiff(xs, xs, mean, { seed: 4 })
    )
  })

  it("resamples a quantile without sorting, to the very values sorting gives", () => {
    // As with the mean: the medians of [0, 1]'s resamples are 0, 0.5 and 1, a quarter, a half and a quarter of them.
    expect(Stats.bootstrap([0, 1], { quantile: 0.5 })).toEqual({ estimate: 0.5, lo: 0, hi: 1, level: 0.95 })
  })

  const pairs = Arbitrary.all([
    Arbitrary.array(Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 30 }))), {
      minLength: 1,
      maxLength: 40
    }),
    Arbitrary.array(Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 30 }))), {
      minLength: 1,
      maxLength: 40
    })
  ])

  it.effect("gives a quantile's interval exactly as a sorting statistic draws it, ties and all", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(pairs, ([a, b]) => {
        const options = { seed: a.length * 41 + b.length, resamples: 200 }
        const p90 = (xs: ReadonlyArray<number>) => Stats.summary(xs).p90
        return JSON.stringify(Stats.bootstrapDiff(a, b, { quantile: 0.5 }, options)) ===
            JSON.stringify(Stats.bootstrapDiff(a, b, median, options)) &&
          JSON.stringify(Stats.bootstrap(b, { quantile: 0.9 }, options)) ===
            JSON.stringify(Stats.bootstrap(b, p90, options))
      }, { seed: 13, runs: 150 })
      expect(result._tag).toBe("Passed")
    }))

  const sample = Arbitrary.array(
    Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1000 }))),
    { minLength: 2, maxLength: 40 }
  )

  it.effect("puts the mean inside its own interval, and the interval inside the sample's range", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(sample, (xs) => {
        const ci = Stats.bootstrap(xs, mean, { resamples: 400, seed: xs.length })
        const s = Stats.summary(xs)
        const within = (x: number, minimum: number, maximum: number) => Number.between(x, { minimum, maximum })
        return within(ci.estimate, ci.lo, ci.hi) && within(ci.lo, s.min, ci.hi) && within(ci.hi, ci.lo, s.max)
      }, { seed: 5, runs: 150 })
      expect(result._tag).toBe("Passed")
    }))
})

describe("bimodality", () => {
  it("computes Sarle's coefficient with the sample-size correction", () => {
    // Ten 1s and ten 9s: skewness 0, and m4/m2² = 1, so g2 = −2. G2 = 19/(18·17)·(21·(−2) + 6) = −2.23529, and
    // 3·19²/(18·17) = 3.53922, so b = 1/1.30392 = 0.76692. (SciPy with bias=False gives 0.7669172932330826.)
    const ten = Stats.bimodality([...repeat(1, 10), ...repeat(9, 10)])
    expect(ten.coefficient).toBeCloseTo(0.7669172932330826, 12)
    expect(ten.bimodal).toBe(true)
    // Four of each: G2 = 7/30·(9·(−2) + 6) = −2.8 and 3·49/30 = 4.9, so b = 1/2.1, below 5/9 at this size.
    const four = Stats.bimodality([...repeat(1, 4), ...repeat(9, 4)])
    expect(four.coefficient).toBeCloseTo(1 / 2.1, 12)
    expect(four.bimodal).toBe(false)
  })

  it("calls a one-humped sample unimodal, and too few values nothing", () => {
    // SciPy: 0.23333333333333334.
    const one = Stats.bimodality([1, 2, 2, 3, 3, 3, 4, 4, 5])
    expect(one.coefficient).toBeCloseTo(0.23333333333333334, 12)
    expect(one.bimodal).toBe(false)
    expect(Stats.bimodality([1, 9, 9])).toEqual({ coefficient: 0, bimodal: false })
    expect(Stats.bimodality([2, 2, 2, 2, 2])).toEqual({ coefficient: 0, bimodal: false })
  })

  it("is the same at any scale: the moments come from values scaled into [-1, 1]", () => {
    // Ten 1e100s and ten 9e100s are the ten 1s and 9s above, scaled. Their fourth powers overflowed to Infinity,
    // and the coefficient came out NaN.
    const huge = Stats.bimodality([...repeat(1e100, 10), ...repeat(9e100, 10)])
    expect(huge.coefficient).toBeCloseTo(0.7669172932330826, 12)
    expect(huge.bimodal).toBe(true)
  })

  /** `n` evenly spaced quantiles of a distribution: a sample with its shape and no noise. */
  const quantiles = (n: number, inverse: (u: number) => number) => Array.makeBy(n, (i) => inverse((i + 0.5) / n))

  it("calls a skewed one-humped sample unimodal, though its coefficient passes 5/9", () => {
    // Pareto's (α = 2, 1/√(1 − u)) and the exponential's (−ln(1 − u)) quantiles: one peak at the least value and a
    // long tail. Sarle's b is 0.715 and 0.592, above 5/9, and alone called both bimodal; their densities fall from
    // their one peak, and the tail's last values, far apart, make bumps of a value or two, which do not stand.
    const pareto = Stats.bimodality(quantiles(200, (u) => 1 / Math.sqrt(1 - u)))
    expect(pareto.coefficient).toBeGreaterThan(5 / 9)
    expect(pareto.bimodal).toBe(false)
    const exponential = Stats.bimodality(quantiles(200, (u) => -Math.log(1 - u)))
    expect(exponential.coefficient).toBeGreaterThan(5 / 9)
    expect(exponential.bimodal).toBe(false)
  })

  it("still calls a fast path and a slow one bimodal, however unequal", () => {
    // Ninety values at 10..14 and ten at 50..52, as a cache's hits and misses take: a tenth of the sample in a second
    // mode far from the first. Its excess kurtosis is positive, so a test of negative kurtosis would miss it.
    const mixed = Stats.bimodality([
      ...Array.makeBy(90, (i) => 10 + (i % 5)),
      ...Array.makeBy(10, (i) => 50 + (i % 3))
    ])
    expect(mixed.coefficient).toBeGreaterThan(5 / 9)
    expect(mixed.bimodal).toBe(true)
  })
})

describe("changePoints", () => {
  /** A fixed noise in [−0.5, 0.5): a linear congruential sequence, so the test needs no seed of its own. */
  const noise = (n: number): ReadonlyArray<number> => {
    const out: Array<number> = []
    let x = 12345
    for (let i = 0; i < n; i++) {
      x = (Math.imul(x, 1103515245) + 12345) >>> 0
      out.push(x / 4_294_967_296 - 0.5)
    }
    return out
  }

  it("finds a step in the mean", () => {
    // Without noise the one split worth anything is at 10: it takes the sum of squares from 20·2.5² = 125 to 0.
    expect(Stats.changePoints([...repeat(0, 10), ...repeat(5, 10)])).toEqual([10])
    const steps = Array.map(noise(60), (e, i) => e + (i < 30 ? 10 : 13))
    expect(Stats.changePoints(steps)).toEqual([30])
  })

  it("finds each step by splitting again", () => {
    expect(Stats.changePoints([...repeat(0, 8), ...repeat(4, 8), ...repeat(1, 8)], { minSize: 3 })).toEqual([8, 16])
  })

  it("finds none in noise, under a penalty too high, or in a series too short", () => {
    expect(Stats.changePoints(Array.map(noise(80), (e) => e + 10))).toEqual([])
    expect(Stats.changePoints([...repeat(0, 10), ...repeat(5, 10)], { penalty: 200 })).toEqual([])
    expect(Stats.changePoints([1, 1, 1, 9, 9, 9])).toEqual([])
    expect(Stats.changePoints([1, 1, 1, 9, 9, 9], { minSize: 3 })).toEqual([3])
  })

  it("finds a small step after a large one when the series has no noise", () => {
    // 0, 10 and 11, ten of each. The differences are 0 but for the steps, 10 and 1, so their MAD is 0. Their standard
    // deviation, the steps' own, made σ² 1.73 and the penalty 3·1.73·ln 30 = 17.6, past the step of 1's gain of
    // 10·10/20 = 5. Without the largest tenth of them, the differences have no spread, and every step is found.
    expect(Stats.changePoints([...repeat(0, 10), ...repeat(10, 10), ...repeat(11, 10)])).toEqual([10, 20])
  })

  it("measures a segment about its own mean, so a small step on a large value is found", () => {
    // Noise of ±0.01 on 0, then on 1e8, then on 1e8 + 1. The step of 1 gains 20·20/40 = 10 in its segment, far past
    // the noise's penalty, but the floor against rounding was a ten-billionth of the whole series' sum of squares
    // about its mean, 1.3e17: 1.3e7. A segment's own is about 10, and its floor 1e-9.
    const steps = Array.map(noise(60), (e, i) => 0.02 * e + (i < 20 ? 0 : i < 40 ? 1e8 : 1e8 + 1))
    expect(Stats.changePoints(steps)).toEqual([20, 40])
  })

  it("splits where it gains the most first, and stops at maxChanges", () => {
    // A staircase 0..9, five of each: every step is found. The one split worth the most is the middle, at 25:
    // 25·25/50·(7 − 2)² = 312.5, against 300 at 20 or 30.
    const stairs = Array.makeBy(50, (i) => Math.floor(i / 5))
    expect(Stats.changePoints(stairs, { penalty: 0.1 })).toEqual([5, 10, 15, 20, 25, 30, 35, 40, 45])
    expect(Stats.changePoints(stairs, { penalty: 0.1, maxChanges: 1 })).toEqual([25])
    expect(Stats.changePoints(stairs, { penalty: 0.1, maxChanges: 0 })).toEqual([])
    // By default no more than 32: forty steps of five find 32 of their 39.
    expect(Stats.changePoints(Array.makeBy(200, (i) => Math.floor(i / 5)), { penalty: 0.1 }).length).toBe(32)
  })
})

describe("compare", () => {
  const base = [10, 10.4, 9.8, 10.1, 10.6, 9.9, 10.2, 10.3, 9.7, 10.05]

  it("calls a run slower when its durations are significantly and substantially longer", () => {
    const c = Stats.compare("draw", base, Array.map(base, (x) => x + 5), { seed: 9 })
    expect(c.verdict).toBe("slower")
    expect(c.cliff).toEqual({ delta: 1, magnitude: "large" })
    expect(c.test.p).toBeLessThan(0.001)
    expect(c.deltaPct).toBeCloseTo((5 / median(base)) * 100, 9)
    expect(c.ci.estimate).toBeCloseTo(5, 9)
    expect(c.bimodal).toEqual({ a: false, b: false })
  })

  it("calls it faster the other way, and the same against itself", () => {
    expect(Stats.compare("draw", base, Array.map(base, (x) => x - 3)).verdict).toBe("faster")
    const same = Stats.compare("draw", base, base)
    expect([same.verdict, same.test.p, same.cliff.delta, same.deltaPct]).toEqual(["same", 1, 0, 0])
  })

  it("signs its test as every other measure: positive when b took longer", () => {
    // Every value of b beats every value of a: b's U is 10·10 = 100, and z = (100 − 50 − 0.5)/√(100·21/12) = 3.742.
    // The test was mannWhitney(a, b): U 0, z −3.742, against deltaPct, cliff and ci all positive.
    const c = Stats.compare("draw", base, Array.map(base, (x) => x + 5), { seed: 9 })
    expect(c.test.u).toBe(100)
    expect(c.test.z).toBeCloseTo(49.5 / Math.sqrt(175), 9)
    expect([c.deltaPct > 0, c.cliff.delta > 0, c.ci.estimate > 0]).toEqual([true, true, true])
  })

  it("measures a change from a median of 0 by the means, and one from nothing but zeros as past any ratio", () => {
    // Six 0s and four 1s have median 0 and mean 0.4; ten 5s are 1150% more. Both read 0%, sorted among the unchanged.
    const fromMean = Stats.compare("draw", [...repeat(0, 6), ...repeat(1, 4)], repeat(5, 10))
    expect(fromMean.deltaPct).toBeCloseTo(1150, 9)
    expect(fromMean.verdict).toBe("slower")
    const fromNothing = Stats.compare("draw", repeat(0, 10), repeat(5, 10))
    expect(fromNothing.deltaPct).toBe(Stats.NO_BASE_PCT)
    expect(Stats.compare("draw", repeat(5, 10), repeat(0, 10)).deltaPct).toBe(-100)
    expect(Stats.compare("draw", repeat(0, 10), repeat(0, 10)).deltaPct).toBe(0)
  })
})

const span = (
  name: string,
  id: string,
  start: number,
  ms: number,
  extra?: Partial<Observe.SpanData>
): Observe.SpanData => ({
  name,
  trace: "t",
  id,
  start,
  ms,
  ok: true,
  attrs: {},
  ...extra
})

/** Anomalies as the dev tools' answers encode them: every score must be finite. */
const encodeAnomalies = Schema.encodeUnknownEffect(Schema.Array(Schemas.Anomaly))

const bundleOf = (
  spans: ReadonlyArray<Observe.SpanData>,
  events: ReadonlyArray<readonly [number, Observe.Event]> = [],
  dropped = 0
): Observe.TraceBundle => ({
  version: 1,
  service: "test",
  run: "r",
  started: 0,
  spans,
  entries: Array.map(events, ([at, event], seq) => ({ seq, at, event })),
  dropped
})

describe("compareBundles", () => {
  const timed = (name: string, times: ReadonlyArray<number>) =>
    Array.map(times, (ms, i) => span(name, `${name}${i}`, i * 100, ms))

  it("compares each span name both bundles have enough of, regressions first", () => {
    const a = bundleOf([
      ...timed("draw", [10, 11, 10.5, 10.2, 10.8, 10.1]),
      ...timed("paint", [8, 8.2, 8.1, 7.9, 8.3, 8.05]),
      ...timed("layout", [3, 3.1, 2.9, 3.05, 3.2, 2.95]),
      ...timed("rare", [1, 2])
    ])
    const b = bundleOf([
      ...timed("paint", [4, 4.1, 4.2, 3.9, 4.05, 4.15]),
      ...timed("draw", [20, 21, 20.5, 20.2, 20.8, 20.1]),
      ...timed("layout", [3.02, 3.08, 2.92, 3.04, 3.18, 2.97]),
      ...timed("rare", [1, 2]),
      ...timed("new", [1, 1, 1, 1, 1, 1])
    ])
    const rows = Stats.compareBundles(a, b, { seed: 1 })
    expect(Array.map(rows, (r) => [r.name, r.verdict])).toEqual([
      ["draw", "slower"],
      ["layout", "same"],
      ["paint", "faster"]
    ])
    expect(Array.map(Stats.compareBundles(a, b, { minSamples: 2 }), (r) => r.name)).toContain("rare")
  })
})

describe("anomalies", () => {
  it("triages a bundle's trouble, errors first, each the further past its threshold the higher", () => {
    const fiber = (fiberId: string, op: "start" | "block" | "spin" | "defect", rest: object = {}): Observe.Event => ({
      _tag: "FiberEvent",
      fiber: fiberId,
      op,
      ...rest
    })
    const draws = Array.makeBy(9, (i) => span("draw", `d${i}`, i * 50, 10 + (i % 3)))
    const frames = Array.makeBy(40, (i) => span("frame", `f${i}`, 1000 + i * 20, i < 20 ? 5 : 10))
    const spans = [
      ...draws,
      span("draw", "slow", 500, 100),
      ...frames,
      span("job", "job", 0, 50, { ok: false }),
      span("step", "step", 5, 20, { ok: false, parent: "job" }),
      span("sub", "sub", 6, 5, { parent: "step" })
    ]
    const cache = (op: "hit" | "miss"): Observe.Event => ({ _tag: "CacheOp", cache: "visual", op })
    const slice = (n: number, ms: number, overrun: boolean): Observe.Event => ({
      _tag: "KernelSlice",
      run: "k1",
      slice: n,
      units: 4,
      ms,
      budgetMs: 10,
      per: 4,
      overrun,
      done: n === 2
    })
    const motion = (frame: number, dropped: number): Observe.Event => ({
      _tag: "MotionFrame",
      source: "player",
      frame,
      dtMs: 16,
      budgetMs: 16,
      dropped,
      driftMs: 0
    })
    const events: Array<readonly [number, Observe.Event]> = [
      [0, fiber("#1", "start")],
      [0, fiber("#2", "start")],
      [10, fiber("#1", "block", { on: "fiber:#2" })],
      [11, fiber("#2", "block", { on: "fiber:#1" })],
      [12, fiber("#3", "defect", { exit: "boom" })],
      [13, fiber("#4", "spin", { on: "120ms" })],
      [20, slice(0, 4, false)],
      [21, slice(1, 30, true)],
      [22, slice(2, 5, false)],
      ...Array.map([0, 1, 0, 0], (dropped, i) => [30 + i, motion(i, dropped)] as const),
      [40, {
        _tag: "PoolSample",
        pool: "png",
        op: "acquire",
        idle: 0,
        used: 4,
        acquiring: 1,
        pending: 3,
        max: 4,
        waitMs: 250
      }],
      ...Array.makeBy(20, (i) => [50 + i, cache(i < 10 ? "hit" : "miss")] as const),
      [80, { _tag: "ScopeEvent", scope: "renderer", op: "open" }],
      [90, { _tag: "DetourStep", edge: "a->b", tries: 64, exhausted: true, obstacles: 12 }],
      [91, { _tag: "RuleEval", rule: "dim", target: "n1", property: "opacity", outcome: "unhonored" }],
      [92, { _tag: "RuleEval", rule: "dim", target: "n2", property: "opacity", outcome: "unhonored" }],
      [3080, { _tag: "LogLine", level: "Info", message: "done" }]
    ]
    const found = Stats.anomalies(bundleOf(spans, events, 5))
    const kinds = (kind: Stats.Anomaly["kind"]) => Array.filter(found, (a) => a.kind === kind)

    // Scores go down the list, each severity in its own hundred.
    const scores = Array.map(found, (a) => a.score)
    expect(scores).toEqual(Array.reverse(Array.sort(scores, Number.Order)))
    for (const a of found) {
      const base = { error: 200, warning: 100, info: 0 }[a.severity]
      expect(a.score >= base && a.score < base + 100).toBe(true)
    }
    // The deadlock (a cycle of two: 200 + 100·2/3) leads, then the failure's origin with one failed span above it.
    expect(found[0]).toMatchObject({ kind: "deadlock", severity: "error", message: "deadlock: #1 -> #2 -> #1" })
    expect(found[0]?.score).toBeCloseTo(266.667, 3)
    expect(found[1]).toMatchObject({ kind: "failed-span", span: "step", score: 250 })
    expect(kinds("defect")).toEqual([
      { kind: "defect", severity: "error", message: "fiber #3 died and no one joined it: boom", score: 200 }
    ])
    expect(Array.map(kinds("slow-span"), (a) => a.span)).toEqual(["slow"])
    // The worst slice took 30 ms of a 10 ms budget: 2 budgets over, 100 + 100·2/3.
    expect(Array.map(kinds("kernel-overrun"), (a) => [a.seq, a.score])).toEqual([[7, 166.667], [undefined, 100]])
    // One frame dropped of four drawn: a fifth of the frames, odds of 1/4: 100 + 100·0.25/1.25 = 120.
    expect(Array.map(kinds("dropped-frames"), (a) => a.score)).toEqual([120])
    expect(kinds("pool-wait")).toMatchObject([{ severity: "warning", score: 160 }])
    // Every hit in the first half, every miss in the second: a fall of 1, five times the least, so 100 + 100·4/5.
    expect(kinds("cache-collapse")).toMatchObject([{ severity: "warning", score: 180, seq: 24 }])
    // Opened at 80, the recording ended at 3080: 3 s open.
    expect(kinds("open-scope")).toMatchObject([{ severity: "warning", score: 175 }])
    expect(kinds("change-point")).toMatchObject([{ severity: "warning", span: "f20", score: 150 }])
    expect(kinds("bimodal")).toMatchObject([{ severity: "info" }])
    expect(kinds("exhausted-detour")).toMatchObject([{ severity: "warning", score: 100 }])
    expect(kinds("unhonored-rule")).toMatchObject([{ severity: "warning", score: 150 }])
    expect(kinds("dropped-events")).toMatchObject([{ severity: "warning" }])
  })

  it("finds nothing in a quiet bundle", () => {
    expect(Stats.anomalies(bundleOf(Array.makeBy(10, (i) => span("draw", `d${i}`, i * 20, 10))))).toEqual([])
  })

  it.effect("scores a bundle that kept no event, only dropped them, and encodes it", () =>
    Effect.gen(function*() {
      // Five dropped and none kept: the odds were 5/0, the score NaN, and the answer's encoding (Schema.Finite) died.
      // Scored by the number dropped, 5: 100 + 100·5/6.
      const found = Stats.anomalies(bundleOf([], [], 5))
      expect(found).toEqual([{
        kind: "dropped-events",
        severity: "warning",
        message: "the recorder dropped 5 event(s) (100%): the bundle is incomplete",
        score: 183.333
      }])
      expect(yield* encodeAnomalies(found)).toEqual(found)
    }))

  it.effect("keeps a score below the next severity's base however far past its threshold", () =>
    Effect.gen(function*() {
      // A slice of 1e300 ms against a budget of 1e-300 ms is infinitely over: 100 + 100·∞/(1 + ∞) was NaN.
      const slice: Observe.Event = {
        _tag: "KernelSlice",
        run: "k",
        slice: 0,
        units: 1,
        ms: 1e300,
        budgetMs: 1e-300,
        per: 1,
        overrun: true,
        done: true
      }
      const found = Stats.anomalies(bundleOf([], [[0, slice]]))
      expect(Array.map(found, (a) => [a.kind, a.score])).toEqual([["kernel-overrun", 199.999]])
      expect(yield* encodeAnomalies(found)).toEqual(found)
    }))

  it("reports a span name's mean rising from 0", () => {
    // Twenty spans of 0 ms, then twenty of 5: the change point is the 21st. A shift from 0 is no ratio, and was
    // dropped as 0; it is past every ratio, the most a warning scores.
    const spans = Array.makeBy(40, (i) => span("tick", `t${i}`, i * 10, i < 20 ? 0 : 5))
    const shifted = Array.filter(Stats.anomalies(bundleOf(spans)), (a) => a.kind === "change-point")
    expect(shifted).toEqual([{
      kind: "change-point",
      severity: "warning",
      message: "tick: mean moved from 0 ms to 5 ms at its span 21 of 40",
      span: "t20",
      score: 199.999
    }])
  })

  it("finds the origin of failures whose spans' parents make a cycle", () => {
    // a's parent is b and b's is a, both failed: each had a failed child, so neither was an origin and the failure
    // went unreported. The cycle is cut at a (the walk from a comes back to it): a is the root, b the origin, one
    // failed span above it. A failed span that names itself as its parent was its own failed child.
    const cycle = Stats.anomalies(bundleOf([
      span("a", "a", 0, 10, { ok: false, parent: "b" }),
      span("b", "b", 0, 10, { ok: false, parent: "a" })
    ]))
    expect(cycle).toEqual([{
      kind: "failed-span",
      severity: "error",
      message: "b failed, and 1 span(s) above it failed with it",
      span: "b",
      score: 250
    }])
    const itself = Stats.anomalies(bundleOf([span("s", "s", 0, 10, { ok: false, parent: "s" })]))
    expect(itself).toEqual([{ kind: "failed-span", severity: "error", message: "s failed", span: "s", score: 200 }])
  })
})
