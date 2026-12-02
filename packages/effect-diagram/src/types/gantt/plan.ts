/**
 * Gantt scheduling and checks, plain: each task's start and end in epoch ms, worked out as Mermaid works them
 * out, and the problems on the way. Type-only imports of the model, so drawing loads no Schema.
 *
 * - No start: the end of the task before (the first task: the chart's today). `after`: the latest end named.
 * - `until`: the earliest start named. References may point forward; up to 11 rounds resolve them.
 * - Excluded days push an end reached by a duration out day by day; the bar is drawn to where it was to end.
 * - Today is the model's `today`, else the earliest start written, else the epoch. No clock is read.
 */
import { keysOf, pointer } from "../../internal/keys.ts"
import { DAY } from "../../internal/time.ts"
import type * as Problem from "../../Problem.ts"
import * as Dates from "./dates.ts"
import type { Gantt, Task } from "./model.ts"

export interface Planned {
  readonly key: string
  readonly start?: number | undefined
  readonly end?: number | undefined
  /** Where the bar ends when excluded days pushed the end out. */
  readonly shownEnd?: number | undefined
}

export interface Plan {
  readonly keys: ReadonlyArray<string>
  readonly tasks: ReadonlyArray<Planned>
  readonly today: number
  readonly template: string
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** Work units (a date read, a day stepped) before the plan stops with `gantt/too-much-work`. */
const WORK_LIMIT = 4_000_000
/** Days an end may be pushed before every later day counts as excluded. */
const PUSH_LIMIT = 10_000

const plans = new WeakMap<object, Plan>()

export const plan = (model: Gantt): Plan => {
  const known = plans.get(model)
  if (known !== undefined) return known
  const out = compute(model)
  plans.set(model, out)
  return out
}

const compute = (model: Gantt): Plan => {
  const tasks = model.tasks
  const template = (model.dateFormat ?? "YYYY-MM-DD").trim()
  const keys = keysOf(tasks, { key: "tasks", id: "id" })
  const at = (i: number, ...rest: ReadonlyArray<string | number>) => pointer(["tasks", keys[i]!, ...rest])
  const problems: Array<Problem.Problem> = []
  let work = 0
  const read = (text: string, ref: number): number | undefined => {
    work += text.length + template.length
    return Dates.parse(text.trim(), template, ref)
  }
  let first: number | undefined
  for (const t of tasks) {
    if (t.start === undefined || t.after !== undefined) continue
    const v = read(t.start, 0) ?? Dates.loose(t.start)
    if (v !== undefined && (first === undefined || v < first)) first = v
  }
  const today = (model.today === undefined ? undefined : read(model.today, 0)) ?? first ?? 0
  if (model.today !== undefined && read(model.today, 0) === undefined) {
    problems.push({
      code: "gantt/date",
      severity: "warning",
      at: "/today",
      message: `today "${model.today}" is no date in the "${template}" format; the earliest start is used`,
      expected: template
    })
  }
  const byKey = new Map(keys.map((k, i) => [k, i]))
  const start: Array<number | undefined> = tasks.map(() => undefined)
  const end: Array<number | undefined> = tasks.map(() => undefined)
  const shown: Array<number | undefined> = tasks.map(() => undefined)
  const excluded = Dates.excluder({
    excludes: model.excludes ?? [],
    includes: model.includes ?? [],
    weekend: model.weekend ?? "saturday",
    template
  })
  const report = new Map<string, Problem.Problem>()
  const note = (p: Problem.Problem) => report.set(`${p.at} ${p.code}`, p)
  const startOf = (t: Task, i: number): number | undefined => {
    if (t.after !== undefined && t.after.length > 0) {
      let latest: number | undefined
      for (const id of t.after) {
        const j = byKey.get(id)
        if (j === undefined) continue
        const e = end[j]
        if (e === undefined) return undefined
        if (latest === undefined || e > latest) latest = e
      }
      return latest ?? today
    }
    if (t.start === undefined) return i === 0 ? today : end[i - 1]
    const v = read(t.start, today) ?? Dates.loose(t.start)
    if (v === undefined) {
      note({
        code: "gantt/date",
        severity: "warning",
        at: at(i, "start"),
        message: `start "${t.start}" is no date in the "${template}" format`,
        expected: template
      })
    }
    return v
  }
  const endOf = (t: Task, i: number, from: number): number | undefined => {
    if (t.until !== undefined && t.until.length > 0) {
      let earliest: number | undefined
      for (const id of t.until) {
        const j = byKey.get(id)
        if (j === undefined) continue
        const s = start[j]
        if (s === undefined) return undefined
        if (earliest === undefined || s < earliest) earliest = s
      }
      return earliest ?? today
    }
    if (t.end !== undefined) {
      const v = read(t.end, today)
      if (v !== undefined) return model.inclusiveEndDates === true ? v + DAY : v
      note({
        code: "gantt/date",
        severity: "warning",
        at: at(i, "end"),
        message:
          `end "${t.end}" is neither a date in the "${template}" format nor a duration such as 3d; the task ends where it starts`,
        expected: template
      })
      return from
    }
    if (t.duration !== undefined) {
      const m = Dates.DURATION.exec(t.duration)
      return m === null ? from : Dates.add(from, Number.parseFloat(m[1]!), m[2] as Dates.Unit) ?? from
    }
    note({
      code: "gantt/no-end",
      severity: "warning",
      at: at(i),
      message: `task ${keys[i]} has no end, duration or until; it ends where it starts`,
      fix: [{ op: "add", path: at(i, "duration"), value: "1d", description: "gives it one day" }]
    })
    return from
  }
  // Mermaid's fixTaskDates: each day after the start up to the end that is excluded pushes the end a day.
  const push = (t: Task, i: number) => {
    const s = start[i]
    let e = end[i]
    if (
      excluded === undefined || s === undefined || e === undefined ||
      (t.end !== undefined && Dates.parse(t.end.trim(), "YYYY-MM-DD", today) !== undefined)
    ) return
    let shownEnd: number | undefined
    let invalid = false
    let pushed = 0
    for (let day = s + DAY; day <= e; day += DAY) {
      if (++work > WORK_LIMIT) return
      if (!invalid) shownEnd = e
      invalid = excluded(day)
      if (invalid) {
        e += DAY
        if (++pushed > PUSH_LIMIT) {
          note({
            code: "gantt/excluded-always",
            severity: "warning",
            at: at(i),
            message: `every day after task ${keys[i]} starts is excluded, so it never ends`,
            fix: [{ op: "remove", path: "/excludes" }]
          })
          return
        }
      }
    }
    end[i] = e
    shown[i] = shownEnd
  }
  let resolved = false
  for (let round = 0; round < 11 && !resolved && work <= WORK_LIMIT; round++) {
    resolved = true
    report.clear()
    tasks.forEach((t, i) => {
      if (work > WORK_LIMIT) return
      const s = startOf(t, i)
      start[i] = s
      if (s === undefined) return void (resolved = false)
      const e = endOf(t, i, s)
      if (e === undefined) return void (resolved = false)
      end[i] = e
      push(t, i)
    })
  }
  problems.push(...report.values())
  if (work > WORK_LIMIT) {
    problems.push({
      code: "gantt/too-much-work",
      severity: "warning",
      at: "/tasks",
      message: `the chart takes more than ${WORK_LIMIT} units of work to schedule; the tasks left are drawn unscheduled`
    })
  }
  tasks.forEach((t, i) => {
    if (start[i] !== undefined && end[i] !== undefined) return
    const why = t.after !== undefined && start[i] === undefined
      ? "waits on a task that never ends"
      : t.until !== undefined
      ? "ends at a task that never starts"
      : "has no start"
    problems.push({
      code: "gantt/never-starts",
      severity: "warning",
      at: at(i),
      message: `task ${keys[i]} ${why}; it is drawn unscheduled`
    })
  })
  return {
    keys,
    template,
    today,
    problems,
    tasks: tasks.map((_, i) => ({ key: keys[i]!, start: start[i], end: end[i], shownEnd: shown[i] }))
  }
}

/** The type's lint: the plan's problems, then a chart with no tasks, a task with no name, an end before its start. */
export const lint = (model: Gantt): ReadonlyArray<Problem.Problem> => {
  const p = plan(model)
  const out: Array<Problem.Problem> = [...p.problems]
  if (model.tasks.length === 0) {
    out.push({ code: "gantt/no-tasks", severity: "warning", at: "/tasks", message: "the chart has no tasks" })
  }
  model.tasks.forEach((t, i) => {
    const at = pointer(["tasks", p.keys[i]!])
    if (t.name.trim() === "") {
      out.push({
        code: "gantt/no-name",
        severity: "warning",
        at: `${at}/name`,
        message: `task ${p.keys[i]} has no name`
      })
    }
    const { start, end } = p.tasks[i]!
    if (start !== undefined && end !== undefined && end < start) {
      out.push({ code: "gantt/backwards", severity: "warning", at, message: `task ${p.keys[i]} ends before it starts` })
    }
    if (t.vert === true && t.milestone === true) {
      out.push({
        code: "gantt/vert-milestone",
        severity: "warning",
        at,
        message: `task ${p.keys[i]} is both a line down the chart and a milestone; drawn as the line`
      })
    }
    if (t.start !== undefined && t.after !== undefined) {
      out.push({
        code: "lossy",
        severity: "info",
        at: `${at}/start`,
        message: `task ${p.keys[i]} has both start and after; after is used`,
        fix: [{ op: "remove", path: `${at}/start` }]
      })
    }
  })
  if (model.tickInterval !== undefined && !TICK_INTERVAL.test(model.tickInterval)) {
    out.push({
      code: "gantt/tick-interval",
      severity: "warning",
      at: "/tickInterval",
      message: `tickInterval "${model.tickInterval}" is not a count and a unit (1week, 2day); round steps are drawn`,
      fix: [{ op: "remove", path: "/tickInterval" }]
    })
  }
  return out
}

export const TICK_INTERVAL = /^([1-9]\d*)(millisecond|second|minute|hour|day|week|month)$/
