/**
 * The Gantt chart: tasks as bars on a time axis, in sections. A task starts on a date, or when other tasks end,
 * or when the task before it ends, and lasts for a duration or ends on a date or when another task starts;
 * days the chart excludes, such as weekends, push a task's end out. The model says all of that as written, and
 * `schedule` works out the dates.
 *
 * No date here comes from a clock or a time zone: every date is in UTC, and a chart with no `today` has no
 * today, so the same model draws the same bars anywhere and at any time.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/gantt/db.ts, render.ts), Copyright (c) 2026 kepano, MIT License;
 * the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 0.1.0
 */
import { DateTime, Option, Schema } from "effect"
import * as Part from "../internal/model/PartAnnotation.ts"
import * as Parts from "../internal/picture/Parts.ts"
import * as Frame from "../internal/kit/Frame.ts"
import * as Text from "../internal/kit/Text.ts"
import * as Sanitize from "../internal/picture/Sanitize.ts"
import * as Entities from "../internal/text/Entities.ts"
import * as Label from "../text/Label.ts"
import * as Prose from "../internal/text/Prose.ts"
import type { Mark, Of, Words } from "../model/Mark.ts"
import * as Marks from "../model/Mark.ts"
import * as Measure from "../internal/text/Measure.ts"
import * as Problem from "../model/Problem.ts"
import * as Type from "../draw/Type.ts"
import * as Forming from "../internal/draw/Forming.ts"
import { autoTicks, intervalTicks, timeFormat } from "../internal/types/GanttAxis.ts"
import { WEEKDAYS, add, addDays, dateAt, format, isoDate, parseStrict } from "../internal/types/GanttDates.ts"

export { Sized as Layout } from "../internal/types/Layout.ts"

/**
 * The model as data: what a value must hold to be one, and what each part means.
 *
 * @stability stable
 * @category schemas
 * @since 0.1.0
 */
export const Model = /* @__PURE__ */ (() => {
  const Ids = Schema.Array(Schema.String).annotate({ description: "The ids of the tasks, as `id`s or as \"task1\", \"task2\" counting the tasks that have none" })
  const Start = Schema.Union([
    Schema.Struct({ type: Schema.Literal("date"), text: Schema.String.annotate({ description: "A date written in the chart's dateFormat" }) }),
    Schema.Struct({ type: Schema.Literal("after"), ids: Ids })
  ]).annotate({ description: "Where a task starts: on a date, or when the named tasks have all ended" })
  const End = Schema.Union([
    Schema.Struct({ type: Schema.Literal("date"), text: Schema.String.annotate({ description: "A date written in the chart's dateFormat" }) }),
    Schema.Struct({
      type: Schema.Literal("duration"),
      value: Schema.Finite,
      unit: Schema.Literals(["ms", "s", "m", "h", "d", "w", "M", "y"]).annotate({ description: "Milliseconds, seconds, minutes, hours, days, weeks, months (capital M) or years" })
    }),
    Schema.Struct({ type: Schema.Literal("until"), ids: Ids }),
    Schema.Struct({ type: Schema.Literal("other"), text: Schema.String.annotate({ description: "Text that is neither a date nor a duration, which gives the task no length" }) })
  ]).annotate({ description: "Where a task ends: on a date, after a duration, or when the first of the named tasks starts" })
  const Task = Schema.Struct({
    name: Schema.String,
    id: Schema.optional(Schema.String.annotate({ description: "What `after` and `until` name the task by" })),
    start: Schema.optional(Start.annotate({ description: "Left out, the task starts when the one before it ends, or at the chart's first date" })),
    end: End,
    active: Schema.optional(Schema.Boolean),
    done: Schema.optional(Schema.Boolean),
    crit: Schema.optional(Schema.Boolean),
    milestone: Schema.optional(Schema.Boolean),
    vert: Schema.optional(Schema.Boolean.annotate({ description: "A line down the whole chart with no row of its own" })),
    link: Schema.optional(Schema.String),
    clickable: Schema.optional(Schema.Boolean)
  }).annotate({ ...Part.named("task", { steps: true }), title: "Task", description: "Work with a start and an end, drawn as a bar" })
  const Section = Schema.Struct({
    name: Schema.optional(Schema.String.annotate({ description: "Left out for the tasks written before any section" })),
    tasks: Schema.Array(Task)
  }).annotate({ ...Part.named("section"), title: "Section", description: "A named run of tasks, shaded as one" })
  const Options = Schema.Struct({
    compact: Schema.optional(Schema.Boolean.annotate({ description: "A task goes on the first row of its section that is free when it starts" })),
    barHeight: Schema.optional(Schema.Finite),
    barGap: Schema.optional(Schema.Finite),
    fontSize: Schema.optional(Schema.Finite),
    sectionFontSize: Schema.optional(Schema.Finite),
    leftPadding: Schema.optional(Schema.Finite),
    rightPadding: Schema.optional(Schema.Finite),
    topPadding: Schema.optional(Schema.Finite),
    gridLineStartPadding: Schema.optional(Schema.Finite),
    numberSectionStyles: Schema.optional(Schema.Finite),
    useWidth: Schema.optional(Schema.Finite)
  }).annotate({ title: "Options", description: "How the chart is drawn" })
  return Schema.Struct({
    title: Schema.optional(Schema.String),
    accTitle: Schema.optional(Schema.String),
    accDescr: Schema.optional(Schema.String),
    dateFormat: Schema.optional(Schema.String.annotate({ description: "How dates are written, in dayjs's tokens: YYYY-MM-DD, DD/MM/YYYY HH:mm" })),
    axisFormat: Schema.optional(Schema.String.annotate({ description: "How the axis writes its dates, in d3's: %Y-%m-%d, %b %d" })),
    tickInterval: Schema.optional(Schema.String.annotate({ description: "A count and a unit, such as 1week or 2day" })),
    todayMarker: Schema.optional(Schema.String.annotate({ description: "`off`, or the line's style, such as stroke:red,stroke-width:3px" })),
    includes: Schema.optional(Schema.Array(Schema.String)),
    excludes: Schema.optional(Schema.Array(Schema.String).annotate({ description: "Days with no work: weekends, weekday names in lower case, or dates" })),
    inclusiveEndDates: Schema.optional(Schema.Boolean),
    topAxis: Schema.optional(Schema.Boolean),
    weekday: Schema.optional(Schema.Literals(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"])),
    weekend: Schema.optional(Schema.Literals(["friday", "saturday"])),
    today: Schema.optional(Schema.String.annotate({ description: "The date of the today marker, as YYYY-MM-DD. Left out, the chart has no today" })),
    sections: Schema.Array(Section),
    options: Schema.optional(Options)
  }).annotate({ title: "Gantt", description: "A plan: tasks on a time axis, in sections" })
})()
export type Model = typeof Model.Type

/**
 * What a duration counts in: milliseconds, seconds, minutes, hours, days, weeks, months or years.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Unit = Extract<End, { type: "duration" }>["unit"]

/**
 * Every unit a duration counts in, from milliseconds to years, as Mermaid writes each.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const UNITS: ReadonlyArray<Unit> = ["ms", "s", "m", "h", "d", "w", "M", "y"]

/**
 * A day of the week, in lower case, as the chart names the day its weekly ticks fall on.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Weekday = NonNullable<Model["weekday"]>

/**
 * The days of the week, from Monday, as Mermaid's `weekday` names them.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const WEEKDAY_NAMES: ReadonlyArray<Weekday> = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]

/**
 * Where a task starts: on a date written in the chart's date format, or when the named tasks have all ended.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Start = NonNullable<Task["start"]>

/**
 * Where a task ends: on a date written in the chart's date format, after a duration, or when the first of the
 * named tasks starts. `other` is text that is none of those, which gives the task no length.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type End = Task["end"]

/**
 * Work with a start and an end, drawn as a bar, with its name, its id, and whether it's critical, active, done, a
 * milestone or a marker.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Task = Section["tasks"][number]

/**
 * A named run of tasks, shaded as one.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Section = Model["sections"][number]

/**
 * How the chart is drawn: whether tasks share rows, the bars' height and gaps, the words' sizes and the padding.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Options = NonNullable<Model["options"]>

// ---------------------------------------------------------------------------------------------- building

/**
 * What `make` takes: the chart's settings, and its sections, each with its tasks, a task naming another only by an id
 * that one has.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Spec<I extends string> = Readonly<{
  title?: string
  accTitle?: string
  accDescr?: string
  dateFormat?: string
  axisFormat?: string
  tickInterval?: string
  todayMarker?: string
  includes?: ReadonlyArray<string>
  excludes?: ReadonlyArray<string>
  inclusiveEndDates?: boolean
  topAxis?: boolean
  weekday?: Weekday
  weekend?: "friday" | "saturday"
  today?: string
  /** The sections, each with its tasks. A task may name another by its id only if that task has one. */
  sections: ReadonlyArray<
    Readonly<{
      name?: string
      tasks: ReadonlyArray<
        Readonly<{
          name: string
          id?: I
          start?: string | Readonly<{ after: ReadonlyArray<NoInfer<I>> }>
          end: string | number | Readonly<{ until: ReadonlyArray<NoInfer<I>> }> | Readonly<{ days: number }>
          active?: boolean
          done?: boolean
          crit?: boolean
          milestone?: boolean
          vert?: boolean
          link?: string
        }>
      >
    }>
  >
  options?: Options
}>

const DURATION = /^(\d+(?:\.\d+)?)([Mdhmswy]|ms)$/

/**
 * A model from a spec. A start is a date as text, or `{ after: ids }`; an end is a date as text, a duration as
 * text (`"3d"`), a number of days, or `{ until: ids }`. An id that no task has doesn't compile.
 *
 * @stability stable
 * @category constructors
 * @since 0.1.0
 */
export const make = <const I extends string = never>(spec: Spec<I>): Model => ({
  ...(spec.title === undefined ? {} : { title: spec.title }),
  ...(spec.accTitle === undefined ? {} : { accTitle: spec.accTitle }),
  ...(spec.accDescr === undefined ? {} : { accDescr: spec.accDescr }),
  ...(spec.dateFormat === undefined ? {} : { dateFormat: spec.dateFormat }),
  ...(spec.axisFormat === undefined ? {} : { axisFormat: spec.axisFormat }),
  ...(spec.tickInterval === undefined ? {} : { tickInterval: spec.tickInterval }),
  ...(spec.todayMarker === undefined ? {} : { todayMarker: spec.todayMarker }),
  ...(spec.includes === undefined ? {} : { includes: spec.includes }),
  ...(spec.excludes === undefined ? {} : { excludes: spec.excludes }),
  ...(spec.inclusiveEndDates === undefined ? {} : { inclusiveEndDates: spec.inclusiveEndDates }),
  ...(spec.topAxis === undefined ? {} : { topAxis: spec.topAxis }),
  ...(spec.weekday === undefined ? {} : { weekday: spec.weekday }),
  ...(spec.weekend === undefined ? {} : { weekend: spec.weekend }),
  ...(spec.today === undefined ? {} : { today: spec.today }),
  sections: spec.sections.map((section): Section => ({
    ...(section.name === undefined ? {} : { name: section.name }),
    tasks: section.tasks.map((task): Task => {
      const end: End = typeof task.end === "number"
        ? { type: "duration", value: task.end, unit: "d" }
        : typeof task.end === "string"
        ? (() => {
          const found = DURATION.exec(task.end)
          const unit: Unit | undefined = found === null ? undefined : ({ ms: "ms", s: "s", m: "m", h: "h", d: "d", w: "w", M: "M", y: "y" } as const)[found[2] ?? ""]
          return found === null || unit === undefined ? { type: "date" as const, text: task.end } : { type: "duration" as const, value: Number(found[1]), unit }
        })()
        : "until" in task.end
        ? { type: "until", ids: task.end.until }
        : { type: "duration", value: task.end.days, unit: "d" }
      return {
        name: task.name,
        ...(task.id === undefined ? {} : { id: task.id }),
        ...(task.start === undefined ? {} : { start: typeof task.start === "string" ? { type: "date" as const, text: task.start } : { type: "after" as const, ids: task.start.after } }),
        end,
        ...(task.active === true ? { active: true } : {}),
        ...(task.done === true ? { done: true } : {}),
        ...(task.crit === true ? { crit: true } : {}),
        ...(task.milestone === true ? { milestone: true } : {}),
        ...(task.vert === true ? { vert: true } : {}),
        ...(task.link === undefined ? {} : { link: task.link })
      }
    })
  })),
  ...(spec.options === undefined ? {} : { options: spec.options })
})

// ---------------------------------------------------------------------------------------------- reading the model

/**
 * Every task in order, each with where it is in the model.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const flat = (model: Model): ReadonlyArray<Readonly<{ task: Task; section: number; index: number }>> =>
  model.sections.flatMap((section, s) => section.tasks.map((task, index) => ({ task, section: s, index })))

/**
 * Each task's id: the one it has, or "task1", "task2" counting the tasks that have none.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const idsOf = (model: Model): ReadonlyArray<string> => {
  let counted = 0
  return flat(model).map(({ task }) => (task.id !== undefined ? task.id : `task${++counted}`))
}

/** The date a `YYYY-MM-DD` text is, in UTC. */
const dayOf = (text: string): DateTime.Utc | undefined => {
  const found = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text.trim())
  if (found === null) return undefined
  const date = dateAt(Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3])))
  return date !== undefined && isoDate(date) === text.trim() ? date : undefined
}

/** A date's time, in milliseconds since 1970 began, and NaN for a date there is none of. */
const timeOf = (date: DateTime.Utc | undefined): number => (date === undefined ? NaN : DateTime.toEpochMillis(date))

/**
 * A task whose dates `schedule` can't work out: the task's index, the problem's code and its words.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Issue = Readonly<{
  task: number
  code: "date-invalid" | "id-unknown" | "end-unreadable" | "excluded-always" | "too-much-work" | "never-starts"
  message: string
}>

/**
 * A task's dates as `schedule` works them out: its id, its start and end, and where its bar ends when excluded days
 * pushed it out.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Scheduled = Readonly<{
  id: string
  /** Milliseconds since the epoch, in UTC; left out when the task waits on one that never resolves. */
  start?: number
  end?: number
  /** Where the bar ends when excluded days pushed the end out; left out when the end was given as a date. */
  shownEnd?: number
}>

/**
 * What `schedule` gives: each task's dates, the date tasks with nothing to follow start on, and the issues it found.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Schedule = Readonly<{
  tasks: ReadonlyArray<Scheduled>
  /** The date tasks with nothing to follow start on. */
  today: number
  issues: ReadonlyArray<Issue>
}>

const WORK_LIMIT = 4e8
const DAY_STEP = 400
const DATED_STEP = 200
const FORMAT_STEP = 400
const RE_NUMERIC_FORMAT = /^[YMDHhmsSZXx\-/.:, T]*$/
const RE_DIGITS = /^\d+$/
const DAY_NAMES = new Set(WEEKDAYS.map((day) => day.toLowerCase()))

/** What JavaScript's own date parser accepts that matters here, in UTC: ISO dates and times, and `YYYY/MM/DD`. */
const looseDate = (text: string): DateTime.Utc | undefined => {
  const found = /^(\d{4})[-/](\d\d?)[-/](\d\d?)(?:[T ](\d\d?):(\d\d)(?::(\d\d)(?:\.(\d+))?)?)?\s*(Z|[+-]\d\d:?\d\d)?$/.exec(text)
  if (found === null) return undefined
  const offset = found[8] === undefined || found[8] === "Z" ? 0 : (found[8].startsWith("-") ? -1 : 1) * (Number(found[8].slice(1, 3)) * 60 + Number(found[8].slice(-2)))
  const date = dateAt(
    Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3]), Number(found[4] ?? 0), Number(found[5] ?? 0), Number(found[6] ?? 0), Math.floor(Number(`0.${found[7] ?? 0}`) * 1000)) - offset * 60000
  )
  if (date === undefined) return undefined
  const [year, month, dayOfMonth, hour, minute, second] = [found[1], found[2], found[3], found[4] ?? "0", found[5] ?? "0", found[6] ?? "0"].map(Number)
  // JavaScript reads an ISO date only when its month, day and time exist, so 2020-00-10 and 2020-02-30 are no dates.
  if ((month ?? 0) < 1 || (month ?? 0) > 12 || (dayOfMonth ?? 0) < 1 || (hour ?? 0) > 24 || (minute ?? 0) > 59 || (second ?? 0) > 59) return undefined
  const days = DateTime.getPartUtc(DateTime.makeUnsafe(Date.UTC(year ?? 0, month ?? 1, 0)), "day")
  return (dayOfMonth ?? 0) > days ? undefined : date
}

const EPOCH = DateTime.makeUnsafe(0)

/** The first date any task is written to start on, which a chart with no today uses for it. */
const firstDate = (model: Model): DateTime.Utc | undefined => {
  const template = (model.dateFormat ?? "").trim()
  let first: DateTime.Utc | undefined
  for (const { task } of flat(model)) {
    if (task.start?.type !== "date") continue
    const parsed = parseStrict(task.start.text.trim(), template, EPOCH) ?? looseDate(task.start.text.trim())
    if (parsed !== undefined && (first === undefined || DateTime.isLessThan(parsed, first))) first = parsed
  }
  return first
}

const exclusionConfig = (model: Model, template: string) => {
  const includes = new Set(model.includes ?? [])
  const excludes = new Set(model.excludes ?? [])
  const weekendStart = model.weekend === "friday" ? 5 : 6
  const weekends = excludes.has("weekends")
  const excludedDays = WEEKDAYS.map((name, day) => {
    const iso = day || 7
    return (weekends && (iso === weekendStart || iso === weekendStart + 1)) || excludes.has(name.toLowerCase())
  })
  let datedTokens = includes.size > 0 || !RE_NUMERIC_FORMAT.test(template)
  for (const token of excludes) if (token !== "weekends" && !DAY_NAMES.has(token)) datedTokens = true
  return { includes, excludes, excludedDays, datedTokens }
}

/**
 * The tasks' dates, worked out the way Mermaid works them out, in UTC and with nothing read from a clock.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const schedule = (model: Model): Schedule => {
  const tasks = flat(model).map(({ task }) => task)
  const ids = idsOf(model)
  const ref = (model.today === undefined ? undefined : dayOf(model.today)) ?? firstDate(model) ?? EPOCH
  const today = DateTime.toEpochMillis(ref)
  const template = (model.dateFormat ?? "").trim()
  const issues: Array<Issue> = []
  const reported = new Set<string>()
  const report = (task: number, code: Issue["code"], message: string): void => {
    const key = `${task}:${code}:${message}`
    if (reported.has(key)) return
    reported.add(key)
    issues.push({ task, code, message })
  }

  const byId = new Map<string, number>()
  ids.forEach((id, index) => byId.set(id, index))
  const start: Array<number | undefined> = tasks.map(() => undefined)
  const end: Array<number | undefined> = tasks.map(() => undefined)
  const shownEnd: Array<number | undefined> = tasks.map(() => undefined)
  const processed: Array<boolean> = tasks.map(() => false)
  const manual: Array<boolean> = tasks.map(() => false)
  const { includes, excludes, excludedDays, datedTokens } = exclusionConfig(model, template)

  let work = 0
  let stopped = false
  const spend = (units: number): boolean => {
    work += units
    if (work > WORK_LIMIT) stopped = true
    return !stopped
  }

  const excluded = (date: DateTime.Utc): boolean => {
    const weekday = excludedDays[DateTime.getPartUtc(date, "weekDay")] ?? false
    if (!datedTokens) return weekday
    const dateOnly = isoDate(date)
    let formatted: string | undefined = dateOnly
    if (!spend(DATED_STEP)) return false
    if (template !== "YYYY-MM-DD") {
      if (!spend(FORMAT_STEP + template.length * 8)) return false
      formatted = format(date, template)
    }
    const listed = (set: Set<string>): boolean => set.has(dateOnly) || (formatted !== undefined && set.has(formatted))
    if (listed(includes)) return false
    return weekday || listed(excludes)
  }

  const parse = (text: string, pattern: string): DateTime.Utc | undefined => {
    if (!spend((pattern.length + 1) * (text.length + 1))) return undefined
    return parseStrict(text, pattern, ref)
  }

  // The time a task starts at. It is NaN where the task it follows ends past the end of JavaScript's time.
  const startOf = (task: Task, index: number): number | undefined => {
    const written = task.start
    if (written === undefined) return index === 0 ? today : end[index - 1]
    if (written.type === "after") {
      let latest: number | undefined
      for (const id of written.ids) {
        const found = byId.get(id)
        if (found === undefined) {
          report(index, "id-unknown", `after names "${id}", which is no task`)
          continue
        }
        if (latest === undefined || (end[found] ?? -Infinity) > (end[latest] ?? -Infinity)) latest = found
      }
      return latest === undefined ? today : end[latest]
    }
    const text = written.text.trim()
    if ((template === "x" || template === "X") && RE_DIGITS.test(text)) {
      const date = dateAt(Number(text))
      if (date === undefined) {
        report(index, "date-invalid", `"${text}" is not a date`)
        return undefined
      }
      return DateTime.toEpochMillis(date)
    }
    const parsed = parse(text, template) ?? (stopped ? undefined : looseDate(text))
    if (stopped) return undefined
    if (parsed === undefined) {
      report(index, "date-invalid", `"${text}" is not a date in the "${template}" format`)
      return undefined
    }
    return DateTime.toEpochMillis(parsed)
  }

  // The time a task that starts at `from` ends at, and NaN where it has none.
  const endOf = (task: Task, index: number, from: number): number => {
    const written = task.end
    if (written.type === "until") {
      let earliest: number | undefined
      for (const id of written.ids) {
        const found = byId.get(id)
        if (found === undefined) {
          report(index, "id-unknown", `until names "${id}", which is no task`)
          continue
        }
        if (earliest === undefined || (start[found] ?? Infinity) < (start[earliest] ?? Infinity)) earliest = found
      }
      return earliest === undefined ? today : (start[earliest] ?? NaN)
    }
    if (written.type === "date") {
      const parsed = parse(written.text.trim(), template)
      if (stopped) return from
      if (parsed !== undefined) return timeOf(model.inclusiveEndDates === true ? addDays(parsed, 1) : parsed)
      report(index, "date-invalid", `"${written.text.trim()}" is not a date in the "${template}" format`)
      return from
    }
    if (written.type === "duration") {
      const began = dateAt(from)
      const finish = began === undefined ? undefined : add(began, written.value, written.unit)
      return finish === undefined ? from : DateTime.toEpochMillis(finish)
    }
    report(index, "end-unreadable", `"${written.text.trim()}" is neither a date nor a duration such as 3d`)
    return from
  }

  const clip = (index: number): void => {
    if (excludes.size === 0 || manual[index] === true) return
    const first = start[index]
    const last = end[index]
    if (first === undefined || last === undefined) return
    const began = dateAt(first)
    let cursor = began === undefined ? undefined : addDays(began, 1)
    let finish = dateAt(last)
    const most = timeOf(finish === undefined ? undefined : addDays(finish, 10000))
    let invalid = false
    let shown: number | null = null
    while (!stopped && cursor !== undefined && finish !== undefined && DateTime.isLessThanOrEqualTo(cursor, finish)) {
      if (!spend(DAY_STEP)) return
      if (!invalid) shown = DateTime.toEpochMillis(finish)
      invalid = excluded(cursor)
      if (stopped) return
      if (invalid) {
        finish = addDays(finish, 1)
        if (timeOf(finish) > most) {
          report(index, "excluded-always", "Every day after it is excluded, so it never ends")
          return
        }
      }
      cursor = addDays(cursor, 1)
    }
    end[index] = timeOf(finish)
    shownEnd[index] = shown === null ? undefined : shown
  }

  const compile = (task: Task, index: number): void => {
    const here = startOf(task, index)
    if (stopped) return
    start[index] = here
    if (here === undefined) return
    const finish = endOf(task, index, here)
    if (stopped || Number.isNaN(finish)) return
    end[index] = finish
    processed[index] = true
    manual[index] = task.end.type === "date" && parseStrict(task.end.text.trim(), "YYYY-MM-DD", ref) !== undefined
    clip(index)
  }

  let all = false
  for (let round = 0; round < 11 && !all && !stopped; round++) {
    if (round > 0) {
      reported.clear()
      issues.length = 0
    }
    all = true
    for (let index = 0; index < tasks.length && !stopped; index++) {
      const task = tasks[index]
      if (task === undefined) continue
      compile(task, index)
      all = all && processed[index] === true
    }
  }
  if (stopped) {
    tasks.forEach((_task, index) => report(index, "too-much-work", "The chart takes too much work to schedule"))
  } else {
    tasks.forEach((_task, index) => {
      if (start[index] === undefined || end[index] === undefined) {
        const waits = tasks[index]?.start?.type === "after" ? "waits on a task that never ends" : "has no start"
        report(index, "never-starts", `The task ${waits}`)
      }
    })
  }
  const out: Array<Scheduled> = tasks.map((_task, index) => {
    const s = start[index]
    const e = end[index]
    const shown = shownEnd[index]
    return {
      id: ids[index] ?? "",
      ...(s === undefined || !Number.isFinite(s) ? {} : { start: s }),
      ...(e === undefined || !Number.isFinite(e) ? {} : { end: e }),
      ...(shown === undefined || !Number.isFinite(shown) ? {} : { shownEnd: shown })
    }
  })
  return { tasks: out, today, issues }
}

/**
 * Whether a day is left out of the chart's work, under the model's `excludes` and `includes`.
 *
 * @stability stable
 * @category predicates
 * @since 0.1.0
 */
export const isExcluded = (model: Model, date: DateTime.Utc): boolean => {
  const excludes = new Set(model.excludes ?? [])
  const includes = new Set(model.includes ?? [])
  const weekendStart = model.weekend === "friday" ? 5 : 6
  const weekDay = DateTime.getPartUtc(date, "weekDay")
  const day = weekDay || 7
  const weekday = (excludes.has("weekends") && (day === weekendStart || day === weekendStart + 1)) || excludes.has((WEEKDAYS[weekDay] ?? "").toLowerCase())
  const template = (model.dateFormat ?? "").trim()
  const dateOnly = isoDate(date)
  const formatted = template === "YYYY-MM-DD" || template === "" ? dateOnly : format(date, template)
  const listed = (set: Set<string>): boolean => set.has(dateOnly) || (formatted !== undefined && set.has(formatted))
  if (listed(includes)) return false
  return weekday || listed(excludes)
}

export { parseStrict, format, add } from "../internal/types/GanttDates.ts"

const pictureTitle = (model: Model): string => {
  const title = Label.saying(model.title)
  return title === undefined ? Prose.titleOf("Gantt chart", model.accTitle) : Entities.decode(title)
}

// ---------------------------------------------------------------------------------------------- checks

/**
 * Everything wrong with the plan, each problem with its fix: no tasks, a task with no name, an id used twice or
 * naming no task, a date, an end or a today it can't read, a negative duration, a marker that is a milestone, and the
 * dates `schedule` can't work out.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const check = (model: Model): ReadonlyArray<Problem.Problem> => {
  const found: Array<Problem.Problem> = []
  const tasks = flat(model)
  const ids = idsOf(model)
  const where = (index: number): string => {
    const at = tasks[index]
    return at === undefined ? "sections" : `sections[${at.section}].tasks[${at.index}]`
  }
  if (tasks.length === 0) {
    found.push(Problem.make({
      code: "no-tasks",
      severity: "warning",
      path: "sections",
      what: "The chart has no tasks",
      why: "There are no bars to draw",
      fix: "Add a task with a start and an end or duration"
    }))
  }
  const seen = new Set<string>()
  ids.forEach((id, index) => {
    if (tasks[index]?.task.id !== undefined && seen.has(id)) {
      found.push(Problem.make({
        code: "id-twice",
        severity: "warning",
        path: `${where(index)}.id`,
        what: `The id "${id}" is on two tasks`,
        why: "`after` and `until` mean the later one",
        fix: "Give each task its own id"
      }))
    }
    seen.add(id)
  })
  tasks.forEach(({ task }, index) => {
    if (task.name.trim() === "") {
      found.push(Problem.make({ code: "task-unnamed", severity: "warning", path: `${where(index)}.name`, what: "A task has no name", why: "Its bar has no words on it", fix: "Give the task a name" }))
    }
    const refs: ReadonlyArray<readonly ["start" | "end", ReadonlyArray<string>]> = [
      ["start", task.start?.type === "after" ? task.start.ids : []],
      ["end", task.end.type === "until" ? task.end.ids : []]
    ]
    // A name that names no task is changed to the nearest other task's, where one is near.
    const others = ids.filter((_, at) => at !== index)
    for (const [side, list] of refs) {
      list.forEach((id, at) => {
        if (ids.includes(id)) return
        const near = Problem.closest(id, others)
        found.push(Problem.make({
          code: "id-unknown",
          severity: "warning",
          path: `${where(index)}.${side}`,
          what: `The task "${task.name}" names "${id}", which is no task`,
          why: "It is left out, and the task starts or ends today if no other is named",
          fix: Option.match(near, {
            onNone: () => (ids.length === 0 ? "Give a task that id" : `Name a task: ${Problem.quoted(ids)}`),
            onSome: (name) => `Change it to \`"${name}"\`, or give a task the id \`"${id}"\``
          }),
          ...Option.match(near, { onNone: () => ({}), onSome: (value) => ({ change: Problem.set(`${where(index)}.${side}.ids[${at}]`, value) }) })
        }))
      })
    }
    if (task.end.type === "duration" && !(task.end.value >= 0)) {
      found.push(Problem.make({
        code: "duration-negative",
        severity: "warning",
        path: `${where(index)}.end`,
        what: `The task "${task.name}" lasts ${task.end.value} ${task.end.unit}`,
        why: "A task can't end before it starts",
        fix: "Give a duration of zero or more"
      }))
    }
    if (task.vert === true && task.milestone === true) {
      found.push(Problem.make({
        code: "vert-milestone",
        severity: "warning",
        path: `${where(index)}.vert`,
        what: `The task "${task.name}" is both a vertical marker and a milestone`,
        why: "A marker has no row for a diamond",
        fix: "Make it one or the other"
      }))
    }
  })
  if (model.todayMarker !== undefined && model.today !== undefined && dayOf(model.today) === undefined) {
    found.push(Problem.make({
      code: "today-invalid",
      severity: "warning",
      path: "today",
      what: `The today date "${model.today}" isn't written as YYYY-MM-DD`,
      why: "The chart is drawn with no today",
      fix: "Write it as YYYY-MM-DD"
    }))
  }
  const issues = schedule(model).issues
  for (const issue of issues) {
    const at = where(issue.task)
    const name = tasks[issue.task]?.task.name ?? ""
    if (issue.code === "date-invalid") {
      found.push(Problem.make({
        code: "date-invalid",
        path: at,
        what: `The task "${name}": ${issue.message}`,
        why: "It has no place on the axis, so it isn't drawn as a bar",
        fix: `Write the date as ${model.dateFormat === undefined || model.dateFormat === "" ? "the chart's date format says" : `\`${model.dateFormat}\``}`
      }))
    } else if (issue.code === "end-unreadable") {
      found.push(Problem.make({
        code: "end-unreadable",
        severity: "warning",
        path: `${at}.end`,
        what: `The task "${name}": ${issue.message}`,
        why: "The task is drawn with no length",
        fix: "Write the end as a date, or a duration such as 3d, 2w or 12h"
      }))
    } else if (issue.code === "excluded-always") {
      found.push(Problem.make({
        code: "excluded-always",
        path: at,
        what: `The task "${name}": ${issue.message}`,
        why: "A chart can't put its end anywhere",
        fix: "Leave some days that are not excluded"
      }))
    } else if (issue.code === "too-much-work") {
      found.push(Problem.make({ code: "too-much-work", path: at, what: issue.message, why: "Nothing can be drawn from it", fix: "Shorten the chart, or exclude fewer days" }))
    } else if (issue.code === "never-starts") {
      found.push(Problem.make({
        code: "never-starts",
        severity: "warning",
        path: at,
        what: `The task "${name}": ${issue.message}`,
        why: "It gets no bar, and its name is written at the left of its row",
        fix: "Give it a start date, or make the tasks it waits on end"
      }))
    }
  }
  return found.filter((problem, index) => found.findIndex((other) => other.code === problem.code && other.path === problem.path && other.what === problem.what) === index)
}

// ---------------------------------------------------------------------------------------------- drawing

const WIDTH = 800
const MIN_PLOT = 240
const LABEL_GAP = 8
const PRESS = 24
const BREAK = /<br\s*\/?>/gi

const plain = (text: string, size: number, measure: Measure.Measure, maxWidth = Infinity, weight?: number, icons?: Label.Icons): Words =>
  Label.layout([{ text }], { size, measure, maxWidth, align: "middle", icons, ...(weight === undefined ? {} : { weight }) })

/** A task's name on one row: only its first line is kept. */
const oneLine = (raw: string, size: number, measure: Measure.Measure): Words => {
  const words = plain(raw.replace(BREAK, " ").replace(/\r?\n/g, " "), size, measure)
  const first = words.lines[0]
  return words.lines.length <= 1 || first === undefined ? words : { ...words, lines: [first], width: first.width, height: words.lineHeight }
}

type Bar = {
  readonly index: number
  readonly task: Task
  readonly id: string
  readonly key: string
  readonly label: Words
  readonly row: number
  readonly x0: number
  readonly x1: number
  readonly labelX: number
  readonly inside: boolean
  readonly scheduled: boolean
}

type IndexedEntry = Readonly<{ section: number; index: number; task: Task; flatIndex: number }>

const assignGanttRows = (
  rowTasks: ReadonlyArray<IndexedEntry>,
  compact: boolean,
  sectionName: (section: number) => string,
  scheduled: (index: number) => boolean,
  when: ReadonlyArray<Scheduled>
): Readonly<{ rowOf: ReadonlyMap<number, number>; rowSection: ReadonlyArray<string> }> => {
  const rowOf = new Map<number, number>()
  const rowSection: Array<string> = []
  if (compact) {
    const groups = new Map<string, Array<number>>()
    for (const entry of rowTasks) {
      const name = sectionName(entry.section)
      const group = groups.get(name)
      if (group !== undefined) group.push(entry.flatIndex)
      else groups.set(name, [entry.flatIndex])
    }
    for (const [name, group] of groups) {
      const offset = rowSection.length
      const sorted = group.filter(scheduled).sort((a, b) => (when[a]?.start ?? 0) - (when[b]?.start ?? 0) || a - b)
      const free: Array<number> = []
      for (const index of sorted) {
        const began = when[index]?.start ?? 0
        let row = 0
        while (row < free.length && began < (free[row] ?? 0)) row++
        free[row] = when[index]?.end ?? 0
        rowOf.set(index, offset + row)
      }
      let rows = free.length
      for (const index of group) if (!rowOf.has(index)) rowOf.set(index, offset + rows++)
      for (let i = 0; i < Math.max(rows, 1); i++) rowSection.push(name)
    }
  } else {
    for (const entry of rowTasks) {
      rowOf.set(entry.flatIndex, rowSection.length)
      rowSection.push(sectionName(entry.section))
    }
  }
  return { rowOf, rowSection }
}

const drawGanttExcluded = (
  model: Model,
  start: number,
  stop: number,
  left: number,
  right: number,
  plotTop: number,
  plotHeight: number,
  x: (t: number) => number
): ReadonlyArray<Mark> => {
  // Excluded days, as Mermaid marks them: a day at a time from the first task's start, and not at all when the
  // chart spans more than five years.
  const excludedMarks: Array<Mark> = []
  const first = DateTime.makeUnsafe(start)
  if (((model.excludes ?? []).length > 0 || (model.includes ?? []).length > 0) && timeOf(add(first, 6, "y")) > stop) {
    let from: DateTime.Utc | undefined
    let to: DateTime.Utc | undefined
    const flush = (): void => {
      if (from === undefined || to === undefined) return
      const e0 = Math.max(left, x(DateTime.toEpochMillis(DateTime.startOf(from, "day"))))
      const e1 = Math.min(right, x(DateTime.toEpochMillis(DateTime.endOf(to, "day"))))
      if (e1 > e0) {
        excludedMarks.push({
          id: `excluded:${excludedMarks.length}`,
          role: "excluded",
          of: ["excludes"],
          shape: { type: "box", x: Marks.r(e0), y: Marks.r(plotTop), width: Marks.r(e1 - e0), height: Marks.r(plotHeight) },
          fill: "frame-line",
          opacity: 0.6
        })
      }
      from = undefined
      to = undefined
    }
    for (let day: DateTime.Utc | undefined = first; day !== undefined && DateTime.toEpochMillis(day) <= stop; day = addDays(day, 1)) {
      if (isExcluded(model, day)) {
        from ??= day
        to = day
      } else flush()
    }
    flush()
  }
  return excludedMarks
}

const drawGanttBands = (
  model: Model,
  rowCount: number,
  rowSection: ReadonlyArray<string>,
  categories: ReadonlyMap<string, number>,
  sectionStyles: number,
  sectionLabels: ReadonlyMap<string, Words>,
  topOf: (row: number) => number,
  width: number,
  stacked: boolean
): Readonly<{ bandMarks: ReadonlyArray<Mark>; sectionMarks: ReadonlyArray<Mark> }> => {
  const bandMarks: Array<Mark> = []
  const sectionMarks: Array<Mark> = []
  const firstOf = (name: string): number => {
    const found = model.sections.findIndex((section) => (section.name ?? "") === name)
    return found < 0 ? 0 : found
  }
  const runs: Array<Readonly<{ name: string; row: number; end: number }>> = []
  for (let row = 0; row < rowCount; ) {
    const name = rowSection[row] ?? ""
    let end = row + 1
    while (end < rowCount && rowSection[end] === name) end++
    runs.push({ name, row, end })
    row = end
  }
  // A run is named by its section's name, and a second run of one section with #2.
  const runIds = Parts.named(runs.map((run) => run.name))
  runs.forEach(({ name, row, end }, run) => {
    const index = (categories.get(name) ?? 0) % sectionStyles
    const y = topOf(row)
    const h = topOf(end) - y
    const of: Of = ["sections", firstOf(name)]
    if (categories.size > 1 || name !== "") {
      bandMarks.push({
        id: `band:${runIds[run]}`,
        role: "section-band",
        kind: `section-${index}`,
        of,
        shape: { type: "box", x: 0, y: Marks.r(y), width, height: Marks.r(h) },
        fill: index % 2 === 0 ? "frame-bg" : "none"
      })
    }
    const words = sectionLabels.get(name)
    if (words !== undefined && name !== "") {
      sectionMarks.push(Text.mark(`section:${runIds[run]}`, "section-label", [...of, "name"], { ...words, align: "start" }, { x: Frame.PAD + 8, top: stacked ? y + 6 : y + h / 2 - words.height / 2, ink: "fg" }))
    }
  })
  return { bandMarks, sectionMarks }
}

const drawGanttTasks = (
  bars: ReadonlyArray<Bar>,
  all: ReadonlyArray<Readonly<{ section: number; index: number; task: Task }>>,
  middleOf: (row: number) => number,
  stacked: boolean,
  rowHeight: number,
  barHeight: number
): ReadonlyArray<Mark> => {
  const taskMarks: Array<Mark> = []
  for (const bar of bars) {
    const task = bar.task
    const at = all[bar.index]
    const of: Of = ["sections", at?.section ?? 0, "tasks", at?.index ?? 0]
    const cy = middleOf(bar.row)
    // Stacked, the name sits on its own line over the bar.
    const labelY = stacked ? cy - rowHeight / 2 - bar.label.height - 2 : cy - bar.label.height / 2
    const state = task.active === true ? "active" : task.done === true ? "done" : ""
    const kind = !bar.scheduled ? "unscheduled" : task.milestone === true ? "milestone" : task.crit === true ? "crit" : state === "" ? "normal" : state
    const link = task.link === undefined ? undefined : Sanitize.href(task.link)
    const words = bar.label
    if (!bar.scheduled) {
      taskMarks.push(Text.mark(`task:${bar.key}:label`, "task-label", of, words, { x: bar.labelX, middle: cy, kind, ink: "muted" }))
      continue
    }
    const tone = task.crit === true ? "series-4" : "series-1"
    const fill = state === "done" ? "raised" : tone
    const stroke = state === "done" && task.crit !== true ? "line" : tone
    const style = state === "active" ? { "fill-opacity": "0.25" } : undefined
    const base = `task:${bar.key}`
    if (task.milestone === true) {
      const cx = (bar.x0 + bar.x1) / 2
      const r = barHeight / 2
      taskMarks.push({
        id: base,
        role: "task",
        kind,
        of,
        shape: { type: "path", segments: [["M", cx, cy - r], ["L", cx + r, cy], ["L", cx, cy + r], ["L", cx - r, cy], ["Z"]] },
        fill,
        stroke,
        strokeWidth: 1,
        ...(style === undefined ? {} : { style })
      })
    } else {
      taskMarks.push({
        id: base,
        role: "task",
        kind,
        of,
        shape: { type: "box", x: Marks.r(bar.x0), y: Marks.r(cy - barHeight / 2), width: Marks.r(bar.x1 - bar.x0), height: barHeight, radius: 3 },
        fill,
        stroke,
        strokeWidth: 1,
        ...(style === undefined ? {} : { style })
      })
    }
    const solid = bar.inside && state === ""
    taskMarks.push(Text.mark(`${base}:label`, "task-label", of, words, { x: bar.labelX, top: labelY, kind, ink: solid ? "bg" : state === "done" && !bar.inside ? "muted" : "fg" }))
    const w = Math.max(bar.x1 - bar.x0, PRESS)
    // Stacked, a press takes the name over the bar as well as the bar.
    const t0 = stacked ? Math.min((bar.x0 + bar.x1) / 2 - w / 2, bar.labelX - words.width / 2) : (bar.x0 + bar.x1) / 2 - w / 2
    const t1 = stacked ? Math.max((bar.x0 + bar.x1) / 2 + w / 2, bar.labelX + words.width / 2) : t0 + w
    const tTop = stacked ? labelY - 2 : cy - rowHeight / 2
    taskMarks.push({
      id: `${base}:target`,
      role: "task-target",
      of,
      shape: { type: "box", x: Marks.r(t0), y: Marks.r(tTop), width: Marks.r(t1 - t0), height: Marks.r(cy + rowHeight / 2 - tTop) },
      fill: "none",
      stroke: "none",
      press: true,
      title: Entities.decode(task.name),
      ...(link === undefined ? {} : { link: { href: link } })
    })
  }
  return taskMarks
}

const drawGanttToday = (
  model: Model,
  start: number,
  stop: number,
  plotTop: number,
  plotBottom: number,
  gridLead: number,
  x: (t: number) => number
): ReadonlyArray<Mark> => {
  const todayMarks: Array<Mark> = []
  const todayIs = model.today === undefined ? undefined : dayOf(model.today)
  const todayAt = todayIs === undefined ? undefined : DateTime.toEpochMillis(todayIs)
  if (todayAt !== undefined && model.todayMarker !== "off" && todayAt >= start && todayAt <= stop && stop > start) {
    const tx = x(todayAt)
    const top = plotTop - gridLead
    const styled = model.todayMarker === undefined || model.todayMarker === "" ? undefined : Sanitize.style(model.todayMarker.split(",")).style
    const hasStyle = styled !== undefined && Object.keys(styled).length > 0
    todayMarks.push({
      id: "today",
      role: "today",
      of: ["today"],
      shape: { type: "path", segments: [["M", tx, top], ["L", tx, plotBottom]] },
      stroke: "series-1",
      strokeWidth: 2,
      ...(hasStyle ? { style: styled } : {})
    })
    if (!hasStyle) {
      todayMarks.push({
        id: "today:flag",
        role: "today-flag",
        of: ["today"],
        shape: { type: "path", segments: [["M", tx - 4, top - 5], ["L", tx + 4, top - 5], ["L", tx, top + 1], ["Z"]] },
        fill: "series-1"
      })
    }
  }
  return todayMarks
}

const drawGanttAxisAndVerts = (
  model: Model,
  verts: ReadonlyArray<IndexedEntry>,
  when: ReadonlyArray<Scheduled>,
  keys: ReadonlyArray<string>,
  start: number,
  stop: number,
  plotWidth: number,
  plotTop: number,
  plotBottom: number,
  gridLead: number,
  tickSize: number,
  tickHeight: number,
  labelSize: number,
  sampleWidth: number,
  topAxis: boolean,
  measure: Measure.Measure,
  tickLabel: (t: number) => string,
  x: (t: number) => number,
  initialExtent: number
) => {
  const interval = model.tickInterval ?? ""
  const weekday = model.weekday ?? "sunday"
  const count = Math.max(2, Math.min(10, Math.floor(plotWidth / (sampleWidth + 24))))
  const ticks = intervalTicks(interval, weekday, start, stop, Math.ceil(plotWidth / 3)) ?? autoTicks(start, stop, count)

  const grid: Array<readonly ["M" | "L", number, number]> = []
  const tickMarks: Array<Mark> = []
  let extent = initialExtent
  let lastRight = -Infinity
  let lastLabel = ""
  const bottomY = plotBottom + tickHeight / 2 + 2
  const topY = plotTop - gridLead - tickHeight / 2 - 2
  ticks.forEach((t) => {
    const tx = x(t)
    grid.push(["M", tx, plotTop - gridLead], ["L", tx, plotBottom])
    const text = tickLabel(t)
    const width = measure(text, { size: tickSize })
    if (tx - width / 2 < lastRight + 8 || text === lastLabel) return
    lastRight = tx + width / 2
    lastLabel = text
    extent = Math.max(extent, lastRight)
    const words = plain(text, tickSize, measure)
    const place = (y: number, role: string, id: string): Mark => Text.mark(id, role, ["tickInterval"], words, { x: tx, middle: y, ink: "muted" })
    tickMarks.push(place(bottomY, "tick-label", `tick:${tickMarks.length}`))
    if (topAxis) tickMarks.push(place(topY, "tick-label", `tick-top:${tickMarks.length}`))
  })

  const vertMarks: Array<Mark> = []
  const vertEnds: Array<number> = []
  const vertTop = plotBottom + tickHeight + 4
  const vertLine = Math.round(labelSize * 1.5)
  for (const entry of [...verts].sort((a, b) => (when[a.flatIndex]?.start ?? 0) - (when[b.flatIndex]?.start ?? 0))) {
    const vx = x(when[entry.flatIndex]?.start ?? 0)
    const words = oneLine(entry.task.name, labelSize, measure)
    const cx = Math.max(Frame.PAD + words.width / 2, vx)
    let line = 0
    while (line < vertEnds.length && cx - words.width / 2 < (vertEnds[line] ?? 0) + 8) line++
    vertEnds[line] = cx + words.width / 2
    extent = Math.max(extent, vertEnds[line] ?? 0)
    const id = keys[entry.flatIndex] ?? ""
    const of: Of = ["sections", entry.section, "tasks", entry.index]
    vertMarks.push(
      { id: `vert:${id}`, role: "vert-line", of, shape: { type: "path", segments: [["M", vx, plotTop - gridLead], ["L", vx, plotBottom]] }, stroke: "muted", strokeWidth: 1.5, dash: "dashed" },
      Text.mark(`vert:${id}:label`, "vert-label", of, words, { x: cx, top: vertTop + line * vertLine + (vertLine - words.height) / 2, ink: "fg" })
    )
  }
  return { grid, tickMarks, vertMarks, vertHeight: vertEnds.length > 0 ? 4 + vertEnds.length * vertLine : 0, extent }
}

/**
 * The chart drawn. Stacked, for a room too narrow for the names beside the bars, each section's name heads its
 * rows and each task's name is set on its own line over its bar, so the dates take the room's whole width.
 */
const drawIn = (model: Model, options: Type.Drawing | undefined, stacked = false): Readonly<{ marks: ReadonlyArray<Mark>; width: number; height: number }> => {
  const size = options?.size ?? 16
  const measure = options?.measure ?? Measure.DEFAULT
  const o = model.options
  const clamp = (value: number | undefined, min: number, max: number): number | undefined => (value !== undefined && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : undefined)
  const labelSize = clamp(o?.fontSize, 4, 72) ?? Math.round(size * 0.8125)
  const sectionSize = clamp(o?.sectionFontSize, 4, 72) ?? labelSize
  const tickSize = Math.round(size * 0.75)
  const barHeight = clamp(o?.barHeight, 4, 400) ?? Math.round(labelSize * 1.85)
  const barGap = clamp(o?.barGap, 0, 400) ?? Math.round(barHeight / 4)
  const rowHeight = barHeight + barGap
  const sectionStyles = Math.round(clamp(o?.numberSectionStyles, 1, 1000) ?? 4)
  const compact = o?.compact === true && !stacked
  const topAxis = model.topAxis === true

  const all = flat(model)
  const names = idsOf(model)
  const plan = schedule(model)
  const when = plan.tasks
  const scheduled = (index: number): boolean => when[index]?.start !== undefined && when[index]?.end !== undefined
  const indexed: ReadonlyArray<IndexedEntry> = all.map((entry, flatIndex) => ({ ...entry, flatIndex }))
  const rowTasks = indexed.filter((entry) => entry.task.vert !== true)
  const verts = indexed.filter((entry) => entry.task.vert === true && scheduled(entry.flatIndex))

  const sectionName = (section: number): string => model.sections[section]?.name ?? ""
  const categories = new Map<string, number>()
  for (const entry of rowTasks) if (!categories.has(sectionName(entry.section))) categories.set(sectionName(entry.section), categories.size)
  const { rowOf, rowSection } = assignGanttRows(rowTasks, compact, sectionName, scheduled, when)
  const rowCount = rowSection.length

  let start = Infinity
  let stop = -Infinity
  all.forEach((_entry, index) => {
    if (!scheduled(index)) return
    start = Math.min(start, when[index]?.start ?? Infinity)
    stop = Math.max(stop, when[index]?.end ?? -Infinity)
  })
  const hasPlot = start <= stop

  // A title is set as one run, a break in it as written, on as many lines as its room asks, in a room no narrower
  // than the narrowest plot.
  const titleRoom = options?.room === undefined ? Infinity : Math.max(MIN_PLOT / 2, options.room - 2 * Frame.PAD)
  const title = model.title === undefined || model.title === "" ? undefined : Frame.of(plain(model.title, options?.size ?? Frame.SIZE, measure, titleRoom, Frame.WEIGHT))
  const titleHeight = title?.height ?? 0

  if (!hasPlot) {
    const width = Math.ceil(Math.max(title?.words.width ?? 0, 1) + 2 * Frame.PAD)
    const height = Math.ceil(Math.max(title?.words.height ?? 0, 1) + 2 * Frame.PAD)
    return { marks: Frame.marks(title, width), width, height }
  }

  const sectionLabels = new Map<string, Words>()
  let sectionWidth = 0
  for (const name of categories.keys()) {
    // A section's name holds icons, and one the page gives no drawing for is left out, as a label's is in `Label.layout`.
    const words = plain(options?.icons === undefined ? Label.withIcons(name) : name, sectionSize, measure, 180, undefined, options?.icons)
    sectionLabels.set(name, words)
    sectionWidth = Math.max(sectionWidth, words.width)
  }

  const axisFormat = model.axisFormat ?? (model.dateFormat === "D" ? "%d" : "%Y-%m-%d")
  const tickLabel = (t: number): string => timeFormat(axisFormat, DateTime.makeUnsafe(t))
  const sampleWidth = Math.max(measure(tickLabel(start), { size: tickSize }), measure(tickLabel(stop), { size: tickSize }))

  const left = Frame.PAD + (clamp(o?.leftPadding, 0, 2000) ?? Math.max(sectionWidth > 0 && !stacked ? sectionWidth + 24 : 0, sampleWidth / 2))
  const rightPadding = clamp(o?.rightPadding, 0, 2000) ?? Math.max(16, sampleWidth / 2)
  const wanted = clamp(o?.useWidth, 100, 20000) ?? WIDTH
  const room = options?.room
  const target = room !== undefined && room > 0 ? Math.max(Math.min(280, wanted), Math.min(wanted, room)) : wanted
  // Stacked, the names are over the bars and the dates may take the room as it is, down to half the usual least.
  const plotWidth = Math.max(stacked ? MIN_PLOT / 2 : MIN_PLOT, target - left - rightPadding - Frame.PAD)
  const right = left + plotWidth
  const scale = stop > start ? plotWidth / (stop - start) : 0
  const x = (t: number): number => (scale === 0 ? left + plotWidth / 2 : left + (t - start) * scale)

  const tickHeight = Math.round(tickSize * 1.75)
  const topPadding = clamp(o?.topPadding, 0, 2000)
  const gridStart = clamp(o?.gridLineStartPadding, 0, 2000)
  const headHeight = Frame.PAD + titleHeight + (topAxis ? tickHeight : 0)
  const plotTop = Math.max(headHeight, topPadding ?? 0)
  const gridLead = topPadding !== undefined && gridStart !== undefined ? Math.max(0, Math.min(topPadding - gridStart, plotTop - headHeight)) : 0

  // A task's marks are named by its id, or by its name where it has none, as `task1` and on are only places.
  const keys = Parts.named(flat(model).map(({ task }) => task.id ?? task.name))

  const bars: Array<Bar> = []
  let extent = right + rightPadding
  for (const entry of rowTasks) {
    const index = entry.flatIndex
    const task = entry.task
    const words = stacked ? plain(task.name.replace(BREAK, " "), labelSize, measure, right + rightPadding - left) : oneLine(task.name, labelSize, measure)
    const row = rowOf.get(index) ?? 0
    const key = keys[index] ?? ""
    const at = when[index]
    if (at === undefined || at.start === undefined || at.end === undefined) {
      const labelX = left + LABEL_GAP + words.width / 2
      extent = Math.max(extent, labelX + words.width / 2)
      bars.push({ index, task, id: names[index] ?? "", key, label: words, row, x0: NaN, x1: NaN, labelX, inside: false, scheduled: false })
      continue
    }
    let x0 = x(at.start)
    let x1 = Math.max(x(at.shownEnd ?? at.end), x0 + (task.milestone === true ? 0 : 2))
    if (task.milestone === true) {
      const mid = x0 + (x(at.end) - x0) / 2
      x0 = mid - barHeight / 2
      x1 = mid + barHeight / 2
    }
    const inside = !stacked && task.milestone !== true && words.width + 2 * LABEL_GAP <= x1 - x0
    let labelX = (x0 + x1) / 2
    if (stacked) labelX = Math.min(Math.max(x0, left), right + rightPadding - words.width) + words.width / 2
    else if (!inside) {
      const fitsRight = x1 + LABEL_GAP + words.width <= right + rightPadding
      const fitsLeft = x0 - LABEL_GAP - words.width >= left
      labelX = fitsRight || !fitsLeft ? x1 + LABEL_GAP + words.width / 2 : x0 - LABEL_GAP - words.width / 2
      extent = Math.max(extent, labelX + words.width / 2)
    }
    bars.push({ index, task, id: names[index] ?? "", key, label: words, row, x0, x1, labelX, inside, scheduled: true })
  }

  // Each row's top and its bar's middle. Stacked, a section's first row is headed by its name, and each row holds
  // its task's name over its bar.
  const headOf = (row: number): number =>
    stacked && (row === 0 || rowSection[row] !== rowSection[row - 1]) && rowSection[row] !== "" ? (sectionLabels.get(rowSection[row] ?? "")?.height ?? 0) + 10 : 0
  const nameOf = new Map<number, number>()
  if (stacked) for (const bar of bars) nameOf.set(bar.row, Math.max(nameOf.get(bar.row) ?? 0, bar.label.height + 4))
  const tops: Array<number> = []
  let down = plotTop
  for (let row = 0; row < rowCount; row++) {
    tops.push(down)
    down += headOf(row) + (nameOf.get(row) ?? 0) + rowHeight
  }
  const topOf = (row: number): number => tops[row] ?? down
  const middleOf = (row: number): number => topOf(row) + headOf(row) + (nameOf.get(row) ?? 0) + rowHeight / 2
  const plotHeight = rowCount === 0 ? rowHeight : down - plotTop
  const plotBottom = plotTop + plotHeight

  const { grid, tickMarks, vertMarks, vertHeight, extent: finalExtent } = drawGanttAxisAndVerts(
    model, verts, when, keys, start, stop, plotWidth, plotTop, plotBottom, gridLead, tickSize, tickHeight, labelSize, sampleWidth, topAxis, measure, tickLabel, x, extent
  )
  const width = Math.ceil(Math.max(finalExtent, Frame.PAD + (title?.words.width ?? 0)) + Frame.PAD)
  const height = Math.ceil(plotBottom + tickHeight + vertHeight + Frame.PAD)
  const { bandMarks, sectionMarks } = drawGanttBands(model, rowCount, rowSection, categories, sectionStyles, sectionLabels, topOf, width, stacked)
  const excludedMarks = drawGanttExcluded(model, start, stop, left, right, plotTop, plotHeight, x)
  const taskMarks = drawGanttTasks(bars, all, middleOf, stacked, rowHeight, barHeight)
  const todayMarks = drawGanttToday(model, start, stop, plotTop, plotBottom, gridLead, x)

  const axisSegments: Array<readonly ["M" | "L", number, number]> = [["M", left, plotBottom], ["L", right, plotBottom]]
  if (topAxis) axisSegments.push(["M", left, plotTop - gridLead], ["L", right, plotTop - gridLead])
  const marks: Array<Mark> = [
    ...Frame.marks(title, width),
    ...bandMarks,
    ...excludedMarks,
    { id: "grid", role: "grid", of: ["tickInterval"], shape: { type: "path", segments: grid }, stroke: "line-faint", strokeWidth: 1, dash: "dotted" },
    { id: "axis", role: "axis", of: ["axisFormat"], shape: { type: "path", segments: axisSegments }, stroke: "line-faint", strokeWidth: 1 },
    ...vertMarks.filter((mark) => mark.role === "vert-line"),
    ...todayMarks,
    ...taskMarks,
    ...sectionMarks,
    ...tickMarks,
    ...vertMarks.filter((mark) => mark.role === "vert-label")
  ]
  return { marks, width, height }
}

/** The Gantt chart's forms by room: wide, and stacked, in any room the wide chart doesn't fit across. */
const FORMS: ReadonlyArray<Forming.Form> = [{ name: "wide", set: {} }, Forming.fallback({ name: "stacked", set: {} })]

const draw: Type.Type<Model>["draw"] = (model, options) => {
  const drawn = drawIn(model, options, options?.form === "stacked")
  return {
    title: pictureTitle(model),
    width: drawn.width,
    height: drawn.height,
    marks: drawn.marks,
    ...(model.accDescr === undefined ? {} : { description: Label.decode(model.accDescr) })
  }
}

export { timeFormat, autoTicks, intervalTicks } from "../internal/types/GanttAxis.ts"

// ---------------------------------------------------------------------------------------------- words

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`

const UNIT_WORDS: Readonly<Record<Unit, string>> = { ms: "millisecond", s: "second", m: "minute", h: "hour", d: "day", w: "week", M: "month", y: "year" }

const day = (time: number | undefined): string => (time === undefined ? "no date" : isoDate(DateTime.makeUnsafe(time)))

/**
 * The plan in words, as Markdown: its title, how many tasks and sections and the dates they span, the days left out,
 * and each task's dates under its section.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const describe = (model: Model): string => {
  const plan = schedule(model)
  const tasks = flat(model)
  const lines = [Prose.heading(pictureTitle(model)), ""]
  if (model.accDescr !== undefined) lines.push(Label.decode(model.accDescr), "")
  const dated = plan.tasks.filter((task) => task.start !== undefined && task.end !== undefined)
  const first = Math.min(...dated.map((task) => task.start ?? Infinity))
  const last = Math.max(...dated.map((task) => task.end ?? -Infinity))
  lines.push(
    `A plan of ${plural(tasks.length, "task")} in ${plural(model.sections.length, "section")}${dated.length === 0 ? "" : `, from ${day(first)} to ${day(last)}`}.`,
    ""
  )
  const excludes = model.excludes ?? []
  if (excludes.length > 0) lines.push(`Days left out of the work: ${excludes.join(", ")}.`, "")
  let at = 0
  for (const section of model.sections) {
    // A section's name is drawn in plain runs, its codes read and an icon the page has no drawing for left out, and its
    // words say what is drawn.
    if (section.name !== undefined) lines.push(`## ${Entities.decode(Label.withIcons(section.name))}`, "")
    for (const task of section.tasks) {
      const when = plan.tasks[at++]
      const flags = [task.crit === true ? "critical" : "", task.milestone === true ? "milestone" : "", task.vert === true ? "marker" : "", task.active === true ? "active" : "", task.done === true ? "done" : ""].filter((flag) => flag !== "")
      const span = when?.start === undefined || when.end === undefined ? "no dates" : when.start === when.end ? day(when.start) : `${day(when.start)} to ${day(when.end)}`
      const needs = task.start?.type === "after" ? `, after ${task.start.ids.join(" and ")}` : task.end.type === "until" ? `, until ${task.end.ids.join(" or ")}` : ""
      const length = task.end.type === "duration" ? `, ${task.end.value} ${UNIT_WORDS[task.end.unit]}${task.end.value === 1 ? "" : "s"}` : ""
      lines.push(`- ${Entities.decode(task.name)}: ${span}${length}${needs}${flags.length === 0 ? "" : ` (${flags.join(", ")})`}`)
    }
    lines.push("")
  }
  while (lines[lines.length - 1] === "") lines.pop()
  return lines.join("\n")
}

/**
 * The Gantt chart as a type: its name, and the functions over its model that title, check, draw and describe it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const type: Type.Type<Model> = Type.make({
  name: "gantt",
  title: pictureTitle,
  check,
  draw,
  forms: () => FORMS,
  describe
})
