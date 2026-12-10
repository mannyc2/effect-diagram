/**
 * Every built-in type, by its folder: the name its entries take (`effect-diagram/types/flowchart`). Each is its
 * Mermaid module, whose codec carries the type (`codec.diagram`) and whose grammar says how a text names it. This
 * module loads all 33, for a host that serves or reads any of them (the command, an agent's server, a playground's
 * full reader); a page that draws one type imports that type's entries instead.
 *
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import type * as Mermaid from "@effect-diagram/core/Mermaid"
import type * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import type * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as agentflow from "./types/agentflow/mermaid.ts"
import * as architecture from "./types/architecture/mermaid.ts"
import * as block from "./types/block/mermaid.ts"
import * as c4 from "./types/c4/mermaid.ts"
import * as classDiagram from "./types/class/mermaid.ts"
import * as cynefin from "./types/cynefin/mermaid.ts"
import * as er from "./types/er/mermaid.ts"
import * as eventmodeling from "./types/eventmodeling/mermaid.ts"
import * as flowchart from "./types/flowchart/mermaid.ts"
import * as gantt from "./types/gantt/mermaid.ts"
import * as gitgraph from "./types/gitgraph/mermaid.ts"
import * as info from "./types/info/mermaid.ts"
import * as ishikawa from "./types/ishikawa/mermaid.ts"
import * as journey from "./types/journey/mermaid.ts"
import * as kanban from "./types/kanban/mermaid.ts"
import * as mindmap from "./types/mindmap/mermaid.ts"
import * as packet from "./types/packet/mermaid.ts"
import * as pie from "./types/pie/mermaid.ts"
import * as quadrant from "./types/quadrant/mermaid.ts"
import * as radar from "./types/radar/mermaid.ts"
import * as railroad from "./types/railroad/mermaid.ts"
import * as requirement from "./types/requirement/mermaid.ts"
import * as sankey from "./types/sankey/mermaid.ts"
import * as sequence from "./types/sequence/mermaid.ts"
import * as state from "./types/state/mermaid.ts"
import * as swimlane from "./types/swimlane/mermaid.ts"
import * as timeline from "./types/timeline/mermaid.ts"
import * as treemap from "./types/treemap/mermaid.ts"
import * as treeview from "./types/treeview/mermaid.ts"
import * as usecase from "./types/usecase/mermaid.ts"
import * as venn from "./types/venn/mermaid.ts"
import * as wardley from "./types/wardley/mermaid.ts"
import * as xychart from "./types/xychart/mermaid.ts"

/** A type's Mermaid module (`effect-diagram/types/<folder>/mermaid`). */
export interface Entry {
  /** Its codec, which carries the type itself (`mermaid.diagram`). */
  // oxlint-disable-next-line typescript/no-explicit-any -- one record holds every type's codec
  readonly mermaid: Mermaid.Codec<any>
  /** Its grammar: the keyword and aliases a text names it by, and whether their case matters. */
  // oxlint-disable-next-line typescript/no-explicit-any -- as `mermaid`
  readonly grammar: Grammar.Grammar<any>
}

/** Each type's Mermaid module, by folder, typed by its own model (`byFolder.flowchart.mermaid` reads flowcharts). */
// dprint-ignore: the 33 folders, a few per line
export const byFolder = {
  agentflow, architecture, block, c4, class: classDiagram, cynefin, er, eventmodeling, flowchart, gantt, gitgraph,
  info, ishikawa, journey, kanban, mindmap, packet, pie, quadrant, radar, railroad, requirement, sankey, sequence,
  state, swimlane, timeline, treemap, treeview, usecase, venn, wardley, xychart
} as const satisfies { readonly [folder: string]: Entry }

/** A built-in type's folder. */
export type Folder = keyof typeof byFolder

/** Whether a name is a built-in type's folder. */
export const isFolder = (name: string): name is Folder => Record.has<string, Entry>(byFolder, name)

/** The folders, in order. */
export const folders: ReadonlyArray<Folder> = /*#__PURE__*/ Record.keys(byFolder)

/** Every type's codec, in folder order: what `layer` serves and `Mermaid.read` reads with. */
export const all: ReadonlyArray<Entry["mermaid"]> = /*#__PURE__*/ Array.map(
  folders,
  (folder) => byFolder[folder].mermaid
)

/**
 * Serves every built-in type to everything inside (`Diagram.register(all)`), merged over the outer types: for a host
 * that serves them all, as the command and an agent's server do.
 */
export const layer: Layer.Layer<never> = /*#__PURE__*/ Diagram.register(all)
