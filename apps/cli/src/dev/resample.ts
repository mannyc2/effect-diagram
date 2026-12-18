/**
 * The bootstrap's machinery (`./stats.ts`): a seeded generator of indices, a resample drawn with it, and a quantile's
 * resamples drawn in linear time, read off the counts of the places drawn rather than sorted.
 *
 * Every function here is pure and deterministic, given the generator's seed.
 */
import * as Array from "effect/Array"
import * as Order from "effect/Order"

/**
 * A seeded generator of indices: one below a bound (`index`), or a whole resample's at once (`count`), the same
 * indices in the same order as calls of `index` would draw.
 */
export interface Generator {
  readonly index: (bound: number) => number
  /** Draws `counts.length` indices below `counts.length` and counts each, `counts[index]`; `counts` is zeroed first. */
  readonly count: (counts: Uint32Array) => void
}

/** 2³², which scales a 32-bit draw into [0, 1). */
const SPAN = 4_294_967_296

/**
 * A seeded generator of indices below a bound: xoshiro128** (Blackman and Vigna), its state drawn from a Weyl sequence
 * through MurmurHash3's finalizer (SplitMix's way of seeding). An index is the top of a 32-bit draw scaled to the
 * bound, biased by under bound/2³², which is nothing for a sample's size. `count` keeps the state in locals while it
 * draws a resample, which is what makes a quantile's bootstrap fast.
 */
export const generator = (seed: number): Generator => {
  let weyl = seed >>> 0
  const split = (): number => {
    weyl = (weyl + 0x9e3779b9) >>> 0
    const a = Math.imul(weyl ^ (weyl >>> 16), 0x85ebca6b)
    const b = Math.imul(a ^ (a >>> 13), 0xc2b2ae35)
    return (b ^ (b >>> 16)) >>> 0
  }
  const state = new Int32Array([split(), split(), split(), split()])
  const index = (bound: number): number => {
    const s1 = state[1] ?? 0
    const x = Math.imul(s1, 5)
    const result = Math.imul((x << 7) | (x >>> 25), 9) >>> 0
    const s2 = (state[2] ?? 0) ^ (state[0] ?? 0)
    const s3 = (state[3] ?? 0) ^ s1
    state[1] = s1 ^ s2
    state[0] = (state[0] ?? 0) ^ s3
    state[2] = s2 ^ (s1 << 9)
    state[3] = (s3 << 11) | (s3 >>> 21)
    return Math.floor((result / SPAN) * bound)
  }
  const count = (counts: Uint32Array): void => {
    const n = counts.length
    let s0 = state[0] ?? 0
    let s1 = state[1] ?? 0
    let s2 = state[2] ?? 0
    let s3 = state[3] ?? 0
    counts.fill(0)
    for (let i = 0; i < n; i++) {
      const x = Math.imul(s1, 5)
      const result = Math.imul((x << 7) | (x >>> 25), 9) >>> 0
      const t = s1 << 9
      s2 ^= s0
      s3 ^= s1
      s1 ^= s2
      s0 ^= s3
      s2 ^= t
      s3 = (s3 << 11) | (s3 >>> 21)
      // An index below n < 2³¹: `| 0` is `Math.floor` here, and the product is exact (under 2⁵³), as in `index`.
      const drawn = ((result / SPAN) * n) | 0
      counts[drawn] = (counts[drawn] ?? 0) + 1
    }
    state[0] = s0
    state[1] = s1
    state[2] = s2
    state[3] = s3
  }
  return { index, count }
}

/** A resample of `xs`: as many values, each drawn from `xs` with replacement. */
export const resample = (xs: ReadonlyArray<number>, draw: Generator): Array<number> => {
  const out: Array<number> = []
  for (let i = 0; i < xs.length; i++) out.push(xs[draw.index(xs.length)] ?? 0)
  return out
}

/**
 * A sample ready to be resampled for a quantile: its values ascending, the index in the sample of each of them, and a
 * count for each index, which each resample fills anew.
 */
interface Ranked {
  readonly sorted: Float64Array
  readonly order: Uint32Array
  readonly counts: Uint32Array
}

const rankedOf = (xs: ReadonlyArray<number>): Ranked => {
  const order = Array.sort(Array.map(xs, (_, i) => i), Order.mapInput(Order.Number, (i: number) => xs[i] ?? 0))
  return {
    sorted: Float64Array.from(order, (i) => xs[i] ?? 0),
    order: Uint32Array.from(order),
    counts: new Uint32Array(xs.length)
  }
}

/**
 * The `q` quantile of a resample: the same draws `resample` makes, in the same order, and the same value `quantileOf`
 * gives of the resample sorted, in linear time. Each draw counts the index drawn, and the two order statistics the
 * quantile lies between are read off the counts taken in the values' order.
 */
const resampledQuantile = (sample: Ranked, q: number, draw: Generator): number => {
  const { counts, order, sorted } = sample
  const n = sorted.length
  draw.count(counts)
  const h = (n - 1) * q
  const below = Math.floor(h)
  let seen = 0
  let at = 0
  for (; at < n; at++) {
    seen += counts[order[at] ?? 0] ?? 0
    if (seen > below) break
  }
  const lo = sorted[at] ?? 0
  if (h === below || seen > below + 1) return lo
  let next = at + 1
  while (next < n && counts[order[next] ?? 0] === 0) next++
  const hi = sorted[next] ?? lo
  return lo === hi ? lo : lo + (h - below) * (hi - lo)
}

/**
 * A quantile's resampler: each call draws a resample of `xs` with `draw`, as `resample` does (the same indices, in the
 * same order), and gives its `q` quantile, interpolated as the dev tools' summaries are (Hyndman and Fan's type 7), the
 * same value as of the resample sorted. `xs` is ranked once, and every call reuses the one array of counts.
 */
export const quantileResampler = (xs: ReadonlyArray<number>, q: number, draw: Generator): () => number => {
  const sample = rankedOf(xs)
  return () => resampledQuantile(sample, q, draw)
}
