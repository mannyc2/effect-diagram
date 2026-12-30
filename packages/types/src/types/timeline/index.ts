/**
 * Timeline: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks, salvage and agents
 * import it; a page that only draws imports `draw.ts`, and Mermaid text comes through `mermaid.ts`.
 *
 * ```ts
 * import { Timeline } from "effect-diagram/types/timeline"
 * const drawn = yield* Diagram.draw(Timeline, { periods: [{ name: "2004", events: ["Facebook"] }] })
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Chart from "@effect-diagram/core/kit/Chart"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as String from "effect/String"
import { drawable } from "./draw.ts"
import { Model } from "./model.ts"

export * from "./model.ts"

/** The model `Timeline` draws. */
export type Timeline = typeof Model.Type

export const Timeline = /*#__PURE__*/ Diagram.define(Model, drawable, {
  guide: {
    use: "What happened when: periods in order, each with its events, grouped in sections.",
    avoid: "Work with dates and durations (gantt), steps that branch (flowchart), how a user feels (journey).",
    example: {
      sections: [{ id: "early", name: "Early web" }],
      periods: [
        { name: "1991", section: "early", events: ["The first website"] },
        { name: "2004", events: ["Facebook", "Gmail"] }
      ]
    }
  }
})

/** A period name as a number, a year or an age, where it is one. */
const numberOf = (name: string): number | undefined => {
  const n = globalThis.Number(name)
  return String.isNonEmpty(String.trim(name)) && globalThis.Number.isFinite(n) ? n : undefined
}

/**
 * Timelines side by side on one time scale, as Vega-Lite's `resolve` shares a scale: every timeline gets every
 * period any of them names, in one order, a period it lacks added with no events and in no section, so the same
 * period sits in the same place along each. Periods named by numbers (years, ages) are in number order; otherwise in
 * the order they first appear, timeline by timeline. `scale.x: "independent"` keeps each timeline's own periods.
 */
export const resolve = (
  timelines: ReadonlyArray<Timeline>,
  options?: Chart.Resolve
): ReadonlyArray<Timeline> => {
  if (options?.scale?.x === "independent") return timelines
  const seen = Array.dedupe(Array.flatMap(timelines, (t) => Array.map(t.periods, (p) => p.name)))
  const numbers = Array.map(seen, numberOf)
  const names = Array.every(numbers, (n) => n !== undefined)
    ? Array.sort(seen, Order.mapInput(Order.Number, (name: string) => numberOf(name) ?? 0))
    : seen
  const named = (t: Timeline, name: string) => Array.filter(t.periods, (p) => p.name === name)
  // A name has as many places as the timeline that has it most often has of it.
  const places = Array.flatMap(names, (name) => {
    const most = Number.ReducerMax.combineAll(Array.map(timelines, (t) => named(t, name).length))
    return Array.makeBy(most, (i) => [name, i] as const)
  })
  return Array.map(timelines, (t) => ({
    ...t,
    periods: Array.map(places, ([name, i]) => named(t, name)[i] ?? { name, events: [] })
  }))
}
