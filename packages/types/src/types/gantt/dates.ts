/**
 * Gantt dates as Mermaid reads them: dayjs's format tokens (with the customParseFormat, advancedFormat and isoWeek
 * plugins Mermaid loads), strict reading (a text is a date only when writing it back gives the text), durations
 * added as dayjs adds them, and excluded days. UTC, epoch ms, nothing read from the clock. Plain.
 */
import {
  calendar,
  DAY,
  dayIndex,
  fields,
  format as d3,
  HOUR,
  MINUTE,
  MONTHS,
  type PushedEnd,
  SECOND,
  utc,
  WEEKDAYS
} from "@effect-diagram/scale/Time"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as RegExp from "effect/RegExp"
import * as String from "effect/String"
import type { Gantt } from "./model.ts"

export const DURATION = /^(\d+(?:\.\d+)?)(ms|[Mdhmswy])$/

/** A format's tokens, the expression made for each search: it keeps its place in the format (`lastIndex`). */
const tokens = () =>
  /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|Do|DD|D|dddd|ddd|dd|d|HH|H|hh|h|kk|k|mm|m|ss|s|SSS|SS|S|A|a|ZZ|Z|X|x|Q|WW|W|GGGG/g
const DEFAULT = "YYYY-MM-DDTHH:mm:ssZ"
const SUFFIX = ["th", "st", "nd", "rd"]
type Fields = ReturnType<typeof fields>
const p2 = (n: number) => String.padStart(globalThis.String(n), 2, "0")
/** Within the range a JavaScript date holds (100,000,000 days either side of 1970). */
const valid = (t: number) => globalThis.Number.isFinite(t) && Math.abs(t) <= 8.64e15

/** dayjs tokens as d3 directives, each formatter made once: a date is written and read back token by token. */
const D3: Record.ReadonlyRecord<string, (t: number) => string> = /*#__PURE__*/ Record.map(
  // dprint-ignore: the table
  {
    YYYY: "%Y", YY: "%y", MMMM: "%B", MMM: "%b", MM: "%m", M: "%-m", DD: "%d", D: "%-d", dddd: "%A", ddd: "%a", d: "%w",
    HH: "%H", H: "%-H", hh: "%I", h: "%-I", mm: "%M", m: "%-M", ss: "%S", s: "%-S", SSS: "%L", A: "%p", X: "%s", x: "%Q",
    Q: "%q", WW: "%V", W: "%-V", GGGG: "%G", ZZ: "+0000", Z: "+00:00"
  },
  (spec) => d3(spec)
)
const isoYear = /*#__PURE__*/ d3("%G")
// dprint-ignore: the tokens d3 has no directive for
const OWN: Readonly<Record<string, (f: Fields) => string>> = {
  Do: (f) => `${f.d}${SUFFIX[((f.d % 100) - 20) % 10] ?? SUFFIX[f.d % 100] ?? "th"}`,
  dd: (f) => String.slice(WEEKDAYS[f.wd] ?? "", 0, 2), kk: (f) => p2(f.h || 24), k: (f) => globalThis.String(f.h || 24),
  a: (f) => (f.h < 12 ? "am" : "pm"), SS: (f) => p2(Math.floor(f.ms / 10)), S: (f) => globalThis.String(Math.floor(f.ms / 100))
}

/** Writes `t` in a dayjs format; an empty format is dayjs's default. */
export const format = (t: number, template: string): string => {
  if (!valid(t)) return "Invalid Date"
  const f = fields(t)
  // pattern-exception: PAT-04 — each format token written from the date (no Effect form: String.replace takes no replacer function)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  return (template || DEFAULT).replace(tokens(), (token: string, literal: string | undefined) => {
    const write = D3[token]
    return literal ?? (write === undefined ? OWN[token]?.(f) ?? token : write(t))
  })
}

type Read =
  & { y?: number; mo?: number; d?: number; h: number; mi: number; s: number; ms: number; zone: number }
  & { pm?: boolean; stamp?: number; zoned?: boolean; bad?: boolean; wd?: number; q?: number }
  & { isoWeek?: number; isoYear?: number }
const join = (list: ReadonlyArray<string>, cut?: number) =>
  Array.join(Array.map(list, (s) => (cut === undefined ? s : String.slice(s, 0, cut))), "|")
const N = "\\d\\d?"
const N2 = "\\d{2}"
const ZONE = "[+-]\\d\\d:?(?:\\d\\d)?|Z"
const zone = (v: string): number | undefined => {
  if (v === "" || v === "Z") return 0
  const z = /^([+-])(\d\d):?(\d\d)?$/.exec(v)
  if (z === null) return undefined
  const zh = globalThis.Number(z[2])
  const zm = globalThis.Number(z[3] ?? 0)
  return zh <= 23 && zm <= 59 ? (z[1] === "-" ? -1 : 1) * (zh * 60 + zm) : undefined
}
/** Which of `names` the text `v` abbreviates to its first `cut` letters, -1 for none. */
const abbr = (names: ReadonlyArray<string>, cut: number, v: string) =>
  Option.getOrElse(Array.findFirstIndex(names, (n) => String.slice(n, 0, cut) === v), () => -1)
const hour = (r: Read, v: string) => (r.h = globalThis.Number(v))
const kHour = (
  r: Read,
  v: string,
  h = globalThis.Number(v)
) => (!Number.between(h, { minimum: 1, maximum: 24 }) ? (r.bad = true) : (r.h = h === 24 ? 0 : h))
const zoned = (r: Read, v: string, z = zone(v)) => {
  if (z === undefined) {
    r.bad = true
  } else {
    r.zoned = true
    r.zone = z
  }
}
const VAR: ReadonlySet<string> = /*#__PURE__*/ new Set(["M", "D", "H", "h", "k", "m", "s", "W", "X", "x", "Z", "ZZ"])
// dprint-ignore: each token's text, and what it sets (exact prefix-free alternations avoid backtracking ReDoS)
const READ: Readonly<Record<string, readonly [string, (r: Read, v: string) => unknown]>> = {
  YYYY: ["\\d{4}", (r, v) => (r.y = globalThis.Number(v))], YY: [N2, (r, v) => (r.y = globalThis.Number(v) + (globalThis.Number(v) > 68 ? 1900 : 2000))],
  MMMM: [/*#__PURE__*/ join(MONTHS), (r, v) => (r.mo = MONTHS.indexOf(v) + 1)],
  MMM: [/*#__PURE__*/ join(MONTHS, 3), (r, v) => (r.mo = abbr(MONTHS, 3, v) + 1)],
  MM: [N2, (r, v) => (r.mo = globalThis.Number(v))], M: [N, (r, v) => (r.mo = globalThis.Number(v))],
  Do: ["\\d\\d?(?:st|nd|rd|th)", (r, v) => (r.d = globalThis.Number(/\d+/.exec(v)?.[0] ?? 0))],
  DD: [N2, (r, v) => (r.d = globalThis.Number(v))], D: [N, (r, v) => (r.d = globalThis.Number(v))],
  dddd: [/*#__PURE__*/ join(WEEKDAYS), (r, v) => (r.wd = WEEKDAYS.indexOf(v))],
  ddd: [/*#__PURE__*/ join(WEEKDAYS, 3), (r, v) => (r.wd = abbr(WEEKDAYS, 3, v))],
  dd: [/*#__PURE__*/ join(WEEKDAYS, 2), (r, v) => (r.wd = abbr(WEEKDAYS, 2, v))],
  d: ["[0-6]", (r, v) => (r.wd = globalThis.Number(v))],
  HH: [N2, hour], H: [N, hour], hh: [N2, hour], h: [N, hour], kk: [N2, kHour], k: [N, kHour],
  mm: [N2, (r, v) => (r.mi = globalThis.Number(v))], m: [N, (r, v) => (r.mi = globalThis.Number(v))],
  ss: [N2, (r, v) => (r.s = globalThis.Number(v))], s: [N, (r, v) => (r.s = globalThis.Number(v))],
  SSS: ["\\d{3}", (r, v) => (r.ms = globalThis.Number(v))], SS: [N2, (r, v) => (r.ms = globalThis.Number(v) * 10)], S: ["\\d", (r, v) => (r.ms = globalThis.Number(v) * 100)],
  A: ["AM|PM", (r, v) => (r.pm = v === "PM")], a: ["am|pm", (r, v) => (r.pm = v === "pm")],
  Q: ["[1-4]", (r, v) => (r.q = globalThis.Number(v))],
  WW: [N2, (r, v) => (r.isoWeek = globalThis.Number(v))], W: [N, (r, v) => (r.isoWeek = globalThis.Number(v))],
  GGGG: ["\\d{4}", (r, v) => (r.isoYear = globalThis.Number(v))],
  ZZ: [ZONE, zoned], Z: [ZONE, zoned],
  X: ["[+-]?\\d+(?:\\.\\d{1,3})?", (r, v) => (r.stamp = Math.round(globalThis.Number.parseFloat(v) * 1000))],
  x: ["[+-]?\\d+", (r, v) => (r.stamp = globalThis.Number(v))]
}

const isoDate = (year: number, week: number, wd?: number) => {
  const jan4 = utc(year, 0, 4)
  return jan4 - ((fields(jan4).wd + 6) % 7) * DAY + ((week - 1) * 7 + (wd === undefined ? 0 : (wd + 6) % 7)) * DAY
}

/**
 * A format as a pattern: its source, and what each of its groups sets. Undefined for a token dayjs does not read,
 * or more than six number tokens in a row with nothing between them.
 */
const compile = (tpl: string): readonly [string, ReadonlyArray<(r: Read, v: string) => unknown>] | undefined => {
  const sets: Array<(r: Read, v: string) => unknown> = []
  let source = ""
  let last = 0
  let varRun = 0
  for (const m of String.matchAll(tpl, tokens())) {
    const read = READ[m[0]]
    if (m[1] === undefined && read === undefined) return undefined
    const gap = String.slice(tpl, last, m.index)
    varRun = m[1] === undefined && VAR.has(m[0]) ? (gap === "" ? varRun + 1 : 1) : 0
    if (varRun > 6) return undefined
    source += RegExp.escape(gap) + (m[1] === undefined ? `(${read?.[0]})` : RegExp.escape(m[1]))
    if (m[1] === undefined && read !== undefined) sets.push(read[1])
    last = (m.index ?? 0) + m[0].length
  }
  return [source + RegExp.escape(String.slice(tpl, last)), sets]
}

/** The local time read, what the format leaves out taken from `ref` as dayjs takes it from now. */
const localOf = (r: Read, ref: number): number => {
  if (r.stamp !== undefined) return r.stamp + r.zone * MINUTE
  const noCal = r.y === undefined && r.mo === undefined && r.d === undefined
  if (noCal && (r.isoYear !== undefined || r.isoWeek !== undefined)) {
    const day = isoDate(r.isoYear ?? globalThis.Number(isoYear(ref)), r.isoWeek ?? 1, r.wd)
    return day + r.h * HOUR + r.mi * MINUTE + r.s * SECOND + r.ms
  }
  const now = fields(ref)
  const mo = r.mo !== undefined ? r.mo - 1 : r.q !== undefined ? (r.q - 1) * 3 : r.y !== undefined ? 0 : now.mo
  const d = r.d !== undefined
    ? r.d
    : noCal && r.q === undefined
    ? now.d + (r.wd === undefined ? 0 : r.wd - now.wd)
    : 1
  return utc(r.y ?? now.y, mo, d, r.h, r.mi, r.s, r.ms)
}

/**
 * Reads `text` in a dayjs format, strictly. Fields the format leaves out come from `ref` (the chart's today) as
 * dayjs takes them from now: the day and month of `ref` when no year or month is written, else the first.
 */
export const parse = (text: string, template: string, ref: number): number | undefined => {
  const tpl = template || DEFAULT
  const compiled = compile(tpl)
  if (compiled === undefined) return undefined
  const [source, sets] = compiled
  const found = new RegExp.RegExp(`^${source}$`).exec(text)
  if (found === null) return undefined
  const r: Read = { h: 0, mi: 0, s: 0, ms: 0, zone: 0 }
  Array.forEach(sets, (set, i) => set(r, found[i + 1] ?? ""))
  if (r.bad === true) return undefined
  if (r.pm === true && r.h < 12) r.h += 12
  else if (r.pm === false && r.h === 12) r.h = 0
  const local = localOf(r, ref)
  const t = r.stamp ?? local - r.zone * MINUTE
  if (!valid(t) || !valid(local)) return undefined
  const f = fields(local)
  let gi = 0
  // pattern-exception: PAT-04 — each token read back as written, to check the text was a date (no Effect form: String.replace takes no replacer function)
  // oxlint-disable-next-line effecttsgo/prefer-effect-string
  const check = tpl.replace(tokens(), (token: string, literal: string | undefined) => {
    if (literal !== undefined) return literal
    const raw = found[++gi] ?? ""
    if (token === "Z" || token === "ZZ") return raw
    if (token === "X" && Math.round(globalThis.Number.parseFloat(raw) * 1000) === t) return raw
    if (token === "x" && globalThis.Number(raw) === t) return raw
    const write = D3[token]
    return write === undefined ? OWN[token]?.(f) ?? token : write(local)
  })
  return check === text ? t : undefined
}

/**
 * What JavaScript's own reader takes that matters for a start the format does not read (Mermaid falls back to
 * `new Date(text)` there): ISO dates and times, and `YYYY/MM/DD`, in UTC.
 */
export const loose = (text: string): number | undefined => {
  const m = /^(\d{4})([-/])(\d\d?)\2(\d\d?)(?:[T ](\d\d?):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?)?\s*(Z|[+-]\d\d:?\d\d)?$/
    .exec(String.trim(text))
  if (m === null) return undefined
  const z = zone(m[9] ?? "")
  if (z === undefined) return undefined
  const n = (i: number) => globalThis.Number(m[i] ?? 0)
  const y = n(1)
  const mo = n(3)
  const d = n(4)
  const h = n(5)
  const mi = n(6)
  const s = n(7)
  const ms = globalThis.Number(String.padEnd(m[8] ?? "0", 3, "0"))
  const badH = h > 24 || (h === 24 && (mi !== 0 || s !== 0 || ms !== 0))
  if (
    !Number.between(mo, { minimum: 1, maximum: 12 }) || d < 1 || d > fields(utc(y, mo, 0)).d || badH || mi > 59 ||
    s > 59
  ) return undefined
  const t = utc(y, mo - 1, d, h, mi, s, ms) - z * MINUTE
  return valid(t) ? t : undefined
}

const FIXED: Readonly<Record<string, number>> = { ms: 1, s: SECOND, m: MINUTE, h: HOUR }

/** `t` plus a duration, as dayjs adds it: days and weeks rounded to whole days, months and years by the calendar. */
export const add = (t: number, value: number, unit: string): number | undefined => {
  let out: number
  const fixed = FIXED[unit]
  if (fixed !== undefined) out = t + Math.round(value * fixed)
  else if (unit === "d" || unit === "w") out = t + Math.round(value * (unit === "w" ? 7 : 1)) * DAY
  else if (unit === "M" || unit === "y") {
    const f = fields(t)
    const first = fields(
      utc(f.y + (unit === "y" ? Math.round(value) : 0), f.mo + (unit === "M" ? Math.round(value) : 0), 1)
    )
    const days = fields(utc(first.y, first.mo + 1, 0)).d
    out = utc(first.y, first.mo, Math.min(f.d, days), f.h, f.mi, f.s, f.ms)
  } else return undefined
  return valid(out) ? out : undefined
}

const WEEKDAY_INDEX: ReadonlyMap<string, number> = /*#__PURE__*/ new Map(
  /*#__PURE__*/ Array.map(WEEKDAYS, (w, i) => [String.toLowerCase(w), i] as const)
)
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/
const DATE_MONTH_TOKENS: ReadonlySet<string> = /*#__PURE__*/ new Set(["MM", "M"])
const DATE_DAY_TOKENS: ReadonlySet<string> = /*#__PURE__*/ new Set(["DD", "D", "Do"])
const DATE_ONLY_TOKENS: ReadonlySet<string> = /*#__PURE__*/ new Set(["YYYY", "MM", "M", "DD", "D", "Do"])
const MIN_ISO_DAY = /*#__PURE__*/ dayIndex(/*#__PURE__*/ utc(0, 0, 1))
const MAX_ISO_DAY = /*#__PURE__*/ dayIndex(/*#__PURE__*/ utc(9999, 11, 31))

const parseIsoDay = (entry: string): number | undefined => {
  const m = ISO_DAY.exec(entry)
  if (m === null) return undefined
  const y = globalThis.Number(m[1])
  const mo = globalThis.Number(m[2])
  const d = globalThis.Number(m[3])
  if (!Number.between(mo, { minimum: 1, maximum: 12 }) || !Number.between(d, { minimum: 1, maximum: 31 })) {
    return undefined
  }
  const t = utc(y, mo - 1, d)
  const f = fields(t)
  return f.y === y && f.mo === mo - 1 && f.d === d ? dayIndex(t) : undefined
}

/** Compiled Gantt day exclusions: `O(1)`/`O(log K)` closed-form membership and end pushing, with exact fallback. */
export interface Exclusions {
  readonly isExcluded: (t: number) => boolean
  readonly tryPushEnd: (
    start: number,
    end: number,
    limit: number
  ) => { readonly hitLimit: boolean; readonly result?: PushedEnd | undefined } | undefined
}

const templatePlan = (
  tpl: string,
  excludes: ReadonlySet<string>,
  includes: ReadonlySet<string>,
  exDays: Array<number>,
  inDays: Array<number>
): { readonly allIncluded: boolean; readonly allExcluded: boolean; readonly hasFallback: boolean } => {
  if (tpl === "YYYY-MM-DD") return { allIncluded: false, allExcluded: false, hasFallback: false }
  const active = Array.filter(Array.fromIterable(String.matchAll(tpl, tokens())), (m) => m[1] === undefined)
  if (active.length === 0) {
    const literal = String.toLowerCase(format(0, tpl))
    return { allIncluded: includes.has(literal), allExcluded: excludes.has(literal), hasFallback: false }
  }
  const compiled = compile(tpl)
  if (compiled === undefined) return { allIncluded: false, allExcluded: false, hasFallback: true }
  const re = new RegExp.RegExp(`^${compiled[0]}$`, "i")
  const numericDate = Array.some(active, (m) => m[0] === "YYYY") &&
    Array.some(active, (m) => DATE_MONTH_TOKENS.has(m[0])) &&
    Array.some(active, (m) => DATE_DAY_TOKENS.has(m[0])) &&
    Array.every(active, (m) => DATE_ONLY_TOKENS.has(m[0]))
  const inspect = (set: ReadonlySet<string>, out: Array<number>): boolean => {
    for (const entry of set) {
      if (!re.test(entry)) continue
      if (!numericDate) return true
      const t = parse(entry, tpl, 0)
      if (t !== undefined) out.push(dayIndex(t))
    }
    return false
  }
  const hasFallback = inspect(includes, inDays) || inspect(excludes, exDays)
  return { allIncluded: false, allExcluded: false, hasFallback }
}

/** Compiles Mermaid's `isInvalidDate` rules into a closed-form `Time.Calendar` with exact per-day fallback when needed. */
export const exclusions = (model: Gantt, template: string): Exclusions | undefined => {
  if ((model.excludes ?? []).length === 0) return undefined
  const lower = (list: ReadonlyArray<string> | undefined): ReadonlySet<string> =>
    new Set(Array.map(list ?? [], (e) => String.toLowerCase(String.trim(e))))
  const excludes = lower(model.excludes)
  const includes = lower(model.includes)
  const weekend = model.weekend === "friday" ? 5 : 6
  const weekendMask = (1 << weekend) | (1 << ((weekend + 1) % 7))
  let exWdMask = excludes.has("weekends") ? weekendMask : 0
  let inWdMask = 0
  const exDays: Array<number> = []
  const inDays: Array<number> = []
  for (const e of includes) {
    const wd = WEEKDAY_INDEX.get(e)
    if (wd !== undefined) inWdMask |= 1 << wd
    else {
      const d = parseIsoDay(e)
      if (d !== undefined) inDays.push(d)
    }
  }
  for (const e of excludes) {
    const wd = WEEKDAY_INDEX.get(e)
    if (wd !== undefined) exWdMask |= 1 << wd
    else if (e !== "weekends") {
      const d = parseIsoDay(e)
      if (d !== undefined) exDays.push(d)
    }
  }
  const tpl = template || DEFAULT
  const tp = templatePlan(tpl, excludes, includes, exDays, inDays)
  if (tp.allIncluded) {
    const empty = calendar()
    return {
      isExcluded: () => false,
      tryPushEnd: (start, end, limit) => {
        if (!valid(start) || !valid(end)) return undefined
        const res = empty.pushEnd(start, end, limit)
        return res === undefined ? { hitLimit: true } : { hitLimit: false, result: res }
      }
    }
  }
  if (tp.allExcluded) exWdMask = 0x7f
  // Includes first, as `legacy`: a date excluded by name on a weekday that is included stays a working day.
  const named = Array.filter(exDays, (d) => (inWdMask & (1 << fields(d * DAY).wd)) === 0)
  const cal = calendar({ weekdays: exWdMask & ~inWdMask, excluded: named, included: inDays })
  const hasSpecific = cal.excluded.length > 0 || cal.included.length > 0
  const legacy = (t: number): boolean => {
    const own = String.toLowerCase(format(t, template))
    const iso = format(t, "YYYY-MM-DD")
    const wd = fields(t).wd
    const day = String.toLowerCase(WEEKDAYS[wd] ?? "")
    if (includes.has(own) || includes.has(iso) || includes.has(day)) return false
    const off = excludes.has("weekends") && ((wd || 7) === weekend || (wd || 7) === weekend + 1)
    return off || excludes.has(day) || excludes.has(own) || excludes.has(iso)
  }
  const fastDay = (d: number): boolean =>
    !tp.hasFallback && (!hasSpecific || Number.between(d, { minimum: MIN_ISO_DAY, maximum: MAX_ISO_DAY }))
  return {
    isExcluded: (t) => (valid(t) && fastDay(dayIndex(t)) ? cal.isExcluded(t) : legacy(t)),
    tryPushEnd: (start, end, limit) => {
      if (tp.hasFallback || !valid(start) || !valid(end)) return undefined
      const n = Math.floor((end - start) / DAY)
      if (n <= 0) return { hitLimit: false, result: { end, shownEnd: undefined, pushed: 0 } }
      const d0 = dayIndex(start)
      if (hasSpecific && (d0 + 1 < MIN_ISO_DAY || d0 + n + limit > MAX_ISO_DAY)) return undefined
      const res = cal.pushEnd(start, end, limit)
      if (res === undefined) return valid(end + (limit + 1) * DAY) ? { hitLimit: true } : undefined
      return valid(res.end) ? { hitLimit: false, result: res } : undefined
    }
  }
}

/** Whether a day is left out of the work, as Mermaid's `isInvalidDate` decides: includes first, then excludes. */
export const excluder = (model: Gantt, template: string): ((t: number) => boolean) | undefined =>
  exclusions(model, template)?.isExcluded
