// Written by scripts/tables.ts from the modules in src/types and src/mermaid. Run `bun scripts/tables.ts` again, don't edit.
/** Each type with its model's Schema, imported the first time a reader needs it, by its name. One line per type. */
import type { Layer } from "effect"
import type * as Type from "../draw/Type.ts"
import type { Name } from "./index.ts"
import { layerLazy, type Types } from "./Types.ts"

export const LOADERS: Readonly<Record<Name, () => Promise<Type.AnyModule>>> = {
  agentflow: () => import("./Agentflow.ts"),
  architecture: () => import("./Architecture.ts"),
  block: () => import("./Block.ts"),
  c4: () => import("./C4.ts"),
  class: () => import("./Class.ts"),
  cynefin: () => import("./Cynefin.ts"),
  er: () => import("./Er.ts"),
  eventmodeling: () => import("./EventModeling.ts"),
  flowchart: () => import("./Flowchart.ts"),
  gantt: () => import("./Gantt.ts"),
  gitGraph: () => import("./GitGraph.ts"),
  info: () => import("./Info.ts"),
  ishikawa: () => import("./Ishikawa.ts"),
  journey: () => import("./Journey.ts"),
  kanban: () => import("./Kanban.ts"),
  mindmap: () => import("./Mindmap.ts"),
  packet: () => import("./Packet.ts"),
  pie: () => import("./Pie.ts"),
  quadrantChart: () => import("./Quadrant.ts"),
  radar: () => import("./Radar.ts"),
  railroad: () => import("./Railroad.ts"),
  requirement: () => import("./Requirement.ts"),
  sankey: () => import("./Sankey.ts"),
  sequence: () => import("./Sequence.ts"),
  state: () => import("./State.ts"),
  swimlane: () => import("./Swimlane.ts"),
  timeline: () => import("./Timeline.ts"),
  treeView: () => import("./TreeView.ts"),
  treemap: () => import("./Treemap.ts"),
  usecase: () => import("./Usecase.ts"),
  venn: () => import("./Venn.ts"),
  wardley: () => import("./Wardley.ts"),
  xychart: () => import("./XyChart.ts"),
}

/**
 * Every type, each with its model's Schema, loaded the first time a text is of it.
 *
 * @stability stable
 * @category layers
 * @since 0.1.0
 */
export const layerLazyAll: Layer.Layer<Types> = /* @__PURE__ */ layerLazy(LOADERS)
