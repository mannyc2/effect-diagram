/**
 * Mermaid's kinds, one grammar per type of diagram: each reads Mermaid's text into its type's model, writes the
 * model back where Mermaid can hold it, and holds its type and its keywords. No type knows Mermaid, and the core
 * imports none of this: this entry point is `effect-diagram/mermaid`.
 *
 * One line per type, so that lanes adding types merge by taking both sides' lines (.gitattributes gives this
 * file git's union merge).
 *
 * @since 0.1.0
 */
export { grammar as Class } from "./Class.ts"
export { grammar as Architecture } from "./Architecture.ts"
export { grammar as Block } from "./Block.ts"
export { grammar as Cynefin } from "./Cynefin.ts"
export { grammar as Er } from "./Er.ts"
export { grammar as Flowchart } from "./Flowchart.ts"
export { grammar as EventModeling } from "./EventModeling.ts"
export { grammar as Gantt } from "./Gantt.ts"
export { grammar as GitGraph } from "./GitGraph.ts"
export { grammar as Info } from "./Info.ts"
export { grammar as Ishikawa } from "./Ishikawa.ts"
export { grammar as Journey } from "./Journey.ts"
export { grammar as Kanban } from "./Kanban.ts"
export { grammar as Mindmap } from "./Mindmap.ts"
export { grammar as Packet } from "./Packet.ts"
export { grammar as Railroad } from "./Railroad.ts"
export { grammar as Requirement } from "./Requirement.ts"
export { grammar as Sequence } from "./Sequence.ts"
export { grammar as State } from "./State.ts"
export { grammar as Swimlane } from "./Swimlane.ts"
export { grammar as Timeline } from "./Timeline.ts"
export { grammar as TreeView } from "./TreeView.ts"
export { grammar as Usecase } from "./Usecase.ts"
export { grammar as Wardley } from "./Wardley.ts"
export { grammar as Pie } from "./Pie.ts"
export { grammar as Quadrant } from "./Quadrant.ts"
export { grammar as Radar } from "./Radar.ts"
export { grammar as Sankey } from "./Sankey.ts"
export { grammar as Treemap } from "./Treemap.ts"
export { grammar as Venn } from "./Venn.ts"
export { grammar as XyChart } from "./XyChart.ts"
export { grammar as Agentflow } from "./Agentflow.ts"
export { grammar as C4 } from "./C4.ts"
export { codec } from "./Codec.ts"
export { KEYWORDS } from "./Keywords.ts"
export { detect, read as readSource } from "./Source.ts"
export type { Config, Source } from "./Source.ts"
