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
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

export const Duration =
  /*#__PURE__*/ (() =>
    Schema.String.check(Schema.isPattern(/^\d+(?:\.\d+)?(?:ms|[Mdhmswy])$/)).annotate({
      identifier: "Duration",
      description: "A length of time: a number and a unit, ms s m h d w M y (3d, 1.5w, 20h)"
    }))()

export const Section = /*#__PURE__*/ (() => M.section("Section", "A named run of tasks"))()

const taskRefs = /*#__PURE__*/ (() => M.opt(Schema.Array(Part.ref("tasks")).check(M.minItems(1))))()

export const Task = /*#__PURE__*/ (() =>
  M.struct({
    id: M.idOpt,
    name: Schema.String,
    section: M.optRef("sections", true),
    /** A date in the chart's format. With neither `start` nor `after`, the task starts when the one before it ends. */
    start: M.str,
    /** Starts when the latest of these tasks ends. */
    after: taskRefs,
    /** A date in the chart's format. */
    end: M.str,
    duration: M.opt(Duration),
    /** Ends when the earliest of these tasks starts. */
    until: taskRefs,
    active: M.bool,
    done: M.bool,
    crit: M.bool,
    milestone: M.bool,
    /** A line down the whole chart at the task's start, with no row of its own. */
    vert: M.bool,
    link: M.str,
    /** A callback a host runs when the task is pressed (Mermaid's `click id call name(args)`). */
    call: M.str
  }, "Task"))()

export const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const

const _Model = /*#__PURE__*/ (() =>
  M.model({
    /** dayjs tokens for dates in the model; default `YYYY-MM-DD`. */
    dateFormat: M.str,
    /**
     * The time axis's ends, in ms since the epoch: what `resolve` writes so gantt charts side by side share one time
     * scale. The axis still holds every task, so ends inside the tasks' times are widened. Mermaid has no syntax for it.
     */
    domain: M.opt(Schema.Tuple([Schema.Finite, Schema.Finite])),
    /** d3 time-format directives for axis labels; absent, the axis labels each tick by its coarsest field. */
    axisFormat: M.str,
    /** A tick every so many units (`1week`, `2day`, `6hour`); absent, round steps that fit the room. */
    tickInterval: M.str,
    /** The day weekly ticks start on. */
    weekday: M.optLit(weekdays),
    /** The first day of a two-day weekend; default saturday. */
    weekend: M.optLit(["friday", "saturday"]),
    /** Days left out of the work: `weekends`, weekday names and dates. */
    excludes: M.strs,
    /** Days kept in the work though `excludes` names them. */
    includes: M.strs,
    /** An end date counts the whole day it names. */
    inclusiveEndDates: M.bool,
    /** The date tasks with nothing to follow start on, and where the today line is drawn. Never read from a clock. */
    today: M.str,
    /** `off` hides the today line; any other text is kept for Mermaid. */
    todayMarker: M.str,
    /** The axis is drawn at the foot as well as on top. */
    topAxis: M.bool,
    /** Tasks of a section share rows where they do not overlap (Mermaid's `displayMode: compact`). */
    compact: M.bool,
    sections: M.opt(Part.collection(Section, { role: "group", label: "name", order: true })),
    tasks: Part.collection(Task, { role: "item", label: "name", order: true })
  }, { identifier: "Gantt", title: "Gantt chart" }))()

export interface Gantt extends M.Of<typeof _Model> {}
export type Duration = typeof Duration.Type
export type Task = typeof Task.Type
export type Section = typeof Section.Type
export const Model: Schema.Codec<Gantt, unknown> = _Model
