// Written by scripts/tables.ts from the modules in src/types and src/mermaid. Run `bun scripts/tables.ts` again, don't edit.
/** Each Mermaid grammar, imported the first time a text needs it, by the kind it reads. One line per kind. */
import type * as Format from "../draw/Format.ts"
import type { Name } from "../types/index.ts"
import { lazyOf } from "./Format.ts"
import type * as Grammar from "./Grammar.ts"

export const LOADERS: Readonly<Record<Name, () => Promise<Grammar.Any>>> = {
  agentflow: () => import("./Agentflow.ts").then((module) => module.grammar),
  architecture: () => import("./Architecture.ts").then((module) => module.grammar),
  block: () => import("./Block.ts").then((module) => module.grammar),
  c4: () => import("./C4.ts").then((module) => module.grammar),
  class: () => import("./Class.ts").then((module) => module.grammar),
  cynefin: () => import("./Cynefin.ts").then((module) => module.grammar),
  er: () => import("./Er.ts").then((module) => module.grammar),
  eventmodeling: () => import("./EventModeling.ts").then((module) => module.grammar),
  flowchart: () => import("./Flowchart.ts").then((module) => module.grammar),
  gantt: () => import("./Gantt.ts").then((module) => module.grammar),
  gitGraph: () => import("./GitGraph.ts").then((module) => module.grammar),
  info: () => import("./Info.ts").then((module) => module.grammar),
  ishikawa: () => import("./Ishikawa.ts").then((module) => module.grammar),
  journey: () => import("./Journey.ts").then((module) => module.grammar),
  kanban: () => import("./Kanban.ts").then((module) => module.grammar),
  mindmap: () => import("./Mindmap.ts").then((module) => module.grammar),
  packet: () => import("./Packet.ts").then((module) => module.grammar),
  pie: () => import("./Pie.ts").then((module) => module.grammar),
  quadrantChart: () => import("./Quadrant.ts").then((module) => module.grammar),
  radar: () => import("./Radar.ts").then((module) => module.grammar),
  railroad: () => import("./Railroad.ts").then((module) => module.grammar),
  requirement: () => import("./Requirement.ts").then((module) => module.grammar),
  sankey: () => import("./Sankey.ts").then((module) => module.grammar),
  sequence: () => import("./Sequence.ts").then((module) => module.grammar),
  state: () => import("./State.ts").then((module) => module.grammar),
  swimlane: () => import("./Swimlane.ts").then((module) => module.grammar),
  timeline: () => import("./Timeline.ts").then((module) => module.grammar),
  treeView: () => import("./TreeView.ts").then((module) => module.grammar),
  treemap: () => import("./Treemap.ts").then((module) => module.grammar),
  usecase: () => import("./Usecase.ts").then((module) => module.grammar),
  venn: () => import("./Venn.ts").then((module) => module.grammar),
  wardley: () => import("./Wardley.ts").then((module) => module.grammar),
  xychart: () => import("./XyChart.ts").then((module) => module.grammar),
}

/**
 * Mermaid with its keywords now, and each kind's grammar, which holds its type, loaded the first time a text needs it.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const lazy: Format.Format = /* @__PURE__ */ lazyOf(LOADERS)
