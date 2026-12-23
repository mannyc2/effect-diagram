/**
 * Mermaid `swimlane-beta`: a flowchart's lines under a keyword of its own, the subgraphs the lanes.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import { grammar as flowchart } from "../flowchart/mermaid.ts"
import { Swimlane } from "./index.ts"

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  ...flowchart,
  keyword: "swimlane-beta",
  aliases: [],
  header: K.heading("swimlane-beta")
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Swimlane, grammar)
