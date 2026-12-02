/**
 * Timeline: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks, salvage and agents
 * import it; a page that only draws imports `draw.ts`, and Mermaid text comes through `mermaid.ts`.
 *
 * ```ts
 * import { Timeline } from "effect-diagram/types/timeline"
 * const drawn = Diagram.draw(Timeline)({ periods: [{ name: "2004", events: ["Facebook"] }] })
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Model, Period, Section } from "./model.ts"
export type { Timeline as Model_ } from "./model.ts"

export const Timeline = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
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
  }))()
