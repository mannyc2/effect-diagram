/**
 * GitGraph: the diagram type, the model Schema with the Schema-free `drawable` attached. Checks, salvage and agents
 * import it; a page that only draws imports `draw.ts`, and Mermaid text comes through `mermaid.ts`.
 *
 * ```ts
 * import { GitGraph } from "effect-diagram/types/gitgraph"
 * const drawn = Diagram.draw(GitGraph)({ branches: [{ id: "main" }], commits: [{ branch: "main" }] })
 * ```
 *
 * @since 1.0.0
 */
import * as Diagram from "../../Diagram.ts"
import { describe, drawable } from "./draw.ts"
import { Model } from "./model.ts"

export { Branch, Commit, Model } from "./model.ts"
export type { GitGraph as Model_ } from "./model.ts"
export { plan } from "./plan.ts"

export const GitGraph = /*#__PURE__*/ (() =>
  Diagram.make(Model, {
    ...drawable,
    describe,
    // dprint-ignore: a table, one row per code
    codes: [
      { code: "gitGraph/refused", severity: "warning", summary: "A branch start, merge, cherry-pick, parent or checkout the history does not allow.", fix: "removes it" },
      { code: "gitGraph/same-id", severity: "warning", summary: "Two commits share a Mermaid id: Mermaid keeps only the later.", fix: "removes the later commit's label" }
    ],
    guide: {
      use: "How work branched and merged: commits on branches in order, merges, cherry-picks, tags.",
      avoid: "Steps without branches (flowchart), work over dates (gantt), messages between parties (sequence).",
      example: {
        branches: [{ id: "main" }, { id: "feature", from: "main" }],
        commits: [
          { id: "init", branch: "main" },
          { id: "work", branch: "feature", message: "Add the form" },
          { id: "fix", branch: "main", tags: ["v1.0.1"] },
          { id: "merged", branch: "main", merge: "feature" }
        ]
      }
    }
  }))()
