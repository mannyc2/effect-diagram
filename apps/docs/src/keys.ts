/**
 * The 33 types by key, with nothing of theirs imported: their keys and their names on the page. A module that names
 * types without drawing them (the example format, the playground's first load) imports this, not types.ts. The keys
 * are the library's type folders (`effect-diagram/Types`), checked as a type here and in order by a test.
 */
import type { Folder } from "effect-diagram/Types"

/** The folder name of each type, as its subpath and its docs page (`/t/<key>`) name it. */
export const keys = [
  "agentflow",
  "architecture",
  "block",
  "c4",
  "class",
  "cynefin",
  "er",
  "eventmodeling",
  "flowchart",
  "gantt",
  "gitgraph",
  "info",
  "ishikawa",
  "journey",
  "kanban",
  "mindmap",
  "packet",
  "pie",
  "quadrant",
  "radar",
  "railroad",
  "requirement",
  "sankey",
  "sequence",
  "state",
  "swimlane",
  "timeline",
  "treemap",
  "treeview",
  "usecase",
  "venn",
  "wardley",
  "xychart"
] as const satisfies ReadonlyArray<Folder>
export type Key = (typeof keys)[number]

export const isKey = (s: string): s is Key => (keys as ReadonlyArray<string>).includes(s)

/** Each type's name on the page, as the catalog's sections name them. */
export const names: Readonly<Record<Key, string>> = {
  agentflow: "Agent flow",
  architecture: "Architecture",
  block: "Block",
  c4: "C4",
  class: "Class",
  cynefin: "Cynefin",
  er: "Entity relationship",
  eventmodeling: "Event modeling",
  flowchart: "Flowchart",
  gantt: "Gantt",
  gitgraph: "Git graph",
  info: "Info",
  ishikawa: "Ishikawa",
  journey: "Journey",
  kanban: "Kanban",
  mindmap: "Mind map",
  packet: "Packet",
  pie: "Pie",
  quadrant: "Quadrant",
  radar: "Radar",
  railroad: "Railroad",
  requirement: "Requirement",
  sankey: "Sankey",
  sequence: "Sequence",
  state: "State",
  swimlane: "Swimlane",
  timeline: "Timeline",
  treemap: "Treemap",
  treeview: "Tree view",
  usecase: "Use case",
  venn: "Venn",
  wardley: "Wardley",
  xychart: "XY chart"
}
