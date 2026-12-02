/**
 * Gantt dates as Mermaid reads them: dayjs's format tokens (with the customParseFormat, advancedFormat and isoWeek
 * plugins Mermaid loads), strict reading (a text is a date only when writing it back gives the text), durations
 * added as dayjs adds them, and excluded days. UTC, epoch ms, nothing read from the clock. Plain.
 */
import { DAY, fields, HOUR, isoWeek, MINUTE, MONTHS, SECOND, utc, WEEKDAYS } from "../../internal/time.ts"

export type Unit = "ms" | "s" | "m" | "h" | "d" | "w" | "M" | "y"

export const DURATION = /^(\d+(?:\.\d+)?)(ms|[Mdhmswy])$/

const TOKENS =
  /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|Do|DD|D|dddd|ddd|dd|d|HH|H|hh|h|kk|k|mm|m|ss|s|SSS|SS|S|A|a|ZZ|Z|X|x|Q|WW|W|GGGG/g

const p2 = (n: number) => String(n).padStart(2, "0")
const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"]
  const v = n % 100
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`
}
/** Within the range a JavaScript date holds (100,000,000 days either side of 1970). */
const valid = (t: number) => Number.isFinite(t) && Math.abs(t) <= 8.64e15

/** Writes `t` in a dayjs format; an empty format is dayjs's default. */
export const format = (t: number, template: string): string => {
  if (!valid(t)) return "Invalid Date"
  const f = fields(t)
  const year = f.y < 0 ? `-${String(-f.y).padStart(6, "0")}` : String(f.y).padStart(4, "0")
  return (template === "" ? "YYYY-MM-DDTHH:mm:ssZ" : template).replace(TOKENS, (token, literal: string | undefined) => {
    if (literal !== undefined) return literal
    switch (token) {
      case "YYYY":
        return year
      case "YY":
        return year.slice(-2)
      case "MMMM":
        return MONTHS[f.mo]!
      case "MMM":
        return MONTHS[f.mo]!.slice(0, 3)
      case "MM":
        return p2(f.mo + 1)
      case "M":
        return String(f.mo + 1)
      case "Do":
        return ordinal(f.d)
      case "DD":
        return p2(f.d)
      case "D":
        return String(f.d)
      case "dddd":
        return WEEKDAYS[f.wd]!
      case "ddd":
        return WEEKDAYS[f.wd]!.slice(0, 3)
      case "dd":
        return WEEKDAYS[f.wd]!.slice(0, 2)
      case "d":
        return String(f.wd)
      case "HH":
        return p2(f.h)
      case "H":
        return String(f.h)
      case "hh":
        return p2(f.h % 12 || 12)
      case "h":
        return String(f.h % 12 || 12)
      case "kk":
        return p2(f.h || 24)
      case "k":
        return String(f.h || 24)
      case "mm":
        return p2(f.mi)
      case "m":
        return String(f.mi)
      case "ss":
        return p2(f.s)
      case "s":
        return String(f.s)
      case "SSS":
        return String(f.ms).padStart(3, "0")
      case "SS":
        return String(Math.floor(f.ms / 10)).padStart(2, "0")
      case "S":
        return String(Math.floor(f.ms / 100))
      case "A":
        return f.h < 12 ? "AM" : "PM"
      case "a":
        return f.h < 12 ? "am" : "pm"
      case "ZZ":
        return "+0000"
      case "Z":
        return "+00:00"
      case "X":
        return String(Math.floor(t / 1000))
      case "x":
        return String(t)
      case "Q":
        return String(Math.floor(f.mo / 3) + 1)
      case "WW":
        return p2(isoWeek(t).week)
      case "W":
        return String(isoWeek(t).week)
      case "GGGG":
        return String(isoWeek(t).year).padStart(4, "0")
      default:
        return token
    }
  })
}

const WORD = "\\d*[^-_:/,()\\s\\d]+"
const READ: Readonly<Record<string, string>> = {
  YYYY: "\\d{4}",
  YY: "\\d\\d",
  MMMM: WORD,
  MMM: WORD,
  MM: "\\d\\d?",
  M: "\\d\\d?",
  Do: WORD,
  DD: "\\d\\d?",
  D: "\\d\\d?",
  HH: "\\d\\d?",
  H: "\\d\\d?",
  hh: "\\d\\d?",
  h: "\\d\\d?",
  mm: "\\d\\d?",
  m: "\\d\\d?",
  ss: "\\d\\d?",
  s: "\\d\\d?",
  SSS: "\\d{3}",
  SS: "\\d\\d",
  S: "\\d",
  A: WORD,
  a: WORD,
  ZZ: "[+-]\\d\\d:?(?:\\d\\d)?|Z",
  Z: "[+-]\\d\\d:?(?:\\d\\d)?|Z",
  X: "[+-]?\\d+(?:\\.\\d{1,3})?",
  x: "[+-]?\\d+"
}

/**
 * Reads `text` in a dayjs format, strictly. Fields the format leaves out come from `ref` (the chart's today) as
 * dayjs takes them from now: the day and month of `ref` when no year or month is written, else the first.
 */
export const parse = (text: string, template: string, ref: number): number | undefined => {
  const tpl = template === "" ? "YYYY-MM-DDTHH:mm:ssZ" : template
  let source = ""
  const setters: Array<string> = []
  let last = 0
  for (const m of tpl.matchAll(TOKENS)) {
    source += tpl.slice(last, m.index).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    last = m.index + m[0].length
    if (m[1] !== undefined) source += m[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    else if (READ[m[0]] !== undefined) {
      source += `(${READ[m[0]]})`
      setters.push(m[0])
    } else return undefined
  }
  source += tpl.slice(last).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const found = new RegExp(`^${source}$`).exec(text)
  if (found === null) return undefined
  let year = 0, month = 0, day = 0, hours = 0, minutes = 0, seconds = 0, millis = 0, pm: boolean | undefined, zone = 0
  let stamp: number | undefined
  setters.forEach((token, i) => {
    const v = found[i + 1] ?? ""
    switch (token) {
      case "YYYY":
        year = Number(v)
        break
      case "YY":
        year = Number(v) + (Number(v) > 68 ? 1900 : 2000)
        break
      case "MMMM":
        month = MONTHS.indexOf(v) + 1
        break
      case "MMM":
        month = MONTHS.findIndex((n) => n.slice(0, 3) === v) + 1
        break
      case "MM":
      case "M":
        month = Number(v)
        break
      case "Do":
        day = Number(/\d+/.exec(v)?.[0] ?? 0)
        break
      case "DD":
      case "D":
        day = Number(v)
        break
      case "HH":
      case "H":
      case "hh":
      case "h":
        hours = Number(v)
        break
      case "mm":
      case "m":
        minutes = Number(v)
        break
      case "ss":
      case "s":
        seconds = Number(v)
        break
      case "SSS":
        millis = Number(v)
        break
      case "SS":
        millis = Number(v) * 10
        break
      case "S":
        millis = Number(v) * 100
        break
      case "A":
      case "a":
        pm = v.toLowerCase() === "pm"
        break
      case "ZZ":
      case "Z": {
        const z = /([+-])(\d\d):?(\d\d)?/.exec(v)
        zone = z === null ? 0 : (z[1] === "-" ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3] ?? 0))
        break
      }
      case "X":
        stamp = Math.round(Number.parseFloat(v) * 1000)
        break
      case "x":
        stamp = Number(v)
        break
    }
  })
  let t: number
  if (stamp !== undefined) t = stamp
  else {
    const now = fields(ref)
    if (pm === true && hours < 12) hours += 12
    else if (pm === false && hours === 12) hours = 0
    const d = day || (!year && !month ? now.d : 1)
    const y = year || now.y
    const mo = year && !month ? 0 : month > 0 ? month - 1 : now.mo
    t = utc(y, mo, d, hours, minutes, seconds, millis) - zone * MINUTE
  }
  if (!valid(t)) return undefined
  return format(t, tpl) === text || setters.some((s) => s === "Z" || s === "ZZ") ? t : undefined
}

/**
 * What JavaScript's own reader takes that matters for a start the format does not read (Mermaid falls back to
 * `new Date(text)` there): ISO dates and times, and `YYYY/MM/DD`, in UTC.
 */
export const loose = (text: string): number | undefined => {
  const m = /^(\d{4})[-/](\d\d?)[-/](\d\d?)(?:[T ](\d\d?):(\d\d)(?::(\d\d)(?:\.(\d{1,3}))?)?)?\s*(Z|[+-]\d\d:?\d\d)?$/
    .exec(text.trim())
  if (m === null) return undefined
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] ?? "0", m[5] ?? "0", m[6] ?? "0"].map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number
  ]
  const zone = m[8] === undefined || m[8] === "Z"
    ? 0
    : (m[8].startsWith("-") ? -1 : 1) * (Number(m[8].slice(1, 3)) * 60 + Number(m[8].slice(-2)))
  const t = utc(y, mo - 1, d, h, mi, s, Number((m[7] ?? "0").padEnd(3, "0"))) - zone * MINUTE
  return mo < 1 || mo > 12 || d < 1 || d > fields(utc(y, mo, 0)).d || h > 24 || mi > 59 || s > 59 ? undefined : t
}

/** `t` plus a duration, as dayjs adds it: days and weeks rounded to whole days, months and years by the calendar. */
export const add = (t: number, value: number, unit: Unit): number | undefined => {
  let out: number
  switch (unit) {
    case "ms":
      out = t + value
      break
    case "s":
      out = t + value * SECOND
      break
    case "m":
      out = t + value * MINUTE
      break
    case "h":
      out = t + value * HOUR
      break
    case "d":
      out = t + Math.round(value) * DAY
      break
    case "w":
      out = t + Math.round(value * 7) * DAY
      break
    case "M":
    case "y": {
      const f = fields(t)
      const [y, mo] = unit === "M" ? [f.y, f.mo + Math.trunc(value)] : [f.y + Math.trunc(value), f.mo]
      const first = fields(utc(y, mo, 1))
      const last = fields(utc(first.y, first.mo + 1, 0)).d
      out = utc(first.y, first.mo, Math.min(f.d, last), f.h, f.mi, f.s, f.ms)
      break
    }
  }
  return valid(out) ? out : undefined
}

/** Whether a day is left out of the work, as Mermaid's `isInvalidDate` decides: includes first, then excludes. */
export const excluder = (options: {
  readonly excludes: ReadonlyArray<string>
  readonly includes: ReadonlyArray<string>
  readonly weekend: "friday" | "saturday"
  readonly template: string
}): ((t: number) => boolean) | undefined => {
  if (options.excludes.length === 0) return undefined
  const excludes = new Set(options.excludes.map((e) => e.toLowerCase()))
  const includes = new Set(options.includes.map((e) => e.toLowerCase()))
  const weekendStart = options.weekend === "friday" ? 5 : 6
  return (t) => {
    const formatted = format(t, options.template).toLowerCase()
    const dateOnly = format(t, "YYYY-MM-DD")
    if (includes.has(formatted) || includes.has(dateOnly)) return false
    const iso = fields(t).wd || 7
    if (excludes.has("weekends") && (iso === weekendStart || iso === weekendStart + 1)) return true
    if (excludes.has(WEEKDAYS[fields(t).wd]!.toLowerCase())) return true
    return excludes.has(formatted) || excludes.has(dateOnly)
  }
}
