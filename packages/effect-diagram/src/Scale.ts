/**
 * Scales map data to positions for charts, gantt and timelines. Times are plain numbers (epoch ms): Duration costs
 * 45-235x plain arithmetic in hot loops (r5). Automatic ticks are at most ten round steps (d3's and Mermaid's
 * count), and a narrower room takes a coarser step first. Generated labels are not the author's words, so that loses
 * no word, but it is still reported as `thinned-ticks` at severity info: nothing is silent. Ticks the author gave
 * (listed values, bands, points, an interval) that drop report `thinned-ticks` too.
 *
 * @since 1.0.0
 */
import * as Time from "./internal/time.ts"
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

const numbers = (domain: ReadonlyArray<number | string>): readonly [number, number] => {
  let [lo, hi] = [Infinity, -Infinity]
  for (const v of domain) {
    const n = typeof v === "number" ? v : Number(v)
    if (Number.isFinite(n)) [lo, hi] = [Math.min(lo, n), Math.max(hi, n)]
  }
  return lo === Infinity ? [0, 1] : [lo, hi]
}

/** Rounds the extent out to the step its ticks take (time scales to their calendar unit). */
const nice = (kind: Kind, d0: number, d1: number): readonly [number, number] => {
  if (kind === "time") {
    const { step, unit } = Time.autoStep(d0, d1, TICKS)
    const up = Time.floor(d1, unit)
    return [Time.floor(d0, unit), up < d1 ? Time.offset(up, unit, unit === "year" ? step : 1) : up]
  }
  if (kind !== "linear") return [d0, d1]
  const step = Time.niceStep(d1 - d0, TICKS)
  return [Math.floor(d0 / step) * step, Math.ceil(d1 / step) * step]
}

export const make = (options: {
  readonly kind: Kind
  readonly domain: ReadonlyArray<number | string>
  readonly range: readonly [number, number]
  readonly nice?: boolean | undefined
  readonly padding?: number | undefined
}): Scale => {
  const { kind, range } = options
  const [r0, r1] = range
  const padding = options.padding ?? 0
  if (kind === "band" || kind === "point") {
    const n = options.domain.length
    const index = new Map(options.domain.map((d, i) => [String(d), i] as const))
    const step = (r1 - r0) / Math.max(1, kind === "band" ? n + padding : n - 1 + 2 * padding)
    const start = r0 + step * padding
    const bandwidth = kind === "band" ? step * (1 - padding) : 0
    return { kind, domain: options.domain, range, bandwidth, map: (v) => start + (index.get(String(v)) ?? NaN) * step }
  }
  const [lo, hi] = numbers(options.domain)
  const [d0, d1] = options.nice === true && hi > lo ? nice(kind, lo, hi) : [lo, hi]
  const mid = (r0 + r1) / 2
  if (kind === "log") {
    const [l0, l1] = [Math.log10(Math.max(d0, Number.MIN_VALUE)), Math.log10(Math.max(d1, Number.MIN_VALUE))]
    return {
      kind,
      domain: [d0, d1],
      range,
      bandwidth: 0,
      map: (v) => (l1 === l0 ? mid : r0 + ((Math.log10(Number(v)) - l0) / (l1 - l0)) * (r1 - r0))
    }
  }
  return {
    kind,
    domain: [d0, d1],
    range,
    bandwidth: 0,
    map: (v) => (d1 === d0 ? mid : r0 + ((Number(v) - d0) / (d1 - d0)) * (r1 - r0))
  }
}

export interface Tick {
  readonly value: number | string
  readonly label: string
}

/** The gap kept between two neighbouring tick labels, in px. */
const LABEL_GAP = 8
/** At most this many automatic ticks: d3's default count, and so Mermaid's. */
const TICKS = 10

/** Whether middle-anchored labels at their positions leave `LABEL_GAP` between neighbours. */
const clear = (scale: Scale, ticks: ReadonlyArray<Tick>, width: (label: string) => number): boolean => {
  for (let i = 1; i < ticks.length; i++) {
    const [a, b] = [ticks[i - 1], ticks[i]]
    if (a === undefined || b === undefined) continue
    if (Math.abs(scale.map(b.value) - scale.map(a.value)) < (width(a.label) + width(b.label)) / 2 + LABEL_GAP) {
      return false
    }
  }
  return true
}

const thinned = (all: number, kept: ReadonlyArray<Tick>, how: string): Problem.Problem => ({
  code: "thinned-ticks",
  severity: "info",
  at: "",
  message: `${all - kept.length} of ${all} axis labels left out to fit; ${how}`,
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
    if (k === 1 && clear(scale, kept, width)) return { ticks: kept, problems: [] }
    if (k > 1 && (clear(scale, kept, width) || kept.length === 1)) {
      return { ticks: kept, problems: [thinned(ticks.length, kept, `every ${k}th is kept`)] }
    }
  }
  return { ticks, problems: [] }
}

/** Round values for about `count` ticks, at most `TICKS` (every kth when a log or calendar step gives more). */
const values = (scale: Scale, d0: number, d1: number, count: number): Array<number> => {
  const out: Array<number> = []
  if (scale.kind === "time") {
    const { step, unit } = Time.autoStep(d0, d1, count)
    out.push(...(Time.every(d0, d1, unit, step) ?? []))
  } else if (scale.kind === "log") {
    const [p0, p1] = [
      Math.floor(Math.log10(Math.max(d0, Number.MIN_VALUE))),
      Math.ceil(Math.log10(Math.max(d1, Number.MIN_VALUE)))
    ]
    for (let p = p0; p <= p1; p++) if (10 ** p >= d0 && 10 ** p <= d1) out.push(10 ** p)
  } else {
    const step = Time.niceStep(d1 - d0, count)
    for (let v = Math.ceil(d0 / step) * step; v <= d1 + step * 1e-9; v += step) out.push(Math.round(v / step) * step)
  }
  const k = Math.ceil(out.length / TICKS)
  return k > 1 ? out.filter((_, i) => i % k === 0) : out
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
  const format = options.format
  if (scale.kind === "band" || scale.kind === "point") {
    const all = scale.domain.map((v) => ({
      value: v,
      label: format === undefined || typeof v !== "number" ? String(v) : format(v)
    }))
    return thin(scale, all, options.width)
  }
  const [d0, d1] = numbers(scale.domain)
  const fmt = format ?? (scale.kind === "time" ? Time.multiFormat : (v: number) => String(Math.round(v * 1e6) / 1e6))
  const label = (vs: ReadonlyArray<number>) => vs.map((v) => ({ value: v, label: fmt(v) }))
  // The steps a wide room takes; a narrower room takes a coarser step first, then every kth.
  const full = values(scale, d0, d1, TICKS).length
  const sample = Math.max(options.width(fmt(d0)), options.width(fmt(d1)), 1)
  let count = Math.max(1, Math.min(TICKS, Math.floor(options.room / (sample + LABEL_GAP))))
  let last: Array<Tick> = []
  for (let attempt = 0; attempt < 8; attempt++) {
    last = label(values(scale, d0, d1, count))
    if (clear(scale, last, options.width)) {
      return { ticks: last, problems: last.length < full ? [thinned(full, last, "a coarser step is taken")] : [] }
    }
    if (count === 1) break
    count = Math.max(1, Math.floor(count * 0.7))
  }
  const out = thin(scale, last, options.width)
  return out.problems.length > 0 || last.length >= full
    ? out
    : { ticks: out.ticks, problems: [thinned(full, out.ticks, "a coarser step is taken")] }
}
