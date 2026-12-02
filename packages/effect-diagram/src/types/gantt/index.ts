/**
 * Gantt, part 3 of 3: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks, salvage
 * and agents import it; a page that only draws imports `draw.ts`, and Mermaid text comes through `mermaid.ts`.
 *
 * ```ts
 * import { Gantt } from "effect-diagram/types/gantt"
 * const { scene } = Diagram.drawSync(Gantt)({ tasks: [{ id: "a", name: "Build", start: "2026-01-05", duration: "5d" }] })
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Duration, Section, Task } from "./model.ts"
export type { Gantt as Model } from "./model.ts"
export { plan } from "./plan.ts"

export const Gantt = /*#__PURE__*/ Diagram.make(Model, {
  ...drawable,
  describe,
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
})

export type Gantt = typeof Gantt.Type
