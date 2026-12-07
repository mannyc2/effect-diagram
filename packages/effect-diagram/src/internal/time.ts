/**
 * Calendar steps for time scales, on plain epoch milliseconds in UTC (Duration costs 45-235x plain arithmetic in
 * hot loops, r5): floors and offsets by unit, every step between two times, d3's ladder of round steps, d3's
 * multi-scale tick labels, and d3's time-format directives (gantt's `axisFormat`).
 */
export const SECOND = 1000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
export const WEEK = 7 * DAY

export type Unit = "millisecond" | "second" | "minute" | "hour" | "day" | "week" | "month" | "year"

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
]
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

const APPROX: Readonly<Record<Unit, number>> = {
  millisecond: 1,
  second: SECOND,
  minute: MINUTE,
  hour: HOUR,
  day: DAY,
  week: WEEK,
  month: 30 * DAY,
  year: 365 * DAY
}

/** A UTC time's calendar fields, by Howard Hinnant's civil-from-days (plain arithmetic, no Date). */
export const fields = (t: number) => {
  const days = Math.floor(t / DAY)
  const [ms, z] = [t - days * DAY, days + 719_468]
  const era = Math.floor(z / 146_097)
  const doe = z - era * 146_097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365)
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const mo = mp < 10 ? mp + 2 : mp - 10
  return {
    y: yoe + era * 400 + (mo <= 1 ? 1 : 0),
    mo,
    d: doy - Math.floor((153 * mp + 2) / 5) + 1,
    h: Math.floor(ms / HOUR),
    mi: Math.floor((ms % HOUR) / MINUTE),
    s: Math.floor((ms % MINUTE) / SECOND),
    ms: Math.floor(ms % SECOND),
    wd: ((days % 7) + 11) % 7
  }
}

/** The UTC time of calendar fields; months and days past their end roll over, as `Date.UTC`'s do. */
export const utc = (y: number, mo: number, d = 1, h = 0, mi = 0, s = 0, ms = 0): number => {
  const m = (((mo % 12) + 12) % 12) + 1
  const year = y + Math.floor(mo / 12) - (m <= 2 ? 1 : 0)
  const era = Math.floor(year / 400)
  const yoe = year - era * 400
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + Math.floor((153 * ((m + 9) % 12) + 2) / 5) + d -
    1
  return (era * 146_097 + doe - 719_468) * DAY + h * HOUR + mi * MINUTE + s * SECOND + ms
}

const dayStart = (t: number) => Math.floor(t / DAY) * DAY
const weekStart = (t: number, start = 0) => dayStart(t) - ((fields(t).wd - start + 7) % 7) * DAY

export const offset = (t: number, unit: Unit, n: number): number => {
  if (unit !== "month" && unit !== "year") return t + n * APPROX[unit]
  const f = fields(t)
  return utc(f.y + (unit === "year" ? n : 0), f.mo + (unit === "month" ? n : 0), f.d, f.h, f.mi, f.s, f.ms)
}

export const floor = (t: number, unit: Unit): number => {
  if (unit === "week") return weekStart(t)
  if (unit === "month" || unit === "year") {
    const f = fields(t)
    return utc(f.y, unit === "month" ? f.mo : 0, 1)
  }
  const u = APPROX[unit]
  return Math.floor(t / u) * u
}

/** Whether a time on the unit's grid falls on a multiple of `step` (d3's `every`). */
const kept = (t: number, unit: Unit, step: number): boolean => {
  if (step <= 1) return true
  const f = fields(t)
  const at: Record<Unit, number> = {
    millisecond: t,
    second: f.s,
    minute: f.mi,
    hour: f.h,
    day: f.d - 1,
    week: Math.round((t - weekStart(0)) / WEEK),
    month: f.mo,
    year: f.y
  }
  return at[unit] % step === 0
}

const startOfEvery = (from: number, unit: Unit, s: number): number => {
  const t = floor(from, unit)
  if (unit === "year" && s > 1) return utc(Math.floor(fields(t).y / s) * s, 0, 1)
  return unit === "millisecond" && s > 1 ? Math.floor(from / s) * s : t
}

/** Every `step` units from `from` to `to`, on the unit's grid; undefined past `limit` times. */
export const every = (from: number, to: number, unit: Unit, step: number, limit = 1000): Array<number> | undefined => {
  if (![from, to, step].every(Number.isFinite) || !(to >= from) || !(step > 0)) return undefined
  const s = Math.max(1, step)
  if ((to - from) / (APPROX[unit] * s) > limit) return undefined
  const out: Array<number> = []
  let t = startOfEvery(from, unit, s)
  const direct = unit === "year" || unit === "millisecond"
  const [by, cap] = [direct ? s : 1, limit * (direct ? 1 : s) + 2]
  for (let guard = 0; t <= to && guard < cap; guard++) {
    if (t >= from && (direct || kept(t, unit, s))) out.push(t)
    const next = offset(t, unit, by)
    if (next <= t) break
    t = next
  }
  return out
}

// dprint-ignore: d3's ladder, a row per unit
const LADDER: ReadonlyArray<readonly [Unit, number]> = [
  ["second", 1], ["second", 5], ["second", 15], ["second", 30],
  ["minute", 1], ["minute", 5], ["minute", 15], ["minute", 30],
  ["hour", 1], ["hour", 3], ["hour", 6], ["hour", 12],
  ["day", 1], ["day", 2], ["week", 1], ["month", 1], ["month", 3], ["year", 1]
]

/** A round step (1, 2 or 5 times a power of ten) for about `count` steps over `span`: d3's thresholds. */
export const niceStep = (span: number, count: number): number => {
  if (!(span > 0) || !Number.isFinite(span)) return 0
  const raw = span / Math.max(1, count)
  const power = Math.pow(10, Math.floor(Math.log10(raw)))
  const error = raw / power
  return power * (error >= Math.sqrt(50) ? 10 : error >= Math.sqrt(10) ? 5 : error >= Math.sqrt(2) ? 2 : 1)
}

/** The ladder's step nearest to `count` steps over the interval. */
export const autoStep = (from: number, to: number, count: number): { readonly unit: Unit; readonly step: number } => {
  const span = Math.abs(to - from)
  const target = span / Math.max(1, count)
  const size = (r: readonly [Unit, number] | undefined) => (r === undefined ? Infinity : APPROX[r[0]] * r[1])
  const i = LADDER.findIndex((r) => size(r) > target)
  if (i < 0) return { unit: "year", step: Math.max(1, niceStep(span / (365 * DAY), count)) }
  if (i === 0) return { unit: "millisecond", step: Math.max(1, niceStep(span, count)) }
  const [lo, hi] = [LADDER[i - 1] ?? LADDER[0], LADDER[i]]
  const [unit, step] = target / size(lo) < size(hi) / target ? lo ?? ["second", 1] : hi ?? ["second", 1]
  return { unit, step }
}

const pad = (value: number, width: number, fill: string): string => {
  const digits = String(Math.abs(value))
  return (value < 0 ? "-" : "") + (digits.length < width ? fill.repeat(width - digits.length) + digits : digits)
}
const two = (v: number) => pad(v, 2, "0")

/** d3's multi-scale label: the coarsest unit the time is not a whole multiple of. */
export const multiFormat = (t: number): string => {
  const f = fields(t)
  const month = MONTHS[f.mo] ?? ""
  if (floor(t, "second") < t) return `.${pad(f.ms, 3, "0")}`
  if (floor(t, "minute") < t) return `:${two(f.s)}`
  if (floor(t, "hour") < t) return `${two(f.h % 12 || 12)}:${two(f.mi)}`
  if (floor(t, "day") < t) return `${two(f.h % 12 || 12)} ${f.h >= 12 ? "PM" : "AM"}`
  if (floor(t, "month") < t) {
    return `${floor(t, "week") < t ? WEEKDAYS[f.wd]?.slice(0, 3) : month.slice(0, 3)} ${two(f.d)}`
  }
  return floor(t, "year") < t ? month : pad(f.y, 4, "0")
}

const isoWeek = (t: number) => {
  const thursday = dayStart(t) + (3 - ((fields(t).wd + 6) % 7)) * DAY
  const year = fields(thursday).y
  return { year, week: 1 + Math.floor((thursday - utc(year, 0, 1)) / WEEK) }
}

type Fields = ReturnType<typeof fields>
type Pad = (v: number, width: number) => string
const weekNum = (t: number, y: number, start: number) =>
  Math.round((weekStart(t, start) - weekStart(utc(y, 0, 1) - 1, start)) / WEEK)

// dprint-ignore: d3's directives table
const DIRECTIVES: Readonly<Record<string, (t: number, f: Fields, n: Pad) => string | undefined>> = {
  a: (_, f) => WEEKDAYS[f.wd]?.slice(0, 3), A: (_, f) => WEEKDAYS[f.wd],
  b: (_, f) => MONTHS[f.mo]?.slice(0, 3), B: (_, f) => MONTHS[f.mo],
  c: (t) => `${format("%x")(t)}, ${format("%X")(t)}`,
  d: (_, f, n) => n(f.d, 2), e: (_, f, n) => n(f.d, 2), f: (_, f, n) => n(f.ms * 1000, 6),
  g: (t, _, n) => n(isoWeek(t).year % 100, 2), G: (t, _, n) => n(isoWeek(t).year % 10000, 4),
  H: (_, f, n) => n(f.h, 2), I: (_, f, n) => n(f.h % 12 || 12, 2),
  j: (t, f, n) => n(1 + Math.floor((dayStart(t) - utc(f.y, 0, 1)) / DAY), 3),
  L: (_, f, n) => n(f.ms, 3), m: (_, f, n) => n(f.mo + 1, 2), M: (_, f, n) => n(f.mi, 2),
  p: (_, f) => (f.h >= 12 ? "PM" : "AM"), q: (_, f) => String(1 + Math.floor(f.mo / 3)),
  Q: (t) => String(t), s: (t) => String(Math.floor(t / 1000)), S: (_, f, n) => n(f.s, 2),
  u: (_, f) => String(f.wd === 0 ? 7 : f.wd), U: (t, f, n) => n(weekNum(t, f.y, 0), 2),
  V: (t, _, n) => n(isoWeek(t).week, 2), w: (_, f) => String(f.wd), W: (t, f, n) => n(weekNum(t, f.y, 1), 2),
  x: (t) => format("%-m/%-d/%Y")(t), X: (t) => format("%-I:%M:%S %p")(t),
  y: (_, f, n) => n(f.y % 100, 2), Y: (_, f, n) => n(f.y % 10000, 4),
  Z: () => "+0000", "%": () => "%"
}

/** A d3 `utcFormat` formatter: `%Y-%m-%d`, `%b %d`, pad modifiers `-`, `_` and `0`; unknown letters print as written. */
export const format = (spec: string) => (t: number): string => {
  if (!Number.isFinite(t)) return ""
  const f = fields(t)
  let out = ""
  for (let i = 0; i < spec.length; i++) {
    const c = spec[i] ?? ""
    if (c !== "%" || i + 1 >= spec.length) {
      out += c
      continue
    }
    let next = spec[++i] ?? ""
    let p: string | undefined
    if (next === "-" || next === "_" || next === "0") {
      p = next === "-" ? "" : next === "_" ? " " : "0"
      next = spec[++i] ?? ""
    }
    const fn = DIRECTIVES[next]
    out += fn?.(t, f, (v, w) => pad(v, w, p ?? (next === "e" ? " " : "0"))) ?? next
  }
  return out
}
