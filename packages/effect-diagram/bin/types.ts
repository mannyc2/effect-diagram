/** Every type the bin serves, by its Mermaid codec, which carries the type: a new type is added here. */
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

export const types = [
  agentflow,
  architecture,
  block,
  c4,
  classDiagram,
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
]
