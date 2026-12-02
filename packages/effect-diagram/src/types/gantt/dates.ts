/**
 * Gantt dates as Mermaid reads them: dayjs's format tokens (with the customParseFormat, advancedFormat and isoWeek
 * plugins Mermaid loads), strict reading (a text is a date only when writing it back gives the text), durations
 * added as dayjs adds them, and excluded days. UTC, epoch ms, nothing read from the clock. Plain.
 */
import { DAY, fields, format as d3, HOUR, MINUTE, MONTHS, SECOND, utc, WEEKDAYS } from "../../internal/time.ts"
import type { Gantt } from "./model.ts"

export const DURATION = /^(\d+(?:\.\d+)?)(ms|[Mdhmswy])$/

const TOKENS =
  /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|Do|DD|D|dddd|ddd|dd|d|HH|H|hh|h|kk|k|mm|m|ss|s|SSS|SS|S|A|a|ZZ|Z|X|x|Q|WW|W|GGGG/g
const DEFAULT = "YYYY-MM-DDTHH:mm:ssZ"
const SUFFIX = ["th", "st", "nd", "rd"]
type Fields = ReturnType<typeof fields>
const p2 = (n: number) => String(n).padStart(2, "0")
/** Within the range a JavaScript date holds (100,000,000 days either side of 1970). */
const valid = (t: number) => Number.isFinite(t) && Math.abs(t) <= 8.64e15

// dprint-ignore: dayjs tokens as d3 directives
const D3: Readonly<Record<string, string>> = {
  YYYY: "%Y", YY: "%y", MMMM: "%B", MMM: "%b", MM: "%m", M: "%-m", DD: "%d", D: "%-d", dddd: "%A", ddd: "%a", d: "%w",
  HH: "%H", H: "%-H", hh: "%I", h: "%-I", mm: "%M", m: "%-M", ss: "%S", s: "%-S", SSS: "%L", A: "%p", X: "%s", x: "%Q",
  Q: "%q", WW: "%V", W: "%-V", GGGG: "%G", ZZ: "+0000", Z: "+00:00"
}
// dprint-ignore: the tokens d3 has no directive for
const OWN: Readonly<Record<string, (f: Fields) => string>> = {
  Do: (f) => `${f.d}${SUFFIX[((f.d % 100) - 20) % 10] ?? SUFFIX[f.d % 100] ?? "th"}`,
  dd: (f) => (WEEKDAYS[f.wd] ?? "").slice(0, 2), kk: (f) => p2(f.h || 24), k: (f) => String(f.h || 24),
  a: (f) => (f.h < 12 ? "am" : "pm"), SS: (f) => p2(Math.floor(f.ms / 10)), S: (f) => String(Math.floor(f.ms / 100))
}

/** Writes `t` in a dayjs format; an empty format is dayjs's default. */
export const format = (t: number, template: string): string => {
  if (!valid(t)) return "Invalid Date"
  const f = fields(t)
  return (template || DEFAULT).replace(TOKENS, (token: string, literal: string | undefined) => {
    const spec = D3[token]
    return literal ?? (spec === undefined ? OWN[token]?.(f) ?? token : d3(spec)(t))
  })
}

type Read = { y: number; mo: number; d: number; h: number; mi: number; s: number; ms: number; zone: number } & {
  pm?: boolean
  stamp?: number
  zoned?: boolean
}
const WORD = "\\d*[^-_:/,()\\s\\d]+", N = "\\d\\d?", ZONE = "[+-]\\d\\d:?(?:\\d\\d)?|Z"
const zone = (v: string) => {
  const z = /([+-])(\d\d):?(\d\d)?/.exec(v)
  return z === null ? 0 : (z[1] === "-" ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3] ?? 0))
}
const hour = (r: Read, v: string) => (r.h = Number(v))
const zoned = (r: Read, v: string) => ((r.zoned = true), (r.zone = zone(v)))
// dprint-ignore: each token's text, and what it sets
const READ: Readonly<Record<string, readonly [string, (r: Read, v: string) => unknown]>> = {
  YYYY: ["\\d{4}", (r, v) => (r.y = Number(v))], YY: ["\\d\\d", (r, v) => (r.y = Number(v) + (Number(v) > 68 ? 1900 : 2000))],
  MMMM: [WORD, (r, v) => (r.mo = MONTHS.indexOf(v) + 1)], MMM: [WORD, (r, v) => (r.mo = MONTHS.findIndex((n) => n.slice(0, 3) === v) + 1)],
  MM: [N, (r, v) => (r.mo = Number(v))], M: [N, (r, v) => (r.mo = Number(v))], Do: [WORD, (r, v) => (r.d = Number(/\d+/.exec(v)?.[0] ?? 0))],
  DD: [N, (r, v) => (r.d = Number(v))], D: [N, (r, v) => (r.d = Number(v))], HH: [N, hour], H: [N, hour], hh: [N, hour], h: [N, hour],
  mm: [N, (r, v) => (r.mi = Number(v))], m: [N, (r, v) => (r.mi = Number(v))], ss: [N, (r, v) => (r.s = Number(v))], s: [N, (r, v) => (r.s = Number(v))],
  SSS: ["\\d{3}", (r, v) => (r.ms = Number(v))], SS: ["\\d\\d", (r, v) => (r.ms = Number(v) * 10)], S: ["\\d", (r, v) => (r.ms = Number(v) * 100)],
  A: [WORD, (r, v) => (r.pm = v.toLowerCase() === "pm")], a: [WORD, (r, v) => (r.pm = v.toLowerCase() === "pm")],
  ZZ: [ZONE, zoned], Z: [ZONE, zoned],
  X: ["[+-]?\\d+(?:\\.\\d{1,3})?", (r, v) => (r.stamp = Math.round(Number.parseFloat(v) * 1000))], x: ["[+-]?\\d+", (r, v) => (r.stamp = Number(v))]
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * Reads `text` in a dayjs format, strictly. Fields the format leaves out come from `ref` (the chart's today) as
 * dayjs takes them from now: the day and month of `ref` when no year or month is written, else the first.
 */
export const parse = (text: string, template: string, ref: number): number | undefined => {
  const tpl = template || DEFAULT
  const sets: Array<(r: Read, v: string) => unknown> = []
  let [source, last] = ["", 0]
  for (const m of tpl.matchAll(TOKENS)) {
    const read = READ[m[0]]
    if (m[1] === undefined && read === undefined) return undefined
    source += escape(tpl.slice(last, m.index)) + (m[1] === undefined ? `(${read?.[0]})` : escape(m[1]))
    if (m[1] === undefined && read !== undefined) sets.push(read[1])
    last = m.index + m[0].length
  }
  const found = new RegExp(`^${source}${escape(tpl.slice(last))}$`).exec(text)
  if (found === null) return undefined
  const r: Read = { y: 0, mo: 0, d: 0, h: 0, mi: 0, s: 0, ms: 0, zone: 0 }
  sets.forEach((set, i) => set(r, found[i + 1] ?? ""))
  const now = fields(ref)
  if (r.pm === true && r.h < 12) r.h += 12
  else if (r.pm === false && r.h === 12) r.h = 0
  const [mo, d] = [r.y && !r.mo ? 0 : r.mo > 0 ? r.mo - 1 : now.mo, r.d || (!r.y && !r.mo ? now.d : 1)]
  const t = r.stamp ?? utc(r.y || now.y, mo, d, r.h, r.mi, r.s, r.ms) - r.zone * MINUTE
  return valid(t) && (r.zoned === true || format(t, tpl) === text) ? t : undefined
}

/**
 * What JavaScript's own reader takes that matters for a start the format does not read (Mermaid falls back to
 * `new Date(text)` there): ISO dates and times, and `YYYY/MM/DD`, in UTC.
 */
export const loose = (text: string): number | undefined => {
  const m = /^(\d{4})[-/](\d\d?)[-/](\d\d?)(?:[T ](\d\d?):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?)?\s*(Z|[+-]\d\d:?\d\d)?$/
    .exec(text.trim())
  if (m === null) return undefined
  const n = (i: number) => Number(m[i] ?? 0)
  const t = utc(n(1), n(2) - 1, n(3), n(4), n(5), n(6), Number((m[7] ?? "0").padEnd(3, "0"))) -
    zone(m[8] ?? "") * MINUTE
  const late = n(3) > fields(utc(n(1), n(2), 0)).d || n(4) > 24 || n(5) > 59 || n(6) > 59
  return n(2) < 1 || n(2) > 12 || n(3) < 1 || late ? undefined : t
}

const FIXED: Readonly<Record<string, number>> = { ms: 1, s: SECOND, m: MINUTE, h: HOUR }

/** `t` plus a duration, as dayjs adds it: days and weeks rounded to whole days, months and years by the calendar. */
export const add = (t: number, value: number, unit: string): number | undefined => {
  let out = t + value * (FIXED[unit] ?? 0)
  if (unit === "d" || unit === "w") out = t + Math.round(value * (unit === "w" ? 7 : 1)) * DAY
  else if (unit === "M" || unit === "y") {
    const f = fields(t)
    const first = fields(
      utc(f.y + (unit === "y" ? Math.trunc(value) : 0), f.mo + (unit === "M" ? Math.trunc(value) : 0), 1)
    )
    const days = fields(utc(first.y, first.mo + 1, 0)).d
    out = utc(first.y, first.mo, Math.min(f.d, days), f.h, f.mi, f.s, f.ms)
  }
  return valid(out) ? out : undefined
}

/** Whether a day is left out of the work, as Mermaid's `isInvalidDate` decides: includes first, then excludes. */
export const excluder = (model: Gantt, template: string): ((t: number) => boolean) | undefined => {
  if ((model.excludes ?? []).length === 0) return undefined
  const lower = (list: ReadonlyArray<string> | undefined) => new Set((list ?? []).map((e) => e.toLowerCase()))
  const [excludes, includes, weekend] = [
    lower(model.excludes),
    lower(model.includes),
    model.weekend === "friday" ? 5 : 6
  ]
  return (t) => {
    const [own, iso, wd] = [format(t, template).toLowerCase(), format(t, "YYYY-MM-DD"), fields(t).wd]
    if (includes.has(own) || includes.has(iso)) return false
    const off = excludes.has("weekends") && ((wd || 7) === weekend || (wd || 7) === weekend + 1)
    return off || excludes.has((WEEKDAYS[wd] ?? "").toLowerCase()) || excludes.has(own) || excludes.has(iso)
  }
}
