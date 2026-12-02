/**
 * Gantt, the model Schema: tasks on a time axis, grouped in sections.
 *
 * Collections are flat, as in every type: `sections` (groups) and `tasks` (items, in order). A task names its
 * section (`section`), the tasks it follows (`after`) and the tasks it ends at (`until`), so the catalog checks
 * those names, points problems at `/tasks/<id>/after/0`, and fixes a misspelt name to the nearest other task.
 * Dates are text in the chart's `dateFormat` (dayjs tokens, default `YYYY-MM-DD`), as Mermaid writes them;
 * durations are `3d`, `1.5w`, `20h` (`ms s m h d w M y`). Scheduling is plain code in `plan.ts` on epoch ms.
 *
 * A task needs a start (`start`, `after`, or the end of the task before it) and an end (`end`, `duration` or
 * `until`); a task with none of the three ends where it starts and is reported. A task with no `id` is keyed by
 * its place (`#3`), as the core keys parts without ids.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

const opt = Schema.optionalKey

export const Duration =
  /*#__PURE__*/ (() =>
    Schema.String.check(Schema.isPattern(/^\d+(?:\.\d+)?(?:ms|[Mdhmswy])$/)).annotate({
      identifier: "Duration",
      description: "A length of time: a number and a unit, ms s m h d w M y (3d, 1.5w, 20h)"
    }))()

export const Section = /*#__PURE__*/ (() =>
  Schema.Struct({ id: Part.Id, name: Schema.String }).annotate({
    identifier: "Section",
    description: "A named run of tasks"
  }))()

export const Task = /*#__PURE__*/ (() => {
  const [text, flag, tasks] = [opt(Schema.String), opt(Schema.Boolean), opt(Schema.Array(Part.ref("tasks")))]
  return Schema.Struct({
    id: opt(Part.Id),
    name: Schema.String,
    section: opt(Part.ref("sections", { parent: true })),
    /** A date in the chart's format. With neither `start` nor `after`, the task starts when the one before it ends. */
    start: text,
    /** Starts when the latest of these tasks ends. */
    after: tasks,
    /** A date in the chart's format. */
    end: text,
    duration: opt(Duration),
    /** Ends when the earliest of these tasks starts. */
    until: tasks,
    active: flag,
    done: flag,
    crit: flag,
    milestone: flag,
    /** A line down the whole chart at the task's start, with no row of its own. */
    vert: flag,
    link: text,
    /** A callback a host runs when the task is pressed (Mermaid's `click id call name(args)`). */
    call: text
  }).annotate({ identifier: "Task" })
})()

export const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const

export const Model = /*#__PURE__*/ (() => {
  const [text, flag, days] = [opt(Schema.String), opt(Schema.Boolean), opt(Schema.Array(Schema.String))]
  return Schema.Struct({
    ...Diagram.fields,
    /** dayjs tokens for dates in the model; default `YYYY-MM-DD`. */
    dateFormat: text,
    /** d3 time-format directives for axis labels; absent, the axis labels each tick by its coarsest field. */
    axisFormat: text,
    /** A tick every so many units (`1week`, `2day`, `6hour`); absent, round steps that fit the room. */
    tickInterval: text,
    /** The day weekly ticks start on. */
    weekday: opt(Schema.Literals(weekdays)),
    /** The first day of a two-day weekend; default saturday. */
    weekend: opt(Schema.Literals(["friday", "saturday"])),
    /** Days left out of the work: `weekends`, weekday names and dates. */
    excludes: days,
    /** Days kept in the work though `excludes` names them. */
    includes: days,
    /** An end date counts the whole day it names. */
    inclusiveEndDates: flag,
    /** The date tasks with nothing to follow start on, and where the today line is drawn. Never read from a clock. */
    today: text,
    /** `off` hides the today line; any other text is kept for Mermaid. */
    todayMarker: text,
    /** The axis is drawn at the foot as well as on top. */
    topAxis: flag,
    /** Tasks of a section share rows where they do not overlap (Mermaid's `displayMode: compact`). */
    compact: flag,
    sections: opt(Part.collection(Section, { role: "group", label: "name" })),
    tasks: Part.collection(Task, { role: "item", label: "name", order: true })
  }).annotate({ identifier: "Gantt", title: "Gantt chart" })
})()

export type Gantt = typeof Model.Type
export type Task = typeof Task.Type
export type Section = typeof Section.Type
