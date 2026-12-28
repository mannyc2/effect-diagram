/**
 * Calendar arithmetic on epoch milliseconds in UTC, for time scales and timelines: a time's calendar fields and back,
 * floors and offsets by unit, every step between two times, d3's ladder of round steps, d3's multi-scale tick labels,
 * and d3's `utcFormat` directives (gantt's `axisFormat`).
 *
 * Times go in and come out as plain numbers, which scales map and models keep; the calendar itself is `DateTime`'s.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as DateTime from "effect/DateTime"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"

/** A second in milliseconds. */
export const SECOND = 1000
/** A minute in milliseconds. */
export const MINUTE = 60 * SECOND
/** An hour in milliseconds. */
export const HOUR = 60 * MINUTE
/** A day in milliseconds: UTC has no daylight saving, so every day is this long. */
export const DAY = 24 * HOUR
/** A week in milliseconds. */
export const WEEK = 7 * DAY

/** A calendar unit: what `offset` steps by, and the grid `floor` and `every` keep to. */
export type Unit = "millisecond" | "second" | "minute" | "hour" | "day" | "week" | "month" | "year"

/** A step between ticks: `step` units. */
export interface Step {
  /** The calendar unit stepped by. */
  readonly unit: Unit
  /** How many units one step is, a whole number from 1. */
  readonly step: number
}

/** The months' English names, January first, `Fields.month` counting them from 1. */
export const MONTHS: ReadonlyArray<string> = [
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

/** The weekdays' English names, Sunday first, as `Fields.weekDay` counts them. */
export const WEEKDAYS: ReadonlyArray<string> = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
]

/** A UTC time's calendar fields: months from 1, weekdays from 0 (Sunday). */
export type Fields = DateTime.DateTime.PartsWithWeekday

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

const EPOCH = /*#__PURE__*/ DateTime.makeUnsafe(0)

/** A UTC time's calendar fields: the epoch's for one past what a date holds (100,000,000 days either side of 1970). */
export const fields = (t: number): Fields =>
  DateTime.toPartsUtc(Option.getOrElse(DateTime.make(Math.floor(t)), () => EPOCH))

/** The UTC time of calendar fields, months from 0; months and days past their end roll over. NaN past a date's range. */
export const utc = (year: number, mo: number, day = 1, hour = 0, minute = 0, second = 0, millisecond = 0): number =>
  Option.match(DateTime.make({ year, month: mo + 1, day, hour, minute, second, millisecond }), {
    onNone: () => NaN,
    onSome: DateTime.toEpochMillis
  })

/** A time moved along the calendar; one past what a date holds stays where it is. */
const moved = (t: number, by: (at: DateTime.Utc) => DateTime.Utc): number =>
  Option.match(DateTime.make(Math.floor(t)), { onNone: () => t, onSome: (at) => DateTime.toEpochMillis(by(at)) })

/** `n` units after `t`, or before it when `n` is negative: months and years by the calendar, to a month's last day. */
export const offset = (t: number, unit: Unit, n: number): number =>
  unit === "month" || unit === "year"
    ? moved(t, (at) => DateTime.add(at, { [`${unit}s`]: n }))
    : t + n * APPROX[unit]

/** The start of the unit `t` is in: its second, minute, hour or day, its week (from `day`), its month or its year. */
export const floor = (t: number, unit: Unit, day: 0 | 1 = 0): number =>
  moved(t, (at) => DateTime.startOf(at, unit, { weekStartsOn: day }))

const EPOCH_WEEK = /*#__PURE__*/ floor(0, "week")

/** Where a time on a unit's grid stands, in that unit: the count a step of `every` must divide (d3's `every`). */
const POSITION: { readonly [U in Unit]: (t: number, f: Fields) => number } = {
  millisecond: (t) => t,
  second: (_, f) => f.second,
  minute: (_, f) => f.minute,
  hour: (_, f) => f.hour,
  day: (_, f) => f.day - 1,
  week: (t) => Math.round((t - EPOCH_WEEK) / WEEK),
  month: (_, f) => f.month - 1,
  year: (_, f) => f.year
}

/** Whether a time on the unit's grid falls on a multiple of `step`. */
const kept = (t: number, unit: Unit, step: number): boolean => step <= 1 || POSITION[unit](t, fields(t)) % step === 0

const startOfEvery = (from: number, unit: Unit, s: number): number => {
  const t = floor(from, unit)
  if (unit === "year" && s > 1) return utc(Math.floor(fields(t).year / s) * s, 0, 1)
  return unit === "millisecond" && s > 1 ? Math.floor(from / s) * s : t
}

/** The unit's grid from `t` on, `by` units a step, while at most `to`: `cap` times at most, and never a step back. */
const grid = (t: number, to: number, unit: Unit, by: number, cap: number): Array<number> =>
  Array.unfold({ t, n: 0 }, ({ n, t }) => {
    if (!(t <= to) || n >= cap) return Option.none()
    const next = offset(t, unit, by)
    return Option.some([t, { t: next > t ? next : Infinity, n: n + 1 }] as const)
  })

/** Every `step` units from `from` to `to`, on the unit's grid; none when the times would be more than `limit`. */
export const every = (
  from: number,
  to: number,
  unit: Unit,
  step: number,
  limit = 1000
): Option.Option<ReadonlyArray<number>> => {
  if (!Array.every([from, to, step], Number.isFinite) || !(to >= from) || !(step > 0)) return Option.none()
  const s = Math.max(1, step)
  if ((to - from) / (APPROX[unit] * s) > limit) return Option.none()
  const direct = unit === "year" || unit === "millisecond"
  const times = grid(startOfEvery(from, unit, s), to, unit, direct ? s : 1, limit * (direct ? 1 : s) + 2)
  return Option.some(Array.filter(times, (t) => t >= from && (direct || kept(t, unit, s))))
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

const size = ([unit, step]: readonly [Unit, number]): number => APPROX[unit] * step

/** The ladder's step nearest (by ratio) to `count` steps over the interval; below it round milliseconds, above it years. */
export const autoStep = (from: number, to: number, count: number): Step => {
  const span = Math.abs(to - from)
  const target = span / Math.max(1, count)
  return Option.match(Array.findFirstIndex(LADDER, (r) => size(r) > target), {
    onNone: (): Step => ({ unit: "year", step: Math.max(1, niceStep(span / (365 * DAY), count)) }),
    onSome: (i): Step => {
      const lo = LADDER[i - 1]
      const hi = LADDER[i]
      if (lo === undefined || hi === undefined) return { unit: "millisecond", step: Math.max(1, niceStep(span, count)) }
      const [unit, step] = target / size(lo) < size(hi) / target ? lo : hi
      return { unit, step }
    }
  })
}

const pad = (value: number, width: number, fill: string): string =>
  (value < 0 ? "-" : "") + String.padStart(`${Math.abs(value)}`, width, fill)
const two = (v: number) => pad(v, 2, "0")
const short = (name: string | undefined): string => String.slice(name ?? "", 0, 3)

/** d3's multi-scale label: the coarsest unit the time is not a whole multiple of. */
export const multiFormat = (t: number): string => {
  const f = fields(t)
  if (floor(t, "second") < t) return `.${pad(f.millisecond, 3, "0")}`
  if (floor(t, "minute") < t) return `:${two(f.second)}`
  if (floor(t, "hour") < t) return `${two(f.hour % 12 || 12)}:${two(f.minute)}`
  if (floor(t, "day") < t) return `${two(f.hour % 12 || 12)} ${f.hour >= 12 ? "PM" : "AM"}`
  if (floor(t, "month") < t) {
    return `${floor(t, "week") < t ? short(WEEKDAYS[f.weekDay]) : short(MONTHS[f.month - 1])} ${two(f.day)}`
  }
  return floor(t, "year") < t ? MONTHS[f.month - 1] ?? "" : pad(f.year, 4, "0")
}

const isoWeek = (t: number) => {
  const thursday = floor(t, "day") + (3 - ((fields(t).weekDay + 6) % 7)) * DAY
  const year = fields(thursday).year
  return { year, week: 1 + Math.floor((thursday - utc(year, 0, 1)) / WEEK) }
}

type Pad = (v: number, width: number) => string
const weekNum = (t: number, y: number, start: 0 | 1) =>
  Math.round((floor(t, "week", start) - floor(utc(y, 0, 1) - 1, "week", start)) / WEEK)

// dprint-ignore: d3's directives table
const DIRECTIVES: Readonly<Record<string, (t: number, f: Fields, n: Pad) => string | undefined>> = {
  a: (_, f) => short(WEEKDAYS[f.weekDay]), A: (_, f) => WEEKDAYS[f.weekDay],
  b: (_, f) => short(MONTHS[f.month - 1]), B: (_, f) => MONTHS[f.month - 1],
  c: (t) => `${localDate(t)}, ${localTime(t)}`,
  d: (_, f, n) => n(f.day, 2), e: (_, f, n) => n(f.day, 2), f: (_, f, n) => n(f.millisecond * 1000, 6),
  g: (t, _, n) => n(isoWeek(t).year % 100, 2), G: (t, _, n) => n(isoWeek(t).year % 10000, 4),
  H: (_, f, n) => n(f.hour, 2), I: (_, f, n) => n(f.hour % 12 || 12, 2),
  j: (t, f, n) => n(1 + Math.floor((floor(t, "day") - utc(f.year, 0, 1)) / DAY), 3),
  L: (_, f, n) => n(f.millisecond, 3), m: (_, f, n) => n(f.month, 2), M: (_, f, n) => n(f.minute, 2),
  p: (_, f) => (f.hour >= 12 ? "PM" : "AM"), q: (_, f) => `${1 + Math.floor((f.month - 1) / 3)}`,
  Q: (t) => `${t}`, s: (t) => `${Math.floor(t / 1000)}`, S: (_, f, n) => n(f.second, 2),
  u: (_, f) => `${f.weekDay === 0 ? 7 : f.weekDay}`, U: (t, f, n) => n(weekNum(t, f.year, 0), 2),
  V: (t, _, n) => n(isoWeek(t).week, 2), w: (_, f) => `${f.weekDay}`, W: (t, f, n) => n(weekNum(t, f.year, 1), 2),
  x: (t) => localDate(t), X: (t) => localTime(t),
  y: (_, f, n) => n(f.year % 100, 2), Y: (_, f, n) => n(f.year % 10000, 4),
  Z: () => "+0000", "%": () => "%"
}

/** A piece of a format: text as it is, or a directive of a time and its fields. */
type Piece = string | ((t: number, f: Fields) => string)

/** A format's pieces: a directive with a pad modifier (`%-d`), one without (`%Y`), a lone `%` at the end, or text. */
const TOKEN = /%(?:([-_0])(.?)|(.))|%$|[^%]+/gs

const piece = ([whole, mod, modded, bare]: RegExpMatchArray): Piece => {
  const letter = mod === undefined ? bare : modded
  if (letter === undefined) return whole
  const directive = DIRECTIVES[letter]
  if (directive === undefined) return letter
  const fill = mod === undefined ? (letter === "e" ? " " : "0") : mod === "-" ? "" : mod === "_" ? " " : "0"
  return (t, f) => directive(t, f, (v, width) => pad(v, width, fill)) ?? letter
}

/**
 * A d3 `utcFormat` formatter: `%Y-%m-%d`, `%b %d`, the pad modifiers `-`, `_` and `0`; an unknown letter prints as
 * written, without its `%`. The spec is read once, when the formatter is made: make one per spec, not one per time.
 */
export const format = (spec: string): (t: number) => string => {
  const pieces = Array.map(Array.fromIterable(String.matchAll(spec, TOKEN)), piece)
  return (t) => {
    if (!Number.isFinite(t)) return ""
    const f = fields(t)
    return Array.join(Array.map(pieces, (p) => (typeof p === "string" ? p : p(t, f))), "")
  }
}

/** d3's `%x` and `%X` in its default (en-US) locale, made once for the directives that write them. */
const localDate = /*#__PURE__*/ format("%-m/%-d/%Y")
const localTime = /*#__PURE__*/ format("%-I:%M:%S %p")

/** UTC epoch-day index (`0` is 1970-01-01). */
export const dayIndex = (t: number): number => Math.floor(t / DAY)

const wdOfDay = (day: number): number => ((day % 7) + 11) % 7

/** The first whole number from `from` that `holds`, by halving, `to` where none before it does: all after it hold too. */
const firstWhere = (from: number, to: number, holds: (n: number) => boolean): number => {
  let lo = from
  let hi = to
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2)
    if (holds(mid)) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** The index of the first of some sorted numbers that is no less than `target`. */
const lowerBound = (xs: ReadonlyArray<number>, target: number): number =>
  firstWhere(0, xs.length, (i) => (xs[i] ?? 0) >= target)

const hasSorted = (xs: ReadonlyArray<number>, target: number): boolean => {
  if (xs.length === 0) return false
  const i = lowerBound(xs, target)
  return i < xs.length && xs[i] === target
}

const countInRange = (xs: ReadonlyArray<number>, lo: number, hi: number): number =>
  xs.length === 0 || lo > hi ? 0 : lowerBound(xs, hi + 1) - lowerBound(xs, lo)

/** Options for `calendar`: default excluded weekdays (7-bit mask) and specific excluded/included UTC epoch days. */
export interface CalendarOptions {
  /** Excluded weekdays as a 7-bit mask (bit `wd` = `1 << wd`, Sunday = 0 .. Saturday = 6). */
  readonly weekdays?: number | undefined
  /** Specific UTC epoch-day indices (`dayIndex(t)`) to exclude. */
  readonly excluded?: ReadonlyArray<number> | undefined
  /** Specific UTC epoch-day indices (`dayIndex(t)`) to include (overrides `weekdays` and `excluded`). */
  readonly included?: ReadonlyArray<number> | undefined
}

/** Result of advancing an end timestamp past excluded working days (`Calendar.pushEnd`). */
export interface PushedEnd {
  /** The pushed end timestamp in epoch ms. */
  readonly end: number
  /** Where the bar ends before any trailing run of excluded days immediately preceding the last working day. */
  readonly shownEnd: number | undefined
  /** Number of excluded days that pushed the end forward. */
  readonly pushed: number
}

/**
 * A closed-form UTC day-exclusion calendar: weekday bitmask plus sorted epoch-day overrides where includes win over
 * excludes. Supports `O(log K)` membership, range counts, and working-day end pushing independent of span length.
 */
export interface Calendar {
  /** Excluded weekdays as a 7-bit mask (Sunday = bit 0 .. Saturday = bit 6). */
  readonly weekdays: number
  /** Normalized sorted unique epoch-day indices excluded despite their weekday. */
  readonly excluded: ReadonlyArray<number>
  /** Normalized sorted unique epoch-day indices included despite their weekday. */
  readonly included: ReadonlyArray<number>
  /** Whether the UTC day containing `t` (epoch ms) is excluded. */
  readonly isExcluded: (t: number) => boolean
  /** Whether UTC epoch-day `day` (`dayIndex(t)`) is excluded. */
  readonly isExcludedDay: (day: number) => boolean
  /** Count of excluded days in the inclusive epoch-day range `[fromDay, toDay]`. */
  readonly countExcludedDays: (fromDay: number, toDay: number) => number
  /** Count of working (non-excluded) days in `[fromDay, toDay]`. */
  readonly countWorkingDays: (fromDay: number, toDay: number) => number
  /**
   * Advances `end` past excluded days in `(start, end]` day by day: each excluded day pushes `end` by one day, up to
   * `limit` pushes (default `10_000`). Returns `undefined` if more than `limit` days would be pushed.
   */
  readonly pushEnd: (start: number, end: number, limit?: number) => PushedEnd | undefined
}

/** Builds a normalized closed-form `Calendar` from a weekday bitmask and specific excluded/included epoch days. */
export const calendar = (options: CalendarOptions = {}): Calendar => {
  const mask = (options.weekdays ?? 0) & 0x7f
  const inSet = new Set<number>()
  for (const d of options.included ?? []) {
    if (Number.isFinite(d)) inSet.add(Math.floor(d))
  }
  const exSet = new Set<number>()
  for (const d of options.excluded ?? []) {
    if (!Number.isFinite(d)) continue
    const k = Math.floor(d)
    if (!inSet.has(k) && (mask & (1 << wdOfDay(k))) === 0) exSet.add(k)
  }
  const incRaw: Array<number> = []
  for (const d of inSet) {
    if ((mask & (1 << wdOfDay(d))) !== 0) incRaw.push(d)
  }
  const exc = Array.sort([...exSet], Order.Number)
  const inc = Array.sort(incRaw, Order.Number)

  let maskCount = 0
  for (let w = 0; w < 7; w++) if ((mask & (1 << w)) !== 0) maskCount++

  const isExcludedDay = (day: number): boolean =>
    (mask & (1 << wdOfDay(day))) !== 0 ? !hasSorted(inc, day) : hasSorted(exc, day)

  const countExcludedDays = (fromDay: number, toDay: number): number => {
    const len = toDay - fromDay + 1
    if (len <= 0) return 0
    let total = 0
    if (mask !== 0) {
      const weeks = Math.floor(len / 7)
      const rem = len - weeks * 7
      total = weeks * maskCount
      const w0 = wdOfDay(fromDay)
      for (let k = 0; k < rem; k++) {
        if ((mask & (1 << ((w0 + k) % 7))) !== 0) total++
      }
    }
    return total + countInRange(exc, fromDay, toDay) - countInRange(inc, fromDay, toDay)
  }

  const countWorkingDays = (fromDay: number, toDay: number): number => {
    const len = toDay - fromDay + 1
    return len <= 0 ? 0 : len - countExcludedDays(fromDay, toDay)
  }

  const pushEnd = (start: number, end: number, limit = 10_000): PushedEnd | undefined => {
    const n = Math.floor((end - start) / DAY)
    if (n <= 0) return { end, shownEnd: undefined, pushed: 0 }
    const d0 = dayIndex(start)
    const maxM = n + limit
    if (countExcludedDays(d0 + 1, d0 + maxM) > limit) return undefined
    const m = firstWhere(n, maxM, (k) => k - countExcludedDays(d0 + 1, d0 + k) >= n)
    const pushed = m - n
    const finalEnd = end + pushed * DAY
    // How many days in a row right before the last are excluded: one day more would take in a working one.
    const streak = m > 1 && isExcludedDay(d0 + m - 1)
      ? firstWhere(1, Math.min(m - 1, pushed), (r) => countExcludedDays(d0 + m - 1 - r, d0 + m - 1) <= r)
      : 0
    return { end: finalEnd, shownEnd: finalEnd - streak * DAY, pushed }
  }

  return {
    weekdays: mask,
    excluded: exc,
    included: inc,
    isExcluded: (t) => isExcludedDay(dayIndex(t)),
    isExcludedDay,
    countExcludedDays,
    countWorkingDays,
    pushEnd
  }
}
