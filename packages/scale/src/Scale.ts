/**
 * Scales map data to positions for charts, gantt and timelines. Times are plain numbers (epoch ms, see `Time`).
 * Automatic ticks are at most ten round steps (d3's and Mermaid's count), and a narrower room takes a coarser step
 * first. Thinning is reported as `thinned-ticks` (severity info).
 *
 * @since 1.0.0
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import { dual, pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Time from "./Time.ts"

export type Kind = "linear" | "log" | "time" | "band" | "point"

export interface Scale {
  readonly kind: Kind
  readonly domain: ReadonlyArray<number | string>
  readonly range: readonly [number, number]
  readonly map: (value: number | string) => number
  /** For band scales: the width of one band. */
  readonly bandwidth: number
}

const LABEL_GAP = 8
const TICKS = 10

const toNum = (
  v: number | string
): number => (typeof v === "number" ? v : Option.getOrElse(Number.parse(v), () => NaN))
const logStart = (lo: number, hi: number): number => (lo > 0 ? lo : hi > 1 ? 1 : hi > 0 ? hi / 10 : 1)

/** The integers from `a` to `b`; none when `b` is less (where `Array.range` gives `[a]`). */
const upTo = (a: number, b: number): ReadonlyArray<number> => (b < a ? [] : Array.range(a, b))

/** The domain's finite numbers as `[lo, hi]`, turned round when the first comes after the last; `[0, 1]` without any. */
const numbers = (domain: ReadonlyArray<number | string>): readonly [number, number] => {
  const finite = Array.filter(Array.map(domain, toNum), globalThis.Number.isFinite)
  if (!Array.isReadonlyArrayNonEmpty(finite)) return [0, 1]
  const lo = Array.min(finite, Order.Number)
  const hi = Array.max(finite, Order.Number)
  return Array.headNonEmpty(finite) > Array.lastNonEmpty(finite) ? [hi, lo] : [lo, hi]
}

const niceTime = (lo: number, hi: number): readonly [number, number] => {
  const { step, unit } = Time.autoStep(lo, hi, TICKS)
  const up = Time.floor(hi, unit)
  return [Time.floor(lo, unit), up < hi ? Time.offset(up, unit, unit === "year" ? step : 1) : up]
}

const niceLinear = (lo: number, hi: number): readonly [number, number] => {
  const step = Time.niceStep(hi - lo, TICKS)
  return step > 0 ? [Math.floor(lo / step) * step, Math.ceil(hi / step) * step] : [lo, hi]
}

/** The domain widened to round steps at both ends, in its own direction. */
const nice = (kind: Kind, d0: number, d1: number): readonly [number, number] => {
  const [lo, hi] = d0 <= d1 ? [d0, d1] : [d1, d0]
  const out = kind === "time" ? niceTime(lo, hi) : kind === "linear" ? niceLinear(lo, hi) : [lo, hi] as const
  return d0 <= d1 ? out : [out[1], out[0]]
}

/** The domain's values without repeats (compared as text), each at its first place. */
const distinct = (domain: ReadonlyArray<number | string>): ReadonlyMap<string, number | string> =>
  Array.reduce(domain, new Map<string, number | string>(), (seen, d) => (seen.has(`${d}`) ? seen : seen.set(`${d}`, d)))

export const make = (options: {
  readonly kind: Kind
  readonly domain: ReadonlyArray<number | string>
  readonly range: readonly [number, number]
  readonly nice?: boolean | undefined
  readonly padding?: number | undefined
}): Scale => {
  const { domain, kind, padding = 0, range } = options
  const [r0, r1] = range
  if (kind === "band" || kind === "point") {
    const pad = globalThis.Number.isFinite(padding) ? Number.clamp(padding, { minimum: 0, maximum: 1 - 1e-9 }) : 0
    const firsts = distinct(domain)
    const uniq = Array.fromIterable(firsts.values())
    const index = new Map(Array.map(Array.fromIterable(firsts.keys()), (k, i) => [k, i] as const))
    const n = uniq.length
    if (kind === "band") {
      const step = Math.abs(r1 - r0) / Math.max(1, n + pad)
      const [start, signed, bandwidth] = r1 < r0
        ? [r0 - step, -step, step * (1 - pad)]
        : [r0 + step * pad, step, step * (1 - pad)]
      return { kind, domain: uniq, range, bandwidth, map: (v) => start + (index.get(`${v}`) ?? NaN) * signed }
    }
    const step = (r1 - r0) / Math.max(1, n - 1 + 2 * pad)
    const start = n === 1 ? (r0 + r1) / 2 : r0 + step * pad
    return { kind, domain: uniq, range, bandwidth: 0, map: (v) => start + (index.get(`${v}`) ?? NaN) * step }
  }
  const [lo, hi] = numbers(domain)
  const [d0, d1] = options.nice === true && lo !== hi ? nice(kind, lo, hi) : [lo, hi]
  const [minD, maxD] = d0 <= d1 ? [d0, d1] : [d1, d0]
  const lmin = logStart(minD, maxD)
  const xform = kind === "log"
    ? (x: number) => (globalThis.Number.isNaN(x) ? NaN : Math.log10(minD <= 0 ? Math.max(x, lmin) : x > 0 ? x : lmin))
    : (x: number) => x
  const a = xform(d0)
  const b = xform(d1)
  const mid = (r0 + r1) / 2
  return {
    kind,
    domain: [d0, d1],
    range,
    bandwidth: 0,
    map: (v) => {
      const x = toNum(v)
      return b === a ? (globalThis.Number.isNaN(x) ? NaN : mid) : r0 + ((xform(x) - a) / (b - a)) * (r1 - r0)
    }
  }
}

export interface Tick {
  readonly value: number | string
  readonly label: string
}

/** Whether each label clears the next by `LABEL_GAP` at the scale's positions. */
const clear = (scale: Scale, ticks: ReadonlyArray<Tick>, width: (label: string) => number): boolean =>
  Array.every(
    Array.zip(ticks, Array.drop(ticks, 1)),
    ([a, b]) => Math.abs(scale.map(b.value) - scale.map(a.value)) >= (width(a.label) + width(b.label)) / 2 + LABEL_GAP
  )

const ordinal = (k: number): string => {
  const m = k % 100
  return `${k}${
    Number.between(m, { minimum: 11, maximum: 13 })
      ? "th"
      : k % 10 === 1
      ? "st"
      : k % 10 === 2
      ? "nd"
      : k % 10 === 3
      ? "rd"
      : "th"
  }`
}

const thinned = (all: number, kept: ReadonlyArray<Tick>, how: string): Problem.Problem =>
  Problem.make("thinned-ticks", "", `${all - kept.length} of ${all} axis labels left out to fit; ${how}`, {
    expected: all,
    related: Array.map(kept, (t) => t.label)
  })

/** Every kth tick, the smallest k whose labels clear each other; `thinned-ticks` (severity info) when k > 1. Plain. */
export const thin: {
  (ticks: ReadonlyArray<Tick>, width: (label: string) => number): (scale: Scale) => Ticked
  (scale: Scale, ticks: ReadonlyArray<Tick>, width: (label: string) => number): Ticked
} = /*#__PURE__*/ dual(3, (scale: Scale, ticks: ReadonlyArray<Tick>, width: (label: string) => number): Ticked =>
  pipe(
    upTo(1, Math.max(1, ticks.length)),
    Array.findFirst((k) => {
      const kept = Array.filter(ticks, (_, i) => i % k === 0)
      return clear(scale, kept, width) || (k > 1 && kept.length === 1) ? Option.some({ k, kept }) : Option.none()
    }),
    Option.match({
      onNone: () => ({ ticks, problems: [] }),
      onSome: ({ k, kept }) => ({
        ticks: kept,
        problems: k > 1 ? [thinned(ticks.length, kept, `every ${ordinal(k)} is kept`)] : []
      })
    })
  ))

/** Ticks with the problems of fitting them. */
export interface Ticked {
  readonly ticks: ReadonlyArray<Tick>
  /** `thinned-ticks` when some were left out. */
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** The powers of ten in range; with fewer than two, each one to nine times each power, within a hair of the ends. */
const logValues = (lo: number, hi: number): ReadonlyArray<number> => {
  if (hi <= 0) return []
  const start = logStart(lo, hi)
  const powers = upTo(Math.floor(Math.log10(start)), Math.ceil(Math.log10(hi)))
  const decades = Array.filter(
    Array.map(powers, (p) => 10 ** p),
    (v) => Number.between(v, { minimum: start, maximum: hi })
  )
  if (decades.length >= 2) return decades
  const all = Array.flatMap(powers, (p) => Array.map(upTo(1, 9), (m) => m * 10 ** p))
  return Array.filter(all, (v) => Number.between(v, { minimum: start * (1 - 1e-12), maximum: hi * (1 + 1e-12) }))
}

/** Round steps from `lo` to `hi`, a thousand and one at most, each larger than the last; `-0` is `0`. */
const linearValues = (lo: number, hi: number, count: number): ReadonlyArray<number> => {
  const step = Time.niceStep(hi - lo, count)
  if (!(step > 0) || !globalThis.Number.isFinite(step)) return [lo]
  const eps = step * 1e-9
  const i0 = Math.ceil(lo / step)
  const i1 = Math.floor((hi + eps) / step)
  const all = Array.map(upTo(0, Math.min(i1 - i0, 1000)), (i) => (i0 + i) * step)
  const kept = Array.filter(
    all,
    (v, i) => Number.between(v, { minimum: lo - eps, maximum: hi + eps }) && (i === 0 || (all[i - 1] ?? -Infinity) < v)
  )
  return Array.map(kept, (v) => (v === 0 ? 0 : v))
}

const timeValues = (lo: number, hi: number, count: number): ReadonlyArray<number> => {
  const { step, unit } = Time.autoStep(lo, hi, count)
  return Option.getOrElse(Time.every(lo, hi, unit, step), Array.empty)
}

const values = (scale: Scale, d0: number, d1: number, count: number): ReadonlyArray<number> => {
  const [lo, hi] = d0 <= d1 ? [d0, d1] : [d1, d0]
  if (lo === hi) return globalThis.Number.isFinite(lo) && (scale.kind !== "log" || lo > 0) ? [lo] : []
  const all = scale.kind === "time"
    ? timeValues(lo, hi, count)
    : scale.kind === "log"
    ? logValues(lo, hi)
    : linearValues(lo, hi, count)
  const k = Math.ceil(all.length / TICKS)
  const kept = k > 1 ? Array.filter(all, (_, i) => i % k === 0) : all
  return d0 <= d1 ? kept : Array.reverse(kept)
}

const COARSER = "a coarser step is taken"

/** Tick values and labels that fit `room` px with labels measured by `width`; thinning is reported. Plain. */
export const ticks: {
  (options: TicksOptions): (scale: Scale) => Ticked
  (scale: Scale, options: TicksOptions): Ticked
} = /*#__PURE__*/ dual(2, (scale: Scale, options: TicksOptions): Ticked => {
  const { format, room, width } = options
  if (scale.kind === "band" || scale.kind === "point") {
    const label = (v: number | string) => (format === undefined || typeof v !== "number" ? `${v}` : format(v))
    return thin(scale, Array.map(scale.domain, (v) => ({ value: v, label: label(v) })), width)
  }
  const [d0, d1] = numbers(scale.domain)
  const fmt = format ?? (scale.kind === "time" ? Time.multiFormat : (v: number) => `${Number.round(v, 6)}`)
  const full = values(scale, d0, d1, TICKS).length
  const sample = Math.max(width(fmt(d0)), width(fmt(d1)), 1)
  const safeRoom = globalThis.Number.isFinite(room) ? Math.max(0, room) : 0
  /** Ticks at about `count` steps; while their labels collide, seven tenths as many, eight tries in all, then thinned. */
  const fit = (count: number, tries: number): Ticked => {
    const last = Array.map(values(scale, d0, d1, count), (value) => ({ value, label: fmt(value) }))
    if (clear(scale, last, width)) {
      return { ticks: last, problems: last.length < full ? [thinned(full, last, COARSER)] : [] }
    }
    if (count > 1 && tries < 7) return fit(Math.max(1, Math.floor(count * 0.7)), tries + 1)
    const out = thin(scale, last, width)
    return last.length < full && out.ticks.length < full
      ? { ticks: out.ticks, problems: [thinned(full, out.ticks, COARSER)] }
      : out
  }
  return fit(Number.clamp(Math.floor(safeRoom / (sample + LABEL_GAP)), { minimum: 1, maximum: TICKS }), 0)
})

/** What `ticks` fits labels into. */
export interface TicksOptions {
  /** The axis's length in px. */
  readonly room: number
  /** A label's width in px. */
  readonly width: (label: string) => number
  /** A value as its label; the scale's own format unless given. */
  readonly format?: (value: number) => string
}
