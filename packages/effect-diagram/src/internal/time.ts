/**
 * Calendar steps for time scales, on plain epoch milliseconds in UTC (Duration costs 45-235x plain arithmetic in
 * hot loops, r5): floors and offsets by unit, every step between two times, d3's ladder of round steps, and d3's
 * multi-scale tick labels, d3's time-format directives, and weeks that start on any day (gantt's `weekday`).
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

/** A UTC time's calendar fields, by Howard Hinnant's civil-from-days (plain arithmetic, no Date). */
export const fields = (t: number) => {
  const days = Math.floor(t / DAY)
  const ms = t - days * DAY
  const z = days + 719_468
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
    ms: ms % SECOND,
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
/** The start of the week holding `t`, weeks starting on `weekStart` (0 is Sunday, d3's default). */
const weekFloor = (t: number, weekStart = 0) => dayStart(t) - ((fields(t).wd - weekStart + 7) % 7) * DAY

export const offset = (t: number, unit: Unit, n: number): number => {
  const f = fields(t)
  if (unit === "month") return utc(f.y, f.mo + n, f.d, f.h, f.mi, f.s, f.ms)
  if (unit === "year") return utc(f.y + n, f.mo, f.d, f.h, f.mi, f.s, f.ms)
  return t + n * APPROX[unit]
}

export const floor = (t: number, unit: Unit, weekStart = 0): number => {
  const f = fields(t)
  switch (unit) {
    case "millisecond":
      return t
    case "second":
      return t - f.ms
    case "minute":
      return t - f.ms - f.s * SECOND
    case "hour":
      return t - f.ms - f.s * SECOND - f.mi * MINUTE
    case "day":
      return dayStart(t)
    case "week":
      return weekFloor(t, weekStart)
    case "month":
      return utc(f.y, f.mo, 1)
    case "year":
      return utc(f.y, 0, 1)
  }
}

/** Whether a time on the unit's grid falls on a multiple of `step` (d3's `every`). */
const kept = (t: number, unit: Unit, step: number, weekStart: number): boolean => {
  const f = fields(t)
  const at: Record<Unit, number> = {
    millisecond: t,
    second: f.s,
    minute: f.mi,
    hour: f.h,
    day: f.d - 1,
    week: Math.round((t - weekFloor(0, weekStart)) / WEEK),
    month: f.mo,
    year: f.y
  }
  return step <= 1 || at[unit] % step === 0
}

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

/** Every `step` units from `from` to `to`, on the unit's grid; undefined past `limit` times. */
export const every = (
  from: number,
  to: number,
  unit: Unit,
  step: number,
  weekStart = 0,
  limit = 1000
): Array<number> | undefined => {
  if (!(to >= from) || (to - from) / (APPROX[unit] * Math.max(1, step)) > limit) return undefined
  const out: Array<number> = []
  let t = floor(from, unit, weekStart)
  if (unit === "year" && step > 1) t = utc(Math.floor(fields(t).y / step) * step, 0, 1)
  const by = unit === "year" ? step : 1
  for (let guard = 0; t <= to && guard < limit * Math.max(1, step) + 2; guard++) {
    if (t >= from && kept(t, unit, step, weekStart)) out.push(t)
    t = offset(t, unit, by)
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
  const raw = span / Math.max(1, count)
  const power = Math.pow(10, Math.floor(Math.log10(raw)))
  const error = raw / power
  return power * (error >= Math.sqrt(50) ? 10 : error >= Math.sqrt(10) ? 5 : error >= Math.sqrt(2) ? 2 : 1)
}

/** The ladder's step nearest to `count` steps over the interval. */
export const autoStep = (from: number, to: number, count: number): { readonly unit: Unit; readonly step: number } => {
  const target = Math.abs(to - from) / Math.max(1, count)
  const size = (r: readonly [Unit, number] | undefined) => (r === undefined ? Infinity : APPROX[r[0]] * r[1])
  const i = LADDER.findIndex((r) => size(r) > target)
  if (i < 0) return { unit: "year", step: Math.max(1, niceStep((to - from) / (365 * DAY), count)) }
  if (i === 0) return { unit: "millisecond", step: Math.max(1, niceStep(to - from, count)) }
  const [lo, hi] = [LADDER[i - 1] ?? LADDER[0], LADDER[i]]
  const [unit, step] = target / size(lo) < size(hi) / target ? lo ?? ["second", 1] : hi ?? ["second", 1]
  return { unit, step }
}

const two = (v: number) => String(v).padStart(2, "0")

/** d3's multi-scale label: the coarsest unit the time is not a whole multiple of. */
export const multiFormat = (t: number): string => {
  const f = fields(t)
  const month = MONTHS[f.mo] ?? ""
  const day = WEEKDAYS[f.wd] ?? ""
  if (floor(t, "second") < t) return `.${String(f.ms).padStart(3, "0")}`
  if (floor(t, "minute") < t) return `:${two(f.s)}`
  if (floor(t, "hour") < t) return `${two(f.h % 12 || 12)}:${two(f.mi)}`
  if (floor(t, "day") < t) return `${two(f.h % 12 || 12)} ${f.h >= 12 ? "PM" : "AM"}`
  if (floor(t, "month") < t) return `${(floor(t, "week") < t ? day : month).slice(0, 3)} ${two(f.d)}`
  return floor(t, "year") < t ? month : String(f.y).padStart(4, "0")
}

const pad = (value: number, width: number, fill: string): string => {
  const digits = String(Math.abs(value))
  return (value < 0 ? "-" : "") + (digits.length < width ? fill.repeat(width - digits.length) + digits : digits)
}

/** The ISO week of `t` and the year it belongs to (weeks start on Monday; week 1 holds the year's first Thursday). */
export const isoWeek = (t: number): { readonly year: number; readonly week: number } => {
  const thursday = dayStart(t) + (3 - ((fields(t).wd + 6) % 7)) * DAY
  const year = fields(thursday).y
  return { year, week: 1 + Math.floor((thursday - utc(year, 0, 1)) / WEEK) }
}

type Fields = ReturnType<typeof fields>

// dprint-ignore: d3's directives, one a line
const directive = (c: string, p: string | undefined, t: number, f: Fields): string | undefined => {
  const n = (v: number, width: number) => pad(v, width, p ?? (c === "e" ? " " : "0"))
  const week = (start: number) => Math.round((weekFloor(t, start) - weekFloor(utc(f.y, 0, 1) - 1, start)) / WEEK)
  switch (c) {
    case "a": return WEEKDAYS[f.wd]?.slice(0, 3)
    case "A": return WEEKDAYS[f.wd]
    case "b": return MONTHS[f.mo]?.slice(0, 3)
    case "B": return MONTHS[f.mo]
    case "c": return `${format("%x")(t)}, ${format("%X")(t)}`
    case "d": return n(f.d, 2)
    case "e": return n(f.d, 2)
    case "f": return n(f.ms * 1000, 6)
    case "g": return n(isoWeek(t).year % 100, 2)
    case "G": return n(isoWeek(t).year % 10000, 4)
    case "H": return n(f.h, 2)
    case "I": return n(f.h % 12 || 12, 2)
    case "j": return n(1 + Math.floor((dayStart(t) - utc(f.y, 0, 1)) / DAY), 3)
    case "L": return n(f.ms, 3)
    case "m": return n(f.mo + 1, 2)
    case "M": return n(f.mi, 2)
    case "p": return f.h >= 12 ? "PM" : "AM"
    case "q": return String(1 + Math.floor(f.mo / 3))
    case "Q": return String(t)
    case "s": return String(Math.floor(t / 1000))
    case "S": return n(f.s, 2)
    case "u": return String(f.wd === 0 ? 7 : f.wd)
    case "U": return n(week(0), 2)
    case "V": return n(isoWeek(t).week, 2)
    case "w": return String(f.wd)
    case "W": return n(week(1), 2)
    case "x": return format("%-m/%-d/%Y")(t)
    case "X": return format("%-I:%M:%S %p")(t)
    case "y": return n(f.y % 100, 2)
    case "Y": return n(f.y % 10000, 4)
    case "Z": return "+0000"
    case "%": return "%"
    default: return undefined
  }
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
    out += directive(next, p, t, f) ?? next
  }
  return out
}
