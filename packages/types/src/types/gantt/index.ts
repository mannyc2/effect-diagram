/**
 * Gantt: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks, salvage and agents
 * import it; a page that only draws imports `draw.ts`, and Mermaid text comes through `mermaid.ts`.
 *
 * ```ts
 * import { Gantt } from "effect-diagram/types/gantt"
 * const drawn = yield* Diagram.draw(Gantt, { tasks: [{ id: "a", name: "Build", start: "2026-01-05", duration: "5d" }] })
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as Array from "effect/Array"
import { describe, drawable, timeSpan } from "./draw.ts"
import { type Gantt as Chart_, Model } from "./model.ts"

export { timeSpan } from "./draw.ts"
export * from "./model.ts"
export type { Gantt as Model_ } from "./model.ts"
export { plan } from "./plan.ts"

export const Gantt = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    // dprint-ignore: a table, one row per code
    codes: [
      { code: "gantt/date", severity: "warning", summary: "A date that does not read in the chart's date format." },
      { code: "gantt/no-end", severity: "warning", summary: "A task with no end, duration or until: it ends where it starts.", fix: "gives it one day" },
      { code: "gantt/excluded-always", severity: "warning", summary: "Every day after a task starts is excluded, so it never ends.", fix: "removes the excludes" },
      { code: "gantt/too-much-work", severity: "warning", summary: "The chart takes too much work to schedule: the tasks left are drawn unscheduled." },
      { code: "gantt/never-starts", severity: "warning", summary: "A task with no start, or that waits on a task that never ends or ends at one that never starts: drawn unscheduled." },
      { code: "gantt/no-tasks", severity: "warning", summary: "The chart has no tasks." },
      { code: "gantt/no-name", severity: "warning", summary: "A task with no name." },
      { code: "gantt/backwards", severity: "warning", summary: "A task that ends before it starts." },
      { code: "gantt/vert-milestone", severity: "warning", summary: "A task that is both a line down the chart and a milestone: drawn as the line." },
      { code: "gantt/tick-interval", severity: "warning", summary: "A tick interval that is not a count and a unit (1week, 2day): round steps are drawn.", fix: "removes it" },
      { code: "gantt/dropped-ref", severity: "warning", summary: "An after or until that names no task, dropped on read.", fix: "retargets it to the nearest other task within reach" }
    ],
    guide: {
      use: "Work over time: tasks with dates or durations, what each waits on, milestones, grouped in sections.",
      avoid:
        "Events with no length on one line (timeline), steps without dates (flowchart), quantities over time (xychart).",
      example: {
        title: "Release",
        sections: [{ id: "build", name: "Build" }, { id: "ship", name: "Ship" }],
        tasks: [
          { id: "design", name: "Design", section: "build", start: "2026-01-05", duration: "5d" },
          { id: "code", name: "Code", section: "build", after: ["design"], duration: "2w" },
          { id: "release", name: "Release", section: "ship", after: ["code"], duration: "0d", milestone: true }
        ]
      }
    }
  }))()

/**
 * Gantt charts side by side on one time scale, as Vega-Lite's `resolve` shares a scale: each chart's `domain` set to
 * the span of all their tasks, so drawn at one width a day is as wide in each and a date lines up across them; `scale.x: "independent"`
 * keeps each chart's own axis.
 */
export const resolve = (
  charts: ReadonlyArray<Chart_>,
  options?: Chart.Resolve | undefined
): ReadonlyArray<Chart_> => {
  if (options?.scale?.x === "independent") return charts
  const resolved = Chart.resolveDomains(Array.map(charts, (c) => ({ x: timeSpan(c) })), options)
  return Array.map(charts, (c, i) => {
    const x = resolved[i]?.x
    return x === undefined ? c : { ...c, domain: [x[0], x[1]] }
  })
}
