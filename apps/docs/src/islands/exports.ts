/**
 * Each type's export by its key, for the generated client entries: a type page's room and an example's board import
 * only their own type (`import { Flowchart } from "effect-diagram/types/flowchart"`). A new type adds a line.
 */
import type { Key } from "../types.ts"

export const exportOf: Readonly<Record<Key, string>> = {
  agentflow: "AgentFlow",
  architecture: "ArchitectureDiagram",
  block: "BlockDiagram",
  c4: "C4Diagram",
  class: "ClassDiagram",
  cynefin: "Cynefin",
  er: "ErDiagram",
  eventmodeling: "EventModeling",
  flowchart: "Flowchart",
  gantt: "Gantt",
  gitgraph: "GitGraph",
  info: "Info",
  ishikawa: "Ishikawa",
  journey: "Journey",
  kanban: "Kanban",
  mindmap: "Mindmap",
  packet: "Packet",
  pie: "Pie",
  quadrant: "QuadrantChart",
  radar: "Radar",
  railroad: "Railroad",
  requirement: "RequirementDiagram",
  sankey: "Sankey",
  sequence: "Sequence",
  state: "StateDiagram",
  swimlane: "Swimlane",
  timeline: "Timeline",
  treemap: "Treemap",
  treeview: "TreeView",
  usecase: "UseCaseDiagram",
  venn: "Venn",
  wardley: "Wardley",
  xychart: "XyChart"
}
