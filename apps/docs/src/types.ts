/**
 * The 33 types the docs draw, each by its Mermaid codec, which carries the type itself (`codec.diagram`). The
 * playground reads any of them; a page that draws one type imports only that type.
 */
import { mermaid as agentflow } from "effect-diagram/types/agentflow/mermaid"
import { mermaid as architecture } from "effect-diagram/types/architecture/mermaid"
import { mermaid as block } from "effect-diagram/types/block/mermaid"
import { mermaid as c4 } from "effect-diagram/types/c4/mermaid"
import { mermaid as classDiagram } from "effect-diagram/types/class/mermaid"
import { mermaid as cynefin } from "effect-diagram/types/cynefin/mermaid"
import { mermaid as er } from "effect-diagram/types/er/mermaid"
import { mermaid as eventmodeling } from "effect-diagram/types/eventmodeling/mermaid"
import { mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import { mermaid as gantt } from "effect-diagram/types/gantt/mermaid"
import { mermaid as gitgraph } from "effect-diagram/types/gitgraph/mermaid"
import { mermaid as info } from "effect-diagram/types/info/mermaid"
import { mermaid as ishikawa } from "effect-diagram/types/ishikawa/mermaid"
import { mermaid as journey } from "effect-diagram/types/journey/mermaid"
import { mermaid as kanban } from "effect-diagram/types/kanban/mermaid"
import { mermaid as mindmap } from "effect-diagram/types/mindmap/mermaid"
import { mermaid as packet } from "effect-diagram/types/packet/mermaid"
import { mermaid as pie } from "effect-diagram/types/pie/mermaid"
import { mermaid as quadrant } from "effect-diagram/types/quadrant/mermaid"
import { mermaid as radar } from "effect-diagram/types/radar/mermaid"
import { mermaid as railroad } from "effect-diagram/types/railroad/mermaid"
import { mermaid as requirement } from "effect-diagram/types/requirement/mermaid"
import { mermaid as sankey } from "effect-diagram/types/sankey/mermaid"
import { mermaid as sequence } from "effect-diagram/types/sequence/mermaid"
import { mermaid as state } from "effect-diagram/types/state/mermaid"
import { mermaid as swimlane } from "effect-diagram/types/swimlane/mermaid"
import { mermaid as timeline } from "effect-diagram/types/timeline/mermaid"
import { mermaid as treemap } from "effect-diagram/types/treemap/mermaid"
import { mermaid as treeview } from "effect-diagram/types/treeview/mermaid"
import { mermaid as usecase } from "effect-diagram/types/usecase/mermaid"
import { mermaid as venn } from "effect-diagram/types/venn/mermaid"
import { mermaid as wardley } from "effect-diagram/types/wardley/mermaid"
import { mermaid as xychart } from "effect-diagram/types/xychart/mermaid"
import type * as Mermaid from "effect-diagram/Mermaid"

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
  "xychart",
] as const
export type Key = (typeof keys)[number]

// oxlint-disable-next-line typescript/no-explicit-any -- one list holds every type's codec
export const codecs: Readonly<Record<Key, Mermaid.Codec<any>>> = {
  agentflow,
  architecture,
  block,
  c4,
  class: classDiagram,
  cynefin,
  er,
  eventmodeling,
  flowchart,
  gantt,
  gitgraph,
  info,
  ishikawa,
  journey,
  kanban,
  mindmap,
  packet,
  pie,
  quadrant,
  radar,
  railroad,
  requirement,
  sankey,
  sequence,
  state,
  swimlane,
  timeline,
  treemap,
  treeview,
  usecase,
  venn,
  wardley,
  xychart,
}

// oxlint-disable-next-line typescript/no-explicit-any -- as `codecs`
export const all: ReadonlyArray<Mermaid.Codec<any>> = keys.map((k) => codecs[k])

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
