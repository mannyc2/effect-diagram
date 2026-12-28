/**
 * Gantt scheduling and checks, plain: each task's start and end in epoch ms, worked out as Mermaid works them
 * out, and the problems on the way. Type-only imports of the model, so drawing loads no Schema.
 *
 * - No start: the end of the task before (the first task: the chart's today). `after`: the latest end named.
 * - `until`: the earliest start named. References may point forward; up to 11 rounds resolve them.
 * - Excluded days push an end reached by a duration out day by day; the bar is drawn to where it was to end.
 * - Today is the model's `today`, else the earliest start written, else the epoch. No clock is read.
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import { DAY } from "@effect-diagram/scale/Time"
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as String from "effect/String"
import * as Dates from "./dates.ts"
import type { Gantt, Task } from "./model.ts"

/** A task's start and end, and where its bar ends when excluded days pushed the end out. */
export type Planned = Readonly<Record<"start" | "end" | "shownEnd", number | undefined>>
export type Plan = { readonly keys: ReadonlyArray<string>; readonly tasks: ReadonlyArray<Planned> } & {
  readonly today: number
  readonly template: string
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** Work units (a date read, a day stepped) before the plan stops with `gantt/too-much-work`. */
const WORK_LIMIT = 2_000_000
/** Days an end may be pushed before every later day counts as excluded. */
const PUSH_LIMIT = 10_000

const hasRefs = (refs: ReadonlyArray<string> | undefined): refs is ReadonlyArray<string> =>
  refs !== undefined && refs.length > 0

/** A task, and its times as far as they are known. */
type Timed = { readonly t: Task; readonly key: string; readonly at: string } & Record<keyof Planned, number | undefined>
/** What the times are worked out from, the work it took so far, and what this round has to say. */
interface Schedule {
  readonly model: Gantt
  readonly template: string
  readonly excluded: ReturnType<typeof Dates.excluder>
  readonly tasks: ReadonlyArray<Timed>
  readonly byKey: ReadonlyMap<string, Timed>
  readonly report: Map<string, Problem.Problem>
  /** The epoch until it is known. */
  today: number
  work: number
}

const read = (x: Schedule, text: string) => {
  x.work += text.length + x.template.length
  return Dates.parse(String.trim(text), x.template, x.today)
}
const dated = (x: Schedule, text: string) => read(x, text) ?? Dates.loose(text)

const note = ({ report }: Schedule, p: Problem.Problem) => report.set(`${p.at} ${p.code}`, p)
const bad = ({ template }: Schedule, path: string, what: string, tail = "") =>
  Problem.make("gantt/date", path, `${what} is no date in the "${template}" format${tail}`, { expected: template })

/** The model's `today`, else the earliest start written, else the epoch. */
const todayOf = (x: Schedule, problems: Array<Problem.Problem>) => {
  const { today } = x.model
  const given = today === undefined ? undefined : read(x, today)
  const first = Array.reduce(
    x.tasks,
    Infinity,
    (a, { t }) => (t.start === undefined || hasRefs(t.after) ? a : Math.min(a, dated(x, t.start) ?? a))
  )
  if (today !== undefined && given === undefined) {
    problems.push(bad(x, "/today", `today "${today}"`, "; the earliest start is used"))
  }
  return given ?? (Number.isFinite(first) ? first : 0)
}

/** The latest end (after) or earliest start (until) of the tasks named: undefined while one is unknown. */
const bound = ({ byKey, today }: Schedule, ids: ReadonlyArray<string>, of: "end" | "start") => {
  const pick = of === "end" ? Math.max : Math.min
  let out: number | undefined
  for (const id of ids) {
    const named = byKey.get(id)
    if (named === undefined) continue
    const v = named[of]
    if (v === undefined) return undefined
    out = out === undefined ? v : pick(out, v)
  }
  return out ?? today
}

const startOf = (x: Schedule, { at, t }: Timed, before: Timed | undefined): number | undefined => {
  if (hasRefs(t.after)) return bound(x, t.after, "end")
  if (t.start === undefined) return before === undefined ? x.today : before.end
  const v = dated(x, t.start)
  if (v === undefined) note(x, bad(x, `${at}/start`, `start "${t.start}"`))
  return v
}

const endOf = (x: Schedule, { at, key, t }: Timed, from: number): number | undefined => {
  if (hasRefs(t.until)) return bound(x, t.until, "start")
  if (t.end !== undefined) {
    const v = read(x, t.end)
    if (v === undefined) {
      note(x, bad(x, `${at}/end`, `end "${t.end}"`, " and no duration such as 3d; the task ends where it starts"))
    }
    return v === undefined ? from : x.model.inclusiveEndDates === true ? v + DAY : v
  }
  const d = t.duration === undefined ? null : Dates.DURATION.exec(t.duration)
  if (d !== null) return Dates.add(from, Number.parseFloat(d[1] ?? "0"), d[2] ?? "d") ?? from
  if (t.duration === undefined) {
    const fix = [{ op: "add" as const, path: `${at}/duration`, value: "1d", description: "gives it one day" }]
    note(
      x,
      Problem.make("gantt/no-end", at, `task ${key} has no end, duration or until; it ends where it starts`, { fix })
    )
  }
  return from
}

/** Mermaid's fixTaskDates: each excluded day after the start, up to the end, pushes the end a day. */
const push = (x: Schedule, q: Timed) => {
  const { excluded, template, today } = x
  const { at, key, start, t } = q
  let end = q.end
  const dateEnd = t.end !== undefined && Dates.parse(String.trim(t.end), template, today) !== undefined
  if (excluded === undefined || start === undefined || end === undefined || dateEnd) return
  let last: number | undefined
  let invalid = false
  let pushed = 0
  for (let day = start + DAY; day <= end; day += DAY) {
    if (++x.work > WORK_LIMIT) return
    if (!invalid) last = end
    invalid = excluded(day)
    if (invalid) end += DAY
    if (invalid && ++pushed > PUSH_LIMIT) {
      const fix = [{ op: "remove" as const, path: "/excludes" }]
      const message = `every day after task ${key} starts is excluded, so it never ends`
      return void note(x, Problem.make("gantt/excluded-always", at, message, { fix }))
    }
  }
  q.end = end
  q.shownEnd = last
}

/** Every task's times, a round at a time while one waits on a task written after it. */
const rounds = (x: Schedule) => {
  let resolved = false
  for (let round = 0; round < 11 && !resolved && x.work <= WORK_LIMIT; round++) {
    resolved = true
    x.report.clear()
    Array.forEach(x.tasks, (q, i) => {
      if (x.work > WORK_LIMIT) return
      const start = (q.start = startOf(x, q, x.tasks[i - 1]))
      const end = start === undefined ? undefined : endOf(x, q, start)
      if (end === undefined) return void (resolved = false)
      q.end = end
      push(x, q)
    })
  }
}

/** Why a task has no start or no end. */
const unscheduled = ({ at, end, key, start, t }: Timed): ReadonlyArray<Problem.Problem> => {
  if (start !== undefined && end !== undefined) return []
  const why = hasRefs(t.after) && start === undefined
    ? "waits on a task that never ends"
    : hasRefs(t.until)
    ? "ends at a task that never starts"
    : "has no start"
  return [Problem.make("gantt/never-starts", at, `task ${key} ${why}; it is drawn unscheduled`)]
}

const compute = (model: Gantt): Plan => {
  const template = String.trim(model.dateFormat ?? "YYYY-MM-DD")
  const keys = Part.keysOf(model.tasks, { key: "tasks", id: "id" })
  const tasks = Array.map(model.tasks, (t, i): Timed => {
    const key = keys[i] ?? globalThis.String(i)
    return { t, key, at: Part.pointer(["tasks", key]), start: undefined, end: undefined, shownEnd: undefined }
  })
  const byKey = new Map(Array.map(tasks, (q) => [q.key, q]))
  const excluded = Dates.excluder(model, template)
  const x: Schedule = { model, template, excluded, tasks, byKey, report: new Map(), today: 0, work: 0 }
  const problems: Array<Problem.Problem> = []
  x.today = todayOf(x, problems)
  rounds(x)
  problems.push(...x.report.values())
  if (x.work > WORK_LIMIT) {
    const message =
      `the chart takes more than ${WORK_LIMIT} units of work to schedule; the tasks left are drawn unscheduled`
    problems.push(Problem.make("gantt/too-much-work", "/tasks", message))
  }
  problems.push(...Array.flatMap(tasks, unscheduled))
  const planned = Array.map(tasks, ({ end, shownEnd, start }) => ({ start, end, shownEnd }))
  return { keys, template, today: x.today, problems, tasks: planned }
}

export const plan: (model: Gantt) => Plan = /*#__PURE__*/ memoize(compute)

export const TICK_INTERVAL = /^([1-9]\d*)(millisecond|second|minute|hour|day|week|month)$/

/** The type's lint: the plan's problems, then a chart with no tasks, a task with no name, an end before its start. */
export const lint = (model: Gantt): ReadonlyArray<Problem.Problem> => {
  const p = plan(model)
  const out = [...p.problems]
  const drop = (code: Problem.Problem["code"], at: string, message: string) =>
    out.push(Problem.removable(code, at, message))
  if (model.tasks.length === 0) out.push(Problem.make("gantt/no-tasks", "/tasks", "the chart has no tasks"))
  Array.forEach(model.tasks, (t, i) => {
    const at = Part.pointer(["tasks", p.keys[i] ?? globalThis.String(i)])
    const q = p.tasks[i]
    const task = `task ${p.keys[i]}`
    if (!String.hasNonWhitespace(t.name)) out.push(Problem.make("gantt/no-name", `${at}/name`, `${task} has no name`))
    if (q?.start !== undefined && q.end !== undefined && q.end < q.start) {
      out.push(Problem.make("gantt/backwards", at, `${task} ends before it starts`))
    }
    if (t.vert === true && t.milestone === true) {
      out.push(
        Problem.make("gantt/vert-milestone", at, `${task} is a line down the chart and a milestone; drawn as the line`)
      )
    }
    if (t.start !== undefined && hasRefs(t.after)) {
      drop("lossy", `${at}/start`, `${task} has both start and after; after is used`)
    }
  })
  if (model.tickInterval !== undefined && !TICK_INTERVAL.test(model.tickInterval)) {
    const message =
      `tickInterval "${model.tickInterval}" is not a count and a unit (1week, 2day); round steps are drawn`
    drop("gantt/tick-interval", "/tickInterval", message)
  }
  return out
}
