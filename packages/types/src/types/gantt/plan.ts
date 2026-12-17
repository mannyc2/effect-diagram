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
const WORK_LIMIT = 4_000_000
/** Days an end may be pushed before every later day counts as excluded. */
const PUSH_LIMIT = 10_000

const hasRefs = (refs: ReadonlyArray<string> | undefined): refs is ReadonlyArray<string> =>
  refs !== undefined && refs.length > 0

const compute = (model: Gantt): Plan => {
  const tasks = model.tasks
  const template = String.trim(model.dateFormat ?? "YYYY-MM-DD")
  const keys = Part.keysOf(tasks, { key: "tasks", id: "id" })
  const at = (i: number, ...rest: ReadonlyArray<string>) =>
    Part.pointer(["tasks", keys[i] ?? globalThis.String(i), ...rest])
  const problems: Array<Problem.Problem> = []
  let work = 0
  const read = (
    text: string,
    ref: number
  ) => ((work += text.length + template.length), Dates.parse(String.trim(text), template, ref))
  const dated = (text: string, ref: number) => read(text, ref) ?? Dates.loose(text)
  const bad = (path: string, what: string, tail = "") =>
    Problem.make("gantt/date", path, `${what} is no date in the "${template}" format${tail}`, {
      expected: template
    })
  const given = model.today === undefined ? undefined : read(model.today, 0)
  const first = Array.reduce(
    tasks,
    Infinity,
    (a, t) => (t.start === undefined || hasRefs(t.after) ? a : Math.min(a, dated(t.start, 0) ?? a))
  )
  const today = given ?? (Number.isFinite(first) ? first : 0)
  if (model.today !== undefined && given === undefined) {
    problems.push(bad("/today", `today "${model.today}"`, "; the earliest start is used"))
  }
  const byKey = new Map(Array.map(keys, (k, i) => [k, i]))
  const start: Array<number | undefined> = []
  const end: Array<number | undefined> = []
  const shown: Array<number | undefined> = []
  const excluded = Dates.exclusions(model, template)
  const report = new Map<string, Problem.Problem>()
  const note = (p: Problem.Problem) => report.set(`${p.at} ${p.code}`, p)
  /** The latest end (after) or earliest start (until) of the tasks named: undefined while one is unknown. */
  const bound = (ids: ReadonlyArray<string>, of: Array<number | undefined>, pick: (a: number, b: number) => number) => {
    let out: number | undefined
    for (const id of ids) {
      const j = byKey.get(id)
      if (j === undefined) continue
      const v = of[j]
      if (v === undefined) return undefined
      out = out === undefined ? v : pick(out, v)
    }
    return out ?? today
  }
  const startOf = (t: Task, i: number): number | undefined => {
    if (hasRefs(t.after)) return bound(t.after, end, Math.max)
    if (t.start === undefined) return i === 0 ? today : end[i - 1]
    const v = dated(t.start, today)
    if (v === undefined) note(bad(at(i, "start"), `start "${t.start}"`))
    return v
  }
  const endOf = (t: Task, i: number, from: number): number | undefined => {
    if (hasRefs(t.until)) return bound(t.until, start, Math.min)
    if (t.end !== undefined) {
      const v = read(t.end, today)
      if (v === undefined) {
        note(bad(at(i, "end"), `end "${t.end}"`, " and no duration such as 3d; the task ends where it starts"))
      }
      return v === undefined ? from : model.inclusiveEndDates === true ? v + DAY : v
    }
    const d = t.duration === undefined ? null : Dates.DURATION.exec(t.duration)
    if (d !== null) return Dates.add(from, Number.parseFloat(d[1] ?? "0"), d[2] ?? "d") ?? from
    if (t.duration === undefined) {
      const fix = [{ op: "add" as const, path: at(i, "duration"), value: "1d", description: "gives it one day" }]
      note(
        Problem.make("gantt/no-end", at(i), `task ${keys[i]} has no end, duration or until; it ends where it starts`, {
          fix
        })
      )
    }
    return from
  }
  // Mermaid's fixTaskDates: each excluded day after the start, up to the end, pushes the end a day.
  const push = (t: Task, i: number) => {
    const s = start[i]
    let e = end[i]
    const dateEnd = t.end !== undefined && Dates.parse(String.trim(t.end), template, today) !== undefined
    if (excluded === undefined || s === undefined || e === undefined || dateEnd) return
    const emitAlways = () =>
      note(
        Problem.make(
          "gantt/excluded-always",
          at(i),
          `every day after task ${keys[i]} starts is excluded, so it never ends`,
          { fix: [{ op: "remove" as const, path: "/excludes" }] }
        )
      )
    const fast = excluded.tryPushEnd(s, e, PUSH_LIMIT)
    if (fast !== undefined) {
      if (++work > WORK_LIMIT) return
      if (fast.hitLimit) return void emitAlways()
      if (fast.result !== undefined) {
        end[i] = fast.result.end
        shown[i] = fast.result.shownEnd
      }
      return
    }
    let last: number | undefined
    let invalid = false
    let pushed = 0
    for (let day = s + DAY; day <= e; day += DAY) {
      if (++work > WORK_LIMIT) return
      if (!invalid) last = e
      invalid = excluded.isExcluded(day)
      if (invalid) e += DAY
      if (invalid && ++pushed > PUSH_LIMIT) return void emitAlways()
    }
    end[i] = e
    shown[i] = last
  }
  let resolved = false
  for (let round = 0; round < 11 && !resolved && work <= WORK_LIMIT; round++) {
    resolved = true
    report.clear()
    Array.forEach(tasks, (t, i) => {
      if (work > WORK_LIMIT) return
      const s = (start[i] = startOf(t, i))
      const e = s === undefined ? undefined : endOf(t, i, s)
      if (e === undefined) return void (resolved = false)
      end[i] = e
      push(t, i)
    })
  }
  problems.push(...report.values())
  if (work > WORK_LIMIT) {
    const message =
      `the chart takes more than ${WORK_LIMIT} units of work to schedule; the tasks left are drawn unscheduled`
    problems.push(Problem.make("gantt/too-much-work", "/tasks", message))
  }
  Array.forEach(tasks, (t, i) => {
    if (start[i] !== undefined && end[i] !== undefined) return
    const why = hasRefs(t.after) && start[i] === undefined
      ? "waits on a task that never ends"
      : hasRefs(t.until)
      ? "ends at a task that never starts"
      : "has no start"
    problems.push(Problem.make("gantt/never-starts", at(i), `task ${keys[i]} ${why}; it is drawn unscheduled`))
  })
  const planned = Array.map(tasks, (_, i) => ({ start: start[i], end: end[i], shownEnd: shown[i] }))
  return { keys, template, today, problems, tasks: planned }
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
