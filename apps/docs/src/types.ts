/**
 * The 33 types the docs draw, each by its Mermaid codec, which carries the type itself (`codec.diagram`). The
 * build and the tests read any of them; the playground loads each when a text names it, and a page that draws one
 * type imports only that type.
 */
import type * as Grammar from "effect-diagram/Grammar"
import type * as Mermaid from "effect-diagram/Mermaid"
import { grammar as agentflowGrammar, mermaid as agentflow } from "effect-diagram/types/agentflow/mermaid"
import { grammar as architectureGrammar, mermaid as architecture } from "effect-diagram/types/architecture/mermaid"
import { grammar as blockGrammar, mermaid as block } from "effect-diagram/types/block/mermaid"
import { grammar as c4Grammar, mermaid as c4 } from "effect-diagram/types/c4/mermaid"
import { grammar as classGrammar, mermaid as classDiagram } from "effect-diagram/types/class/mermaid"
import { grammar as cynefinGrammar, mermaid as cynefin } from "effect-diagram/types/cynefin/mermaid"
import { grammar as erGrammar, mermaid as er } from "effect-diagram/types/er/mermaid"
import { grammar as eventmodelingGrammar, mermaid as eventmodeling } from "effect-diagram/types/eventmodeling/mermaid"
import { grammar as flowchartGrammar, mermaid as flowchart } from "effect-diagram/types/flowchart/mermaid"
import { grammar as ganttGrammar, mermaid as gantt } from "effect-diagram/types/gantt/mermaid"
import { grammar as gitgraphGrammar, mermaid as gitgraph } from "effect-diagram/types/gitgraph/mermaid"
import { grammar as infoGrammar, mermaid as info } from "effect-diagram/types/info/mermaid"
import { grammar as ishikawaGrammar, mermaid as ishikawa } from "effect-diagram/types/ishikawa/mermaid"
import { grammar as journeyGrammar, mermaid as journey } from "effect-diagram/types/journey/mermaid"
import { grammar as kanbanGrammar, mermaid as kanban } from "effect-diagram/types/kanban/mermaid"
import { grammar as mindmapGrammar, mermaid as mindmap } from "effect-diagram/types/mindmap/mermaid"
import { grammar as packetGrammar, mermaid as packet } from "effect-diagram/types/packet/mermaid"
import { grammar as pieGrammar, mermaid as pie } from "effect-diagram/types/pie/mermaid"
import { grammar as quadrantGrammar, mermaid as quadrant } from "effect-diagram/types/quadrant/mermaid"
import { grammar as radarGrammar, mermaid as radar } from "effect-diagram/types/radar/mermaid"
import { grammar as railroadGrammar, mermaid as railroad } from "effect-diagram/types/railroad/mermaid"
import { grammar as requirementGrammar, mermaid as requirement } from "effect-diagram/types/requirement/mermaid"
import { grammar as sankeyGrammar, mermaid as sankey } from "effect-diagram/types/sankey/mermaid"
import { grammar as sequenceGrammar, mermaid as sequence } from "effect-diagram/types/sequence/mermaid"
import { grammar as stateGrammar, mermaid as state } from "effect-diagram/types/state/mermaid"
import { grammar as swimlaneGrammar, mermaid as swimlane } from "effect-diagram/types/swimlane/mermaid"
import { grammar as timelineGrammar, mermaid as timeline } from "effect-diagram/types/timeline/mermaid"
import { grammar as treemapGrammar, mermaid as treemap } from "effect-diagram/types/treemap/mermaid"
import { grammar as treeviewGrammar, mermaid as treeview } from "effect-diagram/types/treeview/mermaid"
import { grammar as usecaseGrammar, mermaid as usecase } from "effect-diagram/types/usecase/mermaid"
import { grammar as vennGrammar, mermaid as venn } from "effect-diagram/types/venn/mermaid"
import { grammar as wardleyGrammar, mermaid as wardley } from "effect-diagram/types/wardley/mermaid"
import { grammar as xychartGrammar, mermaid as xychart } from "effect-diagram/types/xychart/mermaid"
import { keys } from "./keys.ts"
import type { Key } from "./keys.ts"
import type { Words } from "./readers.ts"

export { isKey, keys, names } from "./keys.ts"
export type { Key } from "./keys.ts"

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
  xychart
}

// oxlint-disable-next-line typescript/no-explicit-any -- as `codecs`
export const all: ReadonlyArray<Mermaid.Codec<any>> = keys.map((k) => codecs[k])

/** Each type's Mermaid grammar: its keyword, the aliases `Mermaid.read` also takes, and whether their case matters. */
// oxlint-disable-next-line typescript/no-explicit-any -- as `codecs`
export const grammars: Readonly<Record<Key, Grammar.Grammar<any>>> = {
  agentflow: agentflowGrammar,
  architecture: architectureGrammar,
  block: blockGrammar,
  c4: c4Grammar,
  class: classGrammar,
  cynefin: cynefinGrammar,
  er: erGrammar,
  eventmodeling: eventmodelingGrammar,
  flowchart: flowchartGrammar,
  gantt: ganttGrammar,
  gitgraph: gitgraphGrammar,
  info: infoGrammar,
  ishikawa: ishikawaGrammar,
  journey: journeyGrammar,
  kanban: kanbanGrammar,
  mindmap: mindmapGrammar,
  packet: packetGrammar,
  pie: pieGrammar,
  quadrant: quadrantGrammar,
  radar: radarGrammar,
  railroad: railroadGrammar,
  requirement: requirementGrammar,
  sankey: sankeyGrammar,
  sequence: sequenceGrammar,
  state: stateGrammar,
  swimlane: swimlaneGrammar,
  timeline: timelineGrammar,
  treemap: treemapGrammar,
  treeview: treeviewGrammar,
  usecase: usecaseGrammar,
  venn: vennGrammar,
  wardley: wardleyGrammar,
  xychart: xychartGrammar
}

/** Each type's diagram name, as its codec gives it (`gitGraph`). */
export const typeNames = Object.fromEntries(keys.map((k) => [k, codecs[k].diagram.name])) as Readonly<
  Record<Key, string>
>

/** How a text names each type, for the playground to know before it loads one (readers.ts). */
export const words = Object.fromEntries(keys.map((k): readonly [Key, Words] => {
  const g = grammars[k]
  return [k, { words: [g.keyword, ...(g.aliases ?? [])], ignoreCase: g.ignoreCase === true, name: typeNames[k] }]
})) as Readonly<Record<Key, Words>>
