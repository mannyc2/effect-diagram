/**
 * Swimlane, part 1 of 4: the model Schema, flowchart's. A swimlane diagram is a flowchart whose top-level groups are
 * its lanes: each a band across the drawing the way the flow reads (rows for `LR`, columns for `TB`) with its title
 * at the start. A group inside a lane is a group in it; a node in no group sits in a band of its own after the lanes.
 *
 * @since 1.0.0
 */
import type * as Schema from "effect/Schema"
import { type Flowchart, Model as FlowchartModel } from "../flowchart/model.ts"

export { Edge, Group, Node, Shape } from "../flowchart/model.ts"

export interface Swimlane extends Flowchart {}
export const Model: Schema.Codec<Swimlane, unknown> = /*#__PURE__*/ FlowchartModel.annotate({
  identifier: "Swimlane",
  title: "Swimlane"
})
