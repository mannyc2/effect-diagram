/**
 * Journey: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks, salvage and agents
 * import it; a page that only draws imports `draw.ts`, and Mermaid text comes through `mermaid.ts`.
 *
 * ```ts
 * import { Journey } from "effect-diagram/types/journey"
 * const drawn = Diagram.draw(Journey)({ tasks: [{ name: "Make tea", score: 5, actors: ["Me"] }] })
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Model, Section, Task } from "./model.ts"
export type { Journey as Model_ } from "./model.ts"

export const Journey = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    // dprint-ignore: a table, one row per code
    codes: [
      { code: "journey/score", severity: "warning", summary: "A task score outside 1 to 5, drawn at the nearer end.", fix: "clamps it to 1 or 5" }
    ],
    guide: {
      use: "How a person's tasks felt, in order: each scored 1 to 5, with who takes part, grouped in stages.",
      avoid: "What happened when (timeline), work over dates (gantt), steps that branch (flowchart).",
      example: {
        sections: [{ id: "work", name: "Go to work" }],
        tasks: [
          { name: "Make tea", section: "work", score: 5, actors: ["Me"] },
          { name: "Do work", section: "work", score: 1, actors: ["Me", "Cat"] }
        ]
      }
    }
  }))()
