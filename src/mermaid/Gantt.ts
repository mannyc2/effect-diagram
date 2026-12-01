/**
 * Mermaid's Gantt chart as a model, and back. The text is settings (`dateFormat`, `axisFormat`, `excludes`),
 * `section` lines, and a task per line: its name, a colon, and its tags, id, start and end or duration.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/gantt/lexer.ts, parser.ts, tokens.ts, db.ts), Copyright (c)
 * 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { DateTime, Result, Schema } from "effect"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Reader from "../internal/model/Reader.ts"
import { parseStrict } from "../internal/types/GanttDates.ts"
import type { Model, Options, Section, Start, End, Task, Unit } from "../types/Gantt.ts"
import { WEEKDAY_NAMES, type as gantt } from "../types/Gantt.ts"
import { isSpace } from "../internal/mermaid/Chars.ts"
import * as L from "../internal/mermaid/Tokenizer.ts"
import * as Emit from "../internal/mermaid/Emit.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

/** The chart's section of the config: its options, each a finite number but `displayMode`, and what its text can say. */
const GANTT = /* @__PURE__ */ ConfigSection.make("gantt", {
  displayMode: Schema.Literal("compact"),
  barHeight: Schema.Finite,
  barGap: Schema.Finite,
  fontSize: Schema.Finite,
  sectionFontSize: Schema.Finite,
  leftPadding: Schema.Finite,
  rightPadding: Schema.Finite,
  topPadding: Schema.Finite,
  gridLineStartPadding: Schema.Finite,
  numberSectionStyles: Schema.Finite,
  useWidth: Schema.Finite,
  axisFormat: Schema.String,
  tickInterval: Schema.String,
  weekday: Schema.String,
  topAxis: Schema.Boolean
})

const enum T {
  END,
  ERROR,
  open_directive,
  acc_title,
  acc_title_value,
  acc_descr,
  acc_descr_value,
  acc_descr_multiline_value,
  NL,
  href,
  callbackname,
  callbackargs,
  click,
  gantt,
  dateFormat,
  inclusiveEndDates,
  topAxis,
  axisFormat,
  tickInterval,
  includes,
  excludes,
  todayMarker,
  weekday_monday,
  weekday_tuesday,
  weekday_wednesday,
  weekday_thursday,
  weekday_friday,
  weekday_saturday,
  weekday_sunday,
  weekend_friday,
  weekend_saturday,
  date,
  title,
  accDescription,
  section,
  taskTxt,
  taskData,
  COLON,
  EOF
}

const TOKEN_NAMES: ReadonlyArray<string> = [
  "$end",
  "INVALID",
  "open_directive",
  "acc_title",
  "acc_title_value",
  "acc_descr",
  "acc_descr_value",
  "acc_descr_multiline_value",
  "NL",
  "href",
  "callbackname",
  "callbackargs",
  "click",
  "gantt",
  "dateFormat",
  "inclusiveEndDates",
  "topAxis",
  "axisFormat",
  "tickInterval",
  "includes",
  "excludes",
  "todayMarker",
  "weekday_monday",
  "weekday_tuesday",
  "weekday_wednesday",
  "weekday_thursday",
  "weekday_friday",
  "weekday_saturday",
  "weekday_sunday",
  "weekend_friday",
  "weekend_saturday",
  "date",
  "title",
  "accDescription",
  "section",
  "taskTxt",
  "taskData",
  ":",
  "EOF"
]

// ---------------------------------------------------------------------------------------------- lexer

type Tokens = { types: Array<number>; texts: Array<string>; starts: Array<number> }

const enum S {
  INITIAL,
  acc_title,
  acc_descr,
  acc_descr_multiline,
  href,
  callbackname,
  callbackargs,
  click
}

const RE_ACC_TITLE = /accTitle\s*:\s*/iy
const RE_ACC_DESCR = /accDescr\s*:\s*/iy
const RE_ACC_DESCR_ML = /accDescr\s*\{\s*/iy
const RE_HREF = /href\s+"/iy
const RE_CALL = /call\s+/iy
const RE_CLICK = /click\s+/iy
const RE_EMPTY_CALL = /\(\s*\)/y
const RE_WEEKDAY = /weekday\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/iy
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
const RE_WEEKEND = /weekend\s+(?:(friday)|saturday)\b/iy
const RE_DATE = /\d\d\d\d-\d\d-\d\d\b/y
const RE_BARE_TITLE = /title[^\S\r\n]*(?=[\r\n]|$)/iy

/** Statements that start with a keyword, grouped by the keyword's first letter and kept in the grammar's rule order. */
const KEYWORDS = new Map<number, Array<readonly [RegExp, number]>>([
  [97, [[/axisFormat\s[^#\n;]+/iy, T.axisFormat], [/accDescription\s[^#\n;]+/iy, T.accDescription]]],
  [103, [[/gantt\b/iy, T.gantt]]],
  [100, [[/dateFormat\s[^#\n;]+/iy, T.dateFormat]]],
  [105, [[/inclusiveEndDates\b/iy, T.inclusiveEndDates], [/includes\s[^#\n;]+/iy, T.includes]]],
  [
    116,
    [
      [/topAxis\b/iy, T.topAxis],
      [/tickInterval\s[^#\n;]+/iy, T.tickInterval],
      [/todayMarker\s[^\n;]+/iy, T.todayMarker],
      [/title[^\S\r\n][^\n]+/iy, T.title]
    ]
  ],
  [101, [[/excludes\s[^#\n;]+/iy, T.excludes]]],
  [115, [[/section\s[^\n]+/iy, T.section]]]
])

const matchGanttKeyword = (
  src: string,
  p: number,
  c: number,
  emit: (type: number, s: number, e: number) => void,
  setState: (next: number) => void,
  advance: (next: number) => void
): boolean => {
  const at = (re: RegExp): number => {
    re.lastIndex = p
    return re.test(src) ? re.lastIndex : -1
  }
  let e: number
  switch (c | 32) {
    case 97:
      if ((e = at(RE_ACC_TITLE)) >= 0) {
        setState(S.acc_title)
        emit(T.acc_title, p, e)
        return true
      }
      if ((e = at(RE_ACC_DESCR)) >= 0) {
        setState(S.acc_descr)
        emit(T.acc_descr, p, e)
        return true
      }
      if ((e = at(RE_ACC_DESCR_ML)) >= 0) {
        setState(S.acc_descr_multiline)
        advance(e)
        return true
      }
      break
    case 104:
      if ((e = at(RE_HREF)) >= 0) {
        setState(S.href)
        advance(e)
        return true
      }
      break
    case 99:
      if ((e = at(RE_CALL)) >= 0) {
        setState(S.callbackname)
        advance(e)
        return true
      }
      if ((e = at(RE_CLICK)) >= 0) {
        setState(S.click)
        advance(e)
        return true
      }
      break
    case 116:
      if ((e = at(RE_BARE_TITLE)) >= 0) {
        advance(e)
        return true
      }
      break
    case 119: {
      RE_WEEKDAY.lastIndex = p
      let m = RE_WEEKDAY.exec(src)
      if (m !== null) {
        emit(T.weekday_monday + DAYS.indexOf((m[1] ?? "").toLowerCase()), p, RE_WEEKDAY.lastIndex)
        return true
      }
      RE_WEEKEND.lastIndex = p
      m = RE_WEEKEND.exec(src)
      if (m !== null) {
        emit(m[1] !== undefined ? T.weekend_friday : T.weekend_saturday, p, RE_WEEKEND.lastIndex)
        return true
      }
      break
    }
  }
  const rules = KEYWORDS.get(c | 32)
  if (rules !== undefined) {
    for (const [re, type] of rules) {
      if ((e = at(re)) >= 0) {
        emit(type, p, e)
        return true
      }
    }
  }
  return false
}

const tokenize = (src: string): Tokens => {
  const n = src.length
  const types: Array<number> = []
  const texts: Array<string> = []
  const starts: Array<number> = []
  let state: number = S.INITIAL
  let p = 0

  const emit = (type: number, s: number, e: number): void => {
    types.push(type)
    texts.push(src.slice(s, e))
    starts.push(s)
    p = e
  }
  const at = (re: RegExp): number => {
    re.lastIndex = p
    return re.test(src) ? re.lastIndex : -1
  }
  const until = (ch: string, from: number): number => {
    const e = src.indexOf(ch, from)
    return e === -1 ? n : e
  }
  const setState = (next: number): void => {
    state = next
  }
  const advance = (next: number): void => {
    p = next
  }

  for (;;) {
    if (p >= n) {
      let type: number = T.EOF
      switch (state) {
        case S.acc_title:
          type = T.acc_title_value
          break
        case S.acc_descr:
          type = T.acc_descr_value
          break
        case S.acc_descr_multiline:
          type = T.acc_descr_multiline_value
          break
        case S.href:
          type = T.href
          break
        case S.callbackname:
          type = T.callbackname
          break
        case S.callbackargs:
          type = T.callbackargs
          break
        case S.click:
          type = T.click
          break
      }
      emit(type, n, n)
      break
    }

    const c = src.charCodeAt(p)

    switch (state) {
      case S.INITIAL: {
        const d = src.charCodeAt(p + 1)
        if (c === 37) {
          if (d !== 37) {
            let e = until("\n", p + 1)
            while (src.charCodeAt(e) === 10) e++
            p = e
          } else if (src.charCodeAt(p + 2) === 123) {
            // The grammar enters a lexer state it never defines, so nothing can follow.
            emit(T.open_directive, p, p + 3)
            emit(T.ERROR, p, p)
            return { types, texts, starts }
          } else {
            p = until("\n", p + 2)
          }
        } else if (c === 10) {
          let e = p + 1
          while (src.charCodeAt(e) === 10) e++
          emit(T.NL, p, e)
        } else if (isSpace(c)) {
          p++
          while (p < n && isSpace(src.charCodeAt(p))) p++
        } else if (matchGanttKeyword(src, p, c, emit, setState, advance)) {
          break
        } else if (c >= 48 && c <= 57 && at(RE_DATE) >= 0) {
          emit(T.date, p, p + 10)
        } else if (c !== 58) {
          let e = p + 1
          while (e < n) {
            const ch = src.charCodeAt(e)
            if (ch === 58 || ch === 10) break
            e++
          }
          emit(T.taskTxt, p, e)
        } else {
          let e = p + 1
          while (e < n) {
            const ch = src.charCodeAt(e)
            if (ch === 35 || ch === 10 || ch === 59) break
            e++
          }
          emit(e > p + 1 ? T.taskData : T.COLON, p, e)
        }
        break
      }

      case S.acc_title:
      case S.acc_descr: {
        const type = state === S.acc_title ? T.acc_title_value : T.acc_descr_value
        state = S.INITIAL
        emit(type, p, until("\n", p))
        break
      }

      case S.acc_descr_multiline:
        if (c === 125) {
          state = S.INITIAL
          p++
        } else {
          emit(T.acc_descr_multiline_value, p, until("}", p))
        }
        break

      case S.href:
        if (c === 34) {
          state = S.INITIAL
          p++
        } else {
          emit(T.href, p, until('"', p))
        }
        break

      case S.callbackname:
        if (c === 40) {
          const e = at(RE_EMPTY_CALL)
          if (e >= 0) {
            state = S.INITIAL
            p = e
          } else {
            state = S.callbackargs
            p++
          }
        } else {
          emit(T.callbackname, p, until("(", p))
        }
        break

      case S.callbackargs:
        if (c === 41) {
          state = S.INITIAL
          p++
        } else {
          emit(T.callbackargs, p, until(")", p))
        }
        break

      case S.click:
        if (isSpace(c)) {
          state = S.INITIAL
          p++
        } else {
          let e = p + 1
          while (e < n && !isSpace(src.charCodeAt(e))) e++
          emit(T.click, p, e)
        }
        break
    }
  }

  types.push(T.END)
  texts.push("")
  starts.push(n)
  return { types, texts, starts }
}

// ---------------------------------------------------------------------------------------------- parser

/** What the text says, statement by statement, before the settings that come later are known. */
type Statement =
  | Readonly<{ type: "dateFormat" | "axisFormat" | "tickInterval" | "excludes" | "includes" | "todayMarker" | "title" | "accTitle" | "accDescr" | "section"; at: number; text: string }>
  | Readonly<{ type: "inclusiveEndDates" | "topAxis"; at: number }>
  | Readonly<{ type: "weekday" | "weekend"; at: number; day: string }>
  | Readonly<{ type: "task"; at: number; descr: string; data: string }>
  | Readonly<{ type: "link"; at: number; ids: string; href: string }>
  | Readonly<{ type: "callback"; at: number; ids: string }>

const WEEKDAYS: ReadonlyArray<string> = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]

const LINE =
  "'EOF', 'SPACE', 'NL', 'weekday_monday', 'weekday_tuesday', 'weekday_wednesday', 'weekday_thursday', " +
  "'weekday_friday', 'weekday_saturday', 'weekday_sunday', 'weekend_friday', 'weekend_saturday', 'dateFormat', " +
  "'inclusiveEndDates', 'topAxis', 'axisFormat', 'tickInterval', 'excludes', 'includes', 'todayMarker', 'title', " +
  "'acc_title', 'acc_descr', 'acc_descr_multiline_value', 'section', 'taskTxt', 'click'"

/** Tokens that can start a line, which are also the only ones that can follow a complete statement. */
const STARTS_LINE = new Uint8Array(T.EOF + 1)
for (let t = T.weekday_monday; t <= T.weekend_saturday; t++) STARTS_LINE[t] = 1
for (const t of [
  T.EOF,
  T.NL,
  T.dateFormat,
  T.inclusiveEndDates,
  T.topAxis,
  T.axisFormat,
  T.tickInterval,
  T.excludes,
  T.includes,
  T.todayMarker,
  T.title,
  T.acc_title,
  T.acc_descr,
  T.acc_descr_multiline_value,
  T.section,
  T.taskTxt,
  T.click
]) {
  STARTS_LINE[t] = 1
}

const parse = (src: string): Result.Result<ReadonlyArray<Statement>, L.Unread> => {
  const { types, texts, starts } = tokenize(src)
  const out: Array<Statement> = []
  let i = 0
  let failed: L.Unread | undefined
  const typeAt = (k: number): number => types[k] ?? T.END
  const textAt = (k: number): string => texts[k] ?? ""

  const fail = (expected: string): L.Unread => {
    if (failed !== undefined) return failed
    const t = typeAt(i)
    failed = L.unread(starts[i] ?? src.length, `Expecting ${expected}, got '${t === T.END ? "1" : (TOKEN_NAMES[t] ?? "")}'`, `Write ${expected.split(",")[0] ?? "a statement"} here`)
    return failed
  }

  /** Mermaid's parser runs a statement's action only after seeing that the next token can follow it. */
  const end = (also = ""): boolean => {
    if (STARTS_LINE[typeAt(i)] !== 1) {
      fail(LINE + also)
      return false
    }
    return true
  }

  while (typeAt(i) === T.NL) i++
  if (typeAt(i) !== T.gantt) return Result.fail(fail("'gantt'"))
  i++

  for (;;) {
    if (failed !== undefined) return Result.fail(failed)
    const t = typeAt(i)
    const text = textAt(i)
    const at = starts[i] ?? 0
    if (STARTS_LINE[t] !== 1) {
      fail(LINE)
      continue
    }
    i++
    switch (t) {
      case T.EOF:
        if (typeAt(i) === T.END) return Result.succeed(out)
        end()
        break
      case T.NL:
        break
      case T.dateFormat:
        if (end()) out.push({ type: "dateFormat", at, text: text.slice(11) })
        break
      case T.inclusiveEndDates:
        if (end()) out.push({ type: "inclusiveEndDates", at })
        break
      case T.topAxis:
        if (end()) out.push({ type: "topAxis", at })
        break
      case T.axisFormat:
        if (end()) out.push({ type: "axisFormat", at, text: text.slice(11) })
        break
      case T.tickInterval:
        if (end()) out.push({ type: "tickInterval", at, text: text.slice(13) })
        break
      case T.excludes:
        if (end()) out.push({ type: "excludes", at, text: text.slice(9) })
        break
      case T.includes:
        if (end()) out.push({ type: "includes", at, text: text.slice(9) })
        break
      case T.todayMarker:
        if (end()) out.push({ type: "todayMarker", at, text: text.slice(12) })
        break
      case T.weekend_friday:
        if (end()) out.push({ type: "weekend", at, day: "friday" })
        break
      case T.weekend_saturday:
        if (end()) out.push({ type: "weekend", at, day: "saturday" })
        break
      case T.title:
        if (end()) out.push({ type: "title", at, text: text.slice(6) })
        break
      case T.acc_title: {
        if (typeAt(i) !== T.acc_title_value) {
          fail("'acc_title_value'")
          break
        }
        const value = textAt(i++)
        if (end()) out.push({ type: "accTitle", at, text: value.trim() })
        break
      }
      case T.acc_descr: {
        if (typeAt(i) !== T.acc_descr_value) {
          fail("'acc_descr_value'")
          break
        }
        const value = textAt(i++)
        if (end()) out.push({ type: "accDescr", at, text: value.trim() })
        break
      }
      case T.acc_descr_multiline_value:
        if (end()) out.push({ type: "accDescr", at, text: text.trim() })
        break
      case T.section:
        if (end()) out.push({ type: "section", at, text: text.slice(8) })
        break
      case T.taskTxt: {
        if (typeAt(i) !== T.taskData) {
          fail("'taskData'")
          break
        }
        const data = textAt(i++)
        if (end()) out.push({ type: "task", at, descr: text, data })
        break
      }
      case T.click: {
        let name: string | undefined
        let args: string | null = null
        let href: string | undefined
        if (typeAt(i) === T.callbackname) {
          name = textAt(i++)
          if (typeAt(i) === T.callbackargs) args = textAt(i++)
          if (typeAt(i) === T.href) {
            href = textAt(i++)
            end()
          } else {
            end(args === null ? ", 'callbackargs', 'href'" : ", 'href'")
          }
        } else if (typeAt(i) === T.href) {
          href = textAt(i++)
          if (typeAt(i) === T.callbackname) {
            name = textAt(i++)
            if (typeAt(i) === T.callbackargs) {
              args = textAt(i++)
              end()
            } else {
              end(", 'callbackargs'")
            }
          } else {
            end(", 'callbackname'")
          }
        } else {
          fail("'callbackname', 'href'")
        }
        if (failed !== undefined) break
        if (name !== undefined) out.push({ type: "callback", at, ids: text })
        if (href !== undefined) out.push({ type: "link", at, ids: text, href })
        break
      }
      default:
        if (end()) out.push({ type: "weekday", at, day: WEEKDAYS[t - T.weekday_monday] ?? "monday" })
    }
  }
}

// ---------------------------------------------------------------------------------------------- building

const RE_TAG = /^\s*(active|done|crit|milestone|vert)\s*$/
const RE_AFTER = /^after\s+([\d\w- ]+)/
const RE_UNTIL = /^until\s+([\d\w- ]+)/
const RE_DURATION = /^(\d+(?:\.\d+)?)([Mdhmswy]|ms)$/
const RE_TOKEN_SPLIT = /[\s,]+/

const merge = (existing: ReadonlyArray<string>, text: string): ReadonlyArray<string> => {
  const merged = new Set(existing)
  for (const token of text.toLowerCase().split(RE_TOKEN_SPLIT)) if (token !== "") merged.add(token)
  return [...merged]
}

const idsIn = (list: string): ReadonlyArray<string> => list.split(" ").filter((id) => id !== "")

const optionsOf = (config: ReturnType<typeof GANTT>): Options | undefined => {
  const out: { -readonly [K in keyof Options]: Options[K] } = {}
  if (config.displayMode !== undefined) out.compact = true
  for (const key of ["barHeight", "barGap", "fontSize", "sectionFontSize", "leftPadding", "rightPadding", "topPadding", "gridLineStartPadding", "numberSectionStyles", "useWidth"] as const) {
    const value = config[key]
    if (value !== undefined) out[key] = value
  }
  return Object.keys(out).length === 0 ? undefined : out
}

type Draft = { -readonly [K in keyof Task]: Task[K] }

const DURATION_UNITS: Readonly<Record<string, Unit>> = { ms: "ms", s: "s", m: "m", h: "h", d: "d", w: "w", M: "M", y: "y" }

const build = (statements: ReadonlyArray<Statement>, config: Source.Config, title: string | undefined): Result.Result<Model, L.Unread> => {
  const section = GANTT(config)
  let dateFormat = ""
  let axisFormat = ""
  let tickInterval = ""
  let todayMarker = ""
  let includes: ReadonlyArray<string> = []
  let excludes: ReadonlyArray<string> = []
  let inclusiveEndDates = false
  let topAxis = false
  let weekday: string | undefined
  let weekend: string | undefined
  let heading = title
  let accTitle: string | undefined
  let accDescr: string | undefined

  type Pending = { name: string | undefined; tasks: Array<Draft>; raw: Array<{ start: string | undefined; end: string }> }
  const sections: Array<Pending> = []
  let current: Pending | undefined
  const all: Array<Draft> = []
  const ids: Array<string> = []
  const byId = new Map<string, Draft>()
  let counted = 0

  const problem = (at: number, message: string, fix: string): Result.Result<never, L.Unread> =>
    Result.fail(L.unread(at, message, fix, "gantt-semantic"))

  for (const statement of statements) {
    switch (statement.type) {
      case "dateFormat":
        dateFormat = statement.text
        break
      case "axisFormat":
        axisFormat = statement.text
        break
      case "tickInterval":
        tickInterval = statement.text
        break
      case "todayMarker":
        todayMarker = statement.text
        break
      case "includes":
        includes = merge(includes, statement.text)
        break
      case "excludes":
        excludes = merge(excludes, statement.text)
        break
      case "inclusiveEndDates":
        inclusiveEndDates = true
        break
      case "topAxis":
        topAxis = true
        break
      case "weekday":
        weekday = statement.day
        break
      case "weekend":
        weekend = statement.day
        break
      case "title":
        heading = statement.text
        break
      case "accTitle":
        accTitle = statement.text.replace(/^\s+/g, "")
        break
      case "accDescr":
        accDescr = statement.text.replace(/\n\s+/g, "\n")
        break
      case "section":
        current = { name: statement.text.trim(), tasks: [], raw: [] }
        sections.push(current)
        break
      case "task": {
        const data = (statement.data.startsWith(":") ? statement.data.slice(1) : statement.data).split(",")
        const task: Draft = { name: statement.descr.trim(), end: { type: "other", text: "" } }
        let tag: RegExpExecArray | null
        while (data.length > 0 && (tag = RE_TAG.exec(data[0] ?? "")) !== null) {
          switch (tag[1]) {
            case "active": task.active = true; break
            case "done": task.done = true; break
            case "crit": task.crit = true; break
            case "milestone": task.milestone = true; break
            case "vert": task.vert = true; break
          }
          data.shift()
        }
        if (data.length === 0) return problem(statement.at, `Task "${statement.descr.trim()}" needs a duration or an end date.`, "Write its end after the colon, such as `3d` or `2014-01-09`")
        if (data.length > 3) {
          return problem(statement.at, `Task "${statement.descr.trim()}" has too many fields. A task takes an id, a start, and an end or duration.`, "Keep at most an id, a start and an end")
        }
        const fields = data.map((field) => field.trim())
        let id: string
        if (fields.length === 3) {
          id = fields[0] ?? ""
          task.id = id
        } else {
          counted++
          id = `task${counted}`
        }
        if (current === undefined) {
          current = { name: undefined, tasks: [], raw: [] }
          sections.push(current)
        }
        current.tasks.push(task)
        current.raw.push({ start: fields.length > 1 ? fields[fields.length - 2] : undefined, end: fields[fields.length - 1] ?? "" })
        all.push(task)
        ids.push(id)
        byId.set(id, task)
        break
      }
      case "link": {
        const href = Sanitize.href(statement.href) ?? "about:blank"
        for (const id of statement.ids.split(",")) {
          const task = byId.get(id)
          if (task !== undefined) {
            task.link = href
            task.clickable = true
          }
        }
        break
      }
      case "callback":
        for (const id of statement.ids.split(",")) {
          const task = byId.get(id)
          if (task !== undefined) task.clickable = true
        }
        break
    }
  }

  // What a task's start and end are written as is known once the date format is: a text that reads as a date in it
  // is one, and anything else that looks like a duration is a duration.
  const template = dateFormat.trim()
  const epoch = DateTime.makeUnsafe(0)
  const classified: Array<Section> = sections.map((pending): Section => ({
    ...(pending.name === undefined ? {} : { name: pending.name }),
    tasks: pending.tasks.map((task, index): Task => {
      const raw = pending.raw[index] ?? { start: undefined, end: "" }
      const start: Start | undefined = raw.start === undefined
        ? undefined
        : (() => {
          const after = RE_AFTER.exec(raw.start)
          return after === null ? { type: "date" as const, text: raw.start } : { type: "after" as const, ids: idsIn(after[1] ?? "") }
        })()
      const finish = raw.end
      const until = RE_UNTIL.exec(finish)
      const duration = RE_DURATION.exec(finish)
      const end: End = until !== null
        ? { type: "until", ids: idsIn(until[1] ?? "") }
        : parseStrict(finish, template, epoch) !== undefined
        ? { type: "date", text: finish }
        : duration !== null
        ? { type: "duration", value: Number.parseFloat(duration[1] ?? "0"), unit: DURATION_UNITS[duration[2] ?? ""] ?? "d" }
        : { type: "other", text: finish }
      return {
        name: task.name,
        ...(task.id === undefined ? {} : { id: task.id }),
        ...(start === undefined ? {} : { start }),
        end,
        ...(task.active === true ? { active: true } : {}),
        ...(task.done === true ? { done: true } : {}),
        ...(task.crit === true ? { crit: true } : {}),
        ...(task.milestone === true ? { milestone: true } : {}),
        ...(task.vert === true ? { vert: true } : {}),
        ...(task.link === undefined ? {} : { link: task.link }),
        ...(task.clickable === true ? { clickable: true } : {})
      }
    })
  }))

  const named = (value: string | undefined): string | undefined => (value === undefined || value.trim() === "" ? undefined : value.trim())
  const axis = named(axisFormat) ?? (template === "D" ? undefined : named(section.axisFormat))
  const ticks = named(tickInterval) ?? named(section.tickInterval)
  const day = weekday ?? section.weekday
  const matchedWeekday = day === undefined ? undefined : WEEKDAY_NAMES.find((name) => name === day)
  const options = optionsOf(section)
  const model: Model = {
    ...(named(heading) === undefined ? {} : { title: named(heading) }),
    ...(named(accTitle) === undefined ? {} : { accTitle: named(accTitle) }),
    ...(named(accDescr) === undefined ? {} : { accDescr: named(accDescr) }),
    ...(template === "" ? {} : { dateFormat: template }),
    ...(axis === undefined ? {} : { axisFormat: axis }),
    ...(ticks === undefined ? {} : { tickInterval: ticks }),
    ...(named(todayMarker) === undefined ? {} : { todayMarker: named(todayMarker) }),
    ...(includes.length === 0 ? {} : { includes }),
    ...(excludes.length === 0 ? {} : { excludes }),
    ...(inclusiveEndDates ? { inclusiveEndDates: true } : {}),
    ...(topAxis || section.topAxis === true ? { topAxis: true } : {}),
    ...(matchedWeekday !== undefined ? { weekday: matchedWeekday } : {}),
    ...(weekend === "friday" ? { weekend: "friday" as const } : {}),
    sections: classified,
    ...(options === undefined ? {} : { options })
  }
  return Result.succeed(model)
}

export const decode: Reader.Reader<Model>["decode"] = (text) => L.read<Model>(text, (source, src) => Result.flatMap(parse(src), (statements) => build(statements, source.config, source.title)))

// ---------------------------------------------------------------------------------------------- writing

const one = (text: string): string => text.replace(/\r?\n/g, " ")

const clean = (text: string): string => one(text).replace(/[#;]/g, "")

export const encode = (model: Model): string => {
  const title = Source.titled(model.title)
  const out: Array<string> = [...title.front]
  const config: Record<string, unknown> = {}
  const o = model.options
  if (o?.compact === true) config["displayMode"] = "compact"
  for (const key of ["barHeight", "barGap", "fontSize", "sectionFontSize", "leftPadding", "rightPadding", "topPadding", "gridLineStartPadding", "numberSectionStyles", "useWidth"] as const) {
    if (o?.[key] !== undefined) config[key] = o[key]
  }
  if (Object.keys(config).length > 0) out.push(`%%{init: ${JSON.stringify({ gantt: config })}}%%`)
  out.push("gantt")
  if (title.line !== undefined) out.push(`  title ${title.line}`)
  out.push(...Emit.accLines({ accTitle: model.accTitle === undefined ? undefined : one(model.accTitle), accDescr: model.accDescr }))
  if (model.dateFormat !== undefined) out.push(`  dateFormat ${clean(model.dateFormat)}`)
  if (model.axisFormat !== undefined) out.push(`  axisFormat ${clean(model.axisFormat)}`)
  if (model.tickInterval !== undefined) out.push(`  tickInterval ${clean(model.tickInterval)}`)
  if (model.todayMarker !== undefined) out.push(`  todayMarker ${one(model.todayMarker).replace(/;/g, "")}`)
  if (model.inclusiveEndDates === true) out.push("  inclusiveEndDates")
  if (model.topAxis === true) out.push("  topAxis")
  if (model.weekday !== undefined) out.push(`  weekday ${model.weekday}`)
  if (model.weekend === "friday") out.push("  weekend friday")
  if (model.includes !== undefined && model.includes.length > 0) out.push(`  includes ${clean(model.includes.join(" "))}`)
  if (model.excludes !== undefined && model.excludes.length > 0) out.push(`  excludes ${clean(model.excludes.join(" "))}`)

  const autoIds: Array<string> = []
  let counted = 0
  for (const section of model.sections) for (const task of section.tasks) autoIds.push(task.id ?? `task${++counted}`)
  let at = 0
  for (const section of model.sections) {
    if (section.name !== undefined) out.push(`  section ${one(section.name)}`)
    for (const task of section.tasks) {
      const id = autoIds[at] ?? ""
      const before = at > 0 ? autoIds[at - 1] : undefined
      at++
      const fields: Array<string> = []
      for (const tag of ["active", "done", "crit", "milestone", "vert"] as const) if (task[tag] === true) fields.push(tag)
      // Mermaid's text puts an id only before a start, so a task with an id and none borrows the one it would have had.
      const start: string | undefined = task.start === undefined
        ? task.id !== undefined && before !== undefined
          ? `after ${before}`
          : undefined
        : task.start.type === "after"
        ? `after ${task.start.ids.join(" ")}`
        : task.start.text
      if (task.id !== undefined && start !== undefined) fields.push(id)
      if (start !== undefined) fields.push(start)
      fields.push(
        task.end.type === "until" ? `until ${task.end.ids.join(" ")}` : task.end.type === "duration" ? `${task.end.value}${task.end.unit}` : task.end.text
      )
      out.push(`  ${one(task.name).replace(/:/g, "")} :${fields.map((field) => clean(field).replace(/,/g, "")).join(", ")}`)
      if (task.link !== undefined) out.push(`  click ${id} href "${task.link.replace(/"/g, "%22")}"`)
      else if (task.clickable === true) out.push(`  click ${id} call callback()`)
    }
  }
  return out.join("\n") + "\n"
}

/**
 * Mermaid's `gantt`, read into the Gantt chart's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({ type: gantt, keywords: [["gantt", /^\s*gantt/]], decode, encode: Reader.always(encode) })
