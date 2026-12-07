/**
 * Scales map data to positions for charts, gantt and timelines. Times are plain numbers (epoch ms): Duration costs
 * 45-235x plain arithmetic in hot loops (r5). Automatic ticks are at most ten round steps (d3's and Mermaid's
 * count), and a narrower room takes a coarser step first. Thinning is reported as `thinned-ticks` (severity info).
 *
 * @since 1.0.0
 */
import * as Time from "./internal/kits/time.ts"
import { problem } from "./internal/model/problem.ts"
import type * as Problem from "./Problem.ts"

export type Kind = "linear" | "log" | "time" | "band" | "point"

export interface Scale {
  readonly kind: Kind
  readonly domain: ReadonlyArray<number | string>
  readonly range: readonly [number, number]
  readonly map: (value: number | string) => number
  /** For band scales: the width of one band. */
  readonly bandwidth: number
}

const [LABEL_GAP, TICKS] = [8, 10]

const toNum = (v: number | string): number => (typeof v === "number" ? v : v.trim() === "" ? NaN : Number(v))
const logStart = (lo: number, hi: number): number => (lo > 0 ? lo : hi > 1 ? 1 : hi > 0 ? hi / 10 : 1)

const numbers = (domain: ReadonlyArray<number | string>): readonly [number, number] => {
  let [lo, hi, first, last] = [Infinity, -Infinity, NaN, NaN]
  for (const v of domain) {
    const n = toNum(v)
    if (!Number.isFinite(n)) continue
    if (Number.isNaN(first)) first = n
    last = n
    ;[lo, hi] = [Math.min(lo, n), Math.max(hi, n)]
  }
  return lo === Infinity ? [0, 1] : first > last ? [hi, lo] : [lo, hi]
}

const nice = (kind: Kind, d0: number, d1: number): readonly [number, number] => {
  const [lo, hi] = d0 <= d1 ? [d0, d1] : [d1, d0]
  let out: readonly [number, number] = [lo, hi]
  if (kind === "time") {
    const { step, unit } = Time.autoStep(lo, hi, TICKS)
    const up = Time.floor(hi, unit)
    out = [Time.floor(lo, unit), up < hi ? Time.offset(up, unit, unit === "year" ? step : 1) : up]
  } else if (kind === "linear") {
    const step = Time.niceStep(hi - lo, TICKS)
    if (step > 0) out = [Math.floor(lo / step) * step, Math.ceil(hi / step) * step]
  }
  return d0 <= d1 ? out : [out[1], out[0]]
}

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
    const pad = Number.isFinite(padding) ? Math.min(Math.max(padding, 0), 1 - 1e-9) : 0
    const uniq: Array<number | string> = []
    const index = new Map<string, number>()
    for (const d of domain) {
      const k = String(d)
      if (!index.has(k)) {
        index.set(k, uniq.length)
        uniq.push(d)
      }
    }
    const n = uniq.length
    if (kind === "band") {
      const step = Math.abs(r1 - r0) / Math.max(1, n + pad)
      const [start, signed, bandwidth] = r1 < r0
        ? [r0 - step, -step, step * (1 - pad)]
        : [r0 + step * pad, step, step * (1 - pad)]
      return { kind, domain: uniq, range, bandwidth, map: (v) => start + (index.get(String(v)) ?? NaN) * signed }
    }
    const step = (r1 - r0) / Math.max(1, n - 1 + 2 * pad)
    const start = n === 1 ? (r0 + r1) / 2 : r0 + step * pad
    return { kind, domain: uniq, range, bandwidth: 0, map: (v) => start + (index.get(String(v)) ?? NaN) * step }
  }
  const [lo, hi] = numbers(domain)
  const [d0, d1] = options.nice === true && lo !== hi ? nice(kind, lo, hi) : [lo, hi]
  const [minD, maxD] = d0 <= d1 ? [d0, d1] : [d1, d0]
  const lmin = logStart(minD, maxD)
  const xform = kind === "log"
    ? (x: number) => (Number.isNaN(x) ? NaN : Math.log10(minD <= 0 ? Math.max(x, lmin) : x > 0 ? x : lmin))
    : (x: number) => x
  const [a, b, mid] = [xform(d0), xform(d1), (r0 + r1) / 2]
  return {
    kind,
    domain: [d0, d1],
    range,
    bandwidth: 0,
    map: (v) => {
      const x = toNum(v)
      return b === a ? (Number.isNaN(x) ? NaN : mid) : r0 + ((xform(x) - a) / (b - a)) * (r1 - r0)
    }
  }
}

export interface Tick {
  readonly value: number | string
  readonly label: string
}

const clear = (scale: Scale, ticks: ReadonlyArray<Tick>, width: (label: string) => number): boolean => {
  for (let i = 1; i < ticks.length; i++) {
    const [a, b] = [ticks[i - 1], ticks[i]]
    if (a === undefined || b === undefined) continue
    const gap = Math.abs(scale.map(b.value) - scale.map(a.value))
    if (!(gap >= (width(a.label) + width(b.label)) / 2 + LABEL_GAP)) return false
  }
  return true
}

const ordinal = (k: number): string => {
  const m = k % 100
  return `${k}${m >= 11 && m <= 13 ? "th" : k % 10 === 1 ? "st" : k % 10 === 2 ? "nd" : k % 10 === 3 ? "rd" : "th"}`
}

const thinned = (all: number, kept: ReadonlyArray<Tick>, how: string): Problem.Problem =>
  problem("thinned-ticks", "", `${all - kept.length} of ${all} axis labels left out to fit; ${how}`, {
    expected: all,
    related: kept.map((t) => t.label)
  })

/** Every kth tick, the smallest k whose labels clear each other; `thinned-ticks` (severity info) when k > 1. Plain. */
export const thin = (
  scale: Scale,
  ticks: ReadonlyArray<Tick>,
  width: (label: string) => number
): { readonly ticks: ReadonlyArray<Tick>; readonly problems: ReadonlyArray<Problem.Problem> } => {
  for (let k = 1; k <= ticks.length; k++) {
    const kept = ticks.filter((_, i) => i % k === 0)
    if (clear(scale, kept, width) || (k > 1 && kept.length === 1)) {
      return { ticks: kept, problems: k > 1 ? [thinned(ticks.length, kept, `every ${ordinal(k)} is kept`)] : [] }
    }
  }
  return { ticks, problems: [] }
}

const logValues = (lo: number, hi: number): Array<number> => {
  if (hi <= 0) return []
  const start = logStart(lo, hi)
  const [p0, p1] = [Math.floor(Math.log10(start)), Math.ceil(Math.log10(hi))]
  const out: Array<number> = []
  for (let p = p0; p <= p1; p++) {
    const val = 10 ** p
    if (val >= start && val <= hi) out.push(val)
  }
  if (out.length >= 2) return out
  out.length = 0
  for (let p = p0; p <= p1; p++) {
    const base = 10 ** p
    for (let m = 1; m <= 9; m++) {
      const val = m * base
      if (val >= start * (1 - 1e-12) && val <= hi * (1 + 1e-12) && (out.at(-1) ?? -Infinity) < val) out.push(val)
    }
  }
  return out
}

const linearValues = (lo: number, hi: number, count: number): Array<number> => {
  const step = Time.niceStep(hi - lo, count)
  if (!(step > 0) || !Number.isFinite(step)) return [lo]
  const eps = step * 1e-9
  const [i0, i1] = [Math.ceil(lo / step), Math.floor((hi + eps) / step)]
  const [out, maxSteps] = [new Array<number>(), Math.min(i1 - i0, 1000)]
  let prev = -Infinity
  for (let i = 0; i <= maxSteps; i++) {
    const val = (i0 + i) * step
    if (val > prev && val >= lo - eps && val <= hi + eps) out.push((prev = val) === 0 ? 0 : val)
  }
  return out
}

const values = (scale: Scale, d0: number, d1: number, count: number): Array<number> => {
  const [lo, hi] = d0 <= d1 ? [d0, d1] : [d1, d0]
  if (lo === hi) return Number.isFinite(lo) && (scale.kind !== "log" || lo > 0) ? [lo] : []
  const out = scale.kind === "time"
    ? Time.every(lo, hi, ...(({ unit, step }) => [unit, step] as const)(Time.autoStep(lo, hi, count))) ?? []
    : scale.kind === "log"
    ? logValues(lo, hi)
    : linearValues(lo, hi, count)
  const k = Math.ceil(out.length / TICKS)
  const kept = k > 1 ? out.filter((_, i) => i % k === 0) : out
  return d0 <= d1 ? kept : kept.reverse()
}

/** Tick values and labels that fit `room` px with labels measured by `width`; thinning is reported. Plain. */
export const ticks = (
  scale: Scale,
  options: {
    readonly room: number
    readonly width: (label: string) => number
    readonly format?: (value: number) => string
  }
): { readonly ticks: ReadonlyArray<Tick>; readonly problems: ReadonlyArray<Problem.Problem> } => {
  const { format, room, width } = options
  if (scale.kind === "band" || scale.kind === "point") {
    return thin(
      scale,
      scale.domain.map((v) => ({
        value: v,
        label: format === undefined || typeof v !== "number" ? String(v) : format(v)
      })),
      width
    )
  }
  const [d0, d1] = numbers(scale.domain)
  const fmt = format ?? (scale.kind === "time" ? Time.multiFormat : (v: number) => String(Math.round(v * 1e6) / 1e6))
  const full = values(scale, d0, d1, TICKS).length
  const sample = Math.max(width(fmt(d0)), width(fmt(d1)), 1)
  const safeRoom = Number.isFinite(room) ? Math.max(0, room) : 0
  let count = Math.max(1, Math.min(TICKS, Math.floor(safeRoom / (sample + LABEL_GAP))))
  let last: Array<Tick> = []
  for (let attempt = 0; attempt < 8; attempt++) {
    last = values(scale, d0, d1, count).map((value) => ({ value, label: fmt(value) }))
    if (clear(scale, last, width)) {
      return { ticks: last, problems: last.length < full ? [thinned(full, last, "a coarser step is taken")] : [] }
    }
    if (count === 1) break
    count = Math.max(1, Math.floor(count * 0.7))
  }
  const out = thin(scale, last, width)
  if (last.length < full && out.ticks.length < full) {
    return { ticks: out.ticks, problems: [thinned(full, out.ticks, "a coarser step is taken")] }
  }
  return out
}
