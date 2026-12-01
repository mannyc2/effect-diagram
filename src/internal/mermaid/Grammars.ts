// Written by scripts/tables.ts from the modules in src/types and src/mermaid. Run `bun scripts/tables.ts` again, don't edit.
/** Every Mermaid grammar, loaded now, by the kind it reads; each holds the type it reads into. */
import { Option } from "effect"
import type * as Types from "../../types/index.ts"
import type * as Grammar from "../../mermaid/Grammar.ts"
import * as Agentflow from "../../mermaid/Agentflow.ts"
import * as Architecture from "../../mermaid/Architecture.ts"
import * as Block from "../../mermaid/Block.ts"
import * as C4 from "../../mermaid/C4.ts"
import * as Class from "../../mermaid/Class.ts"
import * as Cynefin from "../../mermaid/Cynefin.ts"
import * as Er from "../../mermaid/Er.ts"
import * as EventModeling from "../../mermaid/EventModeling.ts"
import * as Flowchart from "../../mermaid/Flowchart.ts"
import * as Gantt from "../../mermaid/Gantt.ts"
import * as GitGraph from "../../mermaid/GitGraph.ts"
import * as Info from "../../mermaid/Info.ts"
import * as Ishikawa from "../../mermaid/Ishikawa.ts"
import * as Journey from "../../mermaid/Journey.ts"
import * as Kanban from "../../mermaid/Kanban.ts"
import * as Mindmap from "../../mermaid/Mindmap.ts"
import * as Packet from "../../mermaid/Packet.ts"
import * as Pie from "../../mermaid/Pie.ts"
import * as Quadrant from "../../mermaid/Quadrant.ts"
import * as Radar from "../../mermaid/Radar.ts"
import * as Railroad from "../../mermaid/Railroad.ts"
import * as Requirement from "../../mermaid/Requirement.ts"
import * as Sankey from "../../mermaid/Sankey.ts"
import * as Sequence from "../../mermaid/Sequence.ts"
import * as State from "../../mermaid/State.ts"
import * as Swimlane from "../../mermaid/Swimlane.ts"
import * as Timeline from "../../mermaid/Timeline.ts"
import * as TreeView from "../../mermaid/TreeView.ts"
import * as Treemap from "../../mermaid/Treemap.ts"
import * as Usecase from "../../mermaid/Usecase.ts"
import * as Venn from "../../mermaid/Venn.ts"
import * as Wardley from "../../mermaid/Wardley.ts"
import * as XyChart from "../../mermaid/XyChart.ts"

export type Table = Readonly<{
  agentflow: Grammar.Grammar<Types.Agentflow.Model>
  architecture: Grammar.Grammar<Types.Architecture.Model>
  block: Grammar.Grammar<Types.Block.Model>
  c4: Grammar.Grammar<Types.C4.Model>
  class: Grammar.Grammar<Types.Class.Model>
  cynefin: Grammar.Grammar<Types.Cynefin.Model>
  er: Grammar.Grammar<Types.Er.Model>
  eventmodeling: Grammar.Grammar<Types.EventModeling.Model>
  flowchart: Grammar.Grammar<Types.Flowchart.Model>
  gantt: Grammar.Grammar<Types.Gantt.Model>
  gitGraph: Grammar.Grammar<Types.GitGraph.Model>
  info: Grammar.Grammar<Types.Info.Model>
  ishikawa: Grammar.Grammar<Types.Ishikawa.Model>
  journey: Grammar.Grammar<Types.Journey.Model>
  kanban: Grammar.Grammar<Types.Kanban.Model>
  mindmap: Grammar.Grammar<Types.Mindmap.Model>
  packet: Grammar.Grammar<Types.Packet.Model>
  pie: Grammar.Grammar<Types.Pie.Model>
  quadrantChart: Grammar.Grammar<Types.Quadrant.Model>
  radar: Grammar.Grammar<Types.Radar.Model>
  railroad: Grammar.Grammar<Types.Railroad.Model>
  requirement: Grammar.Grammar<Types.Requirement.Model>
  sankey: Grammar.Grammar<Types.Sankey.Model>
  sequence: Grammar.Grammar<Types.Sequence.Model>
  state: Grammar.Grammar<Types.State.Model>
  swimlane: Grammar.Grammar<Types.Swimlane.Model>
  timeline: Grammar.Grammar<Types.Timeline.Model>
  treeView: Grammar.Grammar<Types.TreeView.Model>
  treemap: Grammar.Grammar<Types.Treemap.Model>
  usecase: Grammar.Grammar<Types.Usecase.Model>
  venn: Grammar.Grammar<Types.Venn.Model>
  wardley: Grammar.Grammar<Types.Wardley.Model>
  xychart: Grammar.Grammar<Types.XyChart.Model>
}>

export const ALL: Table = {
  agentflow: Agentflow.grammar,
  architecture: Architecture.grammar,
  block: Block.grammar,
  c4: C4.grammar,
  class: Class.grammar,
  cynefin: Cynefin.grammar,
  er: Er.grammar,
  eventmodeling: EventModeling.grammar,
  flowchart: Flowchart.grammar,
  gantt: Gantt.grammar,
  gitGraph: GitGraph.grammar,
  info: Info.grammar,
  ishikawa: Ishikawa.grammar,
  journey: Journey.grammar,
  kanban: Kanban.grammar,
  mindmap: Mindmap.grammar,
  packet: Packet.grammar,
  pie: Pie.grammar,
  quadrantChart: Quadrant.grammar,
  radar: Radar.grammar,
  railroad: Railroad.grammar,
  requirement: Requirement.grammar,
  sankey: Sankey.grammar,
  sequence: Sequence.grammar,
  state: State.grammar,
  swimlane: Swimlane.grammar,
  timeline: Timeline.grammar,
  treeView: TreeView.grammar,
  treemap: Treemap.grammar,
  usecase: Usecase.grammar,
  venn: Venn.grammar,
  wardley: Wardley.grammar,
  xychart: XyChart.grammar,
}

/** Whether a name read at run time is a kind's. The table answers, so a page that reads Mermaid loads no Schema. */
const isKind = (name: string): name is Types.Name => Object.hasOwn(ALL, name)

/** The grammar of the kind a name read at run time names, or none where no kind has the name. */
export const get = (name: string): Option.Option<Grammar.Any> => (isKind(name) ? Option.some(ALL[name]) : Option.none())
