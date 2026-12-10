/**
 * Swimlane, part 4 of 4: the Mermaid grammar and codec. Mermaid's swimlane text is a flowchart's under the
 * `swimlane-beta` header, its subgraphs the lanes.
 *
 * @since 1.0.0
 */
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import { grammar as flowchart } from "../flowchart/mermaid.ts"
import { Swimlane } from "./index.ts"
import type { Swimlane as Model } from "./model.ts"

/** Flowchart's grammar under the header keyword `swimlane-beta`. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.withKeyword(flowchart, "swimlane-beta")

export const mermaid = /*#__PURE__*/ Mermaid.make(Swimlane, grammar)
