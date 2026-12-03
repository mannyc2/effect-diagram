/**
 * Swimlane, part 1 of 4: the model Schema, flowchart's. A swimlane diagram is a flowchart whose top-level groups are
 * its lanes: each a band across the drawing the way the flow reads (rows for `LR`, columns for `TB`) with its title
 * at the start. A group inside a lane is a group in it; a node in no group sits in a band of its own after the lanes.
 *
 * @since 1.0.0
 */
import { Model as Flowchart } from "../flowchart/model.ts"

export { Edge, Group, Node, Shape } from "../flowchart/model.ts"

export const Model = /*#__PURE__*/ Flowchart.annotate({ identifier: "Swimlane", title: "Swimlane" })

export type Swimlane = typeof Model.Type
