// Written by scripts/tables.ts from the modules in src/types and src/mermaid. Run `bun scripts/tables.ts` again, don't edit.
/**
 * `effect-diagram/types`: every type of diagram the library draws. Each is a module of its model as data (`Model`, a
 * Schema), the functions over the model (`type`: its title, check, drawing and words) and, where it has one, `make`,
 * which builds a model in code from a terser spec. No type knows how any text becomes its model. `Types` is the
 * service the data formats find a type in by its name: `layerAll` gives every type now, `layer` the ones a page
 * names, and `layerLazyAll` each the first time a text is of it.
 */
import type { Layer } from "effect"
import type * as Type from "../draw/Type.ts"
import * as Agentflow from "./Agentflow.ts"
import * as Architecture from "./Architecture.ts"
import * as Block from "./Block.ts"
import * as C4 from "./C4.ts"
import * as Class from "./Class.ts"
import * as Cynefin from "./Cynefin.ts"
import * as Er from "./Er.ts"
import * as EventModeling from "./EventModeling.ts"
import * as Flowchart from "./Flowchart.ts"
import * as Gantt from "./Gantt.ts"
import * as GitGraph from "./GitGraph.ts"
import * as Info from "./Info.ts"
import * as Ishikawa from "./Ishikawa.ts"
import * as Journey from "./Journey.ts"
import * as Kanban from "./Kanban.ts"
import * as Mindmap from "./Mindmap.ts"
import * as Packet from "./Packet.ts"
import * as Pie from "./Pie.ts"
import * as Quadrant from "./Quadrant.ts"
import * as Radar from "./Radar.ts"
import * as Railroad from "./Railroad.ts"
import * as Requirement from "./Requirement.ts"
import * as Sankey from "./Sankey.ts"
import * as Sequence from "./Sequence.ts"
import * as State from "./State.ts"
import * as Swimlane from "./Swimlane.ts"
import * as Timeline from "./Timeline.ts"
import * as TreeView from "./TreeView.ts"
import * as Treemap from "./Treemap.ts"
import * as Usecase from "./Usecase.ts"
import * as Venn from "./Venn.ts"
import * as Wardley from "./Wardley.ts"
import * as XyChart from "./XyChart.ts"
import { layer, type Types } from "./Types.ts"

export { Agentflow, Architecture, Block, C4, Class, Cynefin, Er, EventModeling, Flowchart, Gantt, GitGraph, Info, Ishikawa, Journey, Kanban, Mindmap, Packet, Pie, Quadrant, Radar, Railroad, Requirement, Sankey, Sequence, State, Swimlane, Timeline, TreeView, Treemap, Usecase, Venn, Wardley, XyChart }
export { layer, layerLazy, type Lookup, Types } from "./Types.ts"
export { layerLazyAll } from "./Lazy.ts"

/**
 * The name of a type of diagram the library draws.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Name =
  | "agentflow"
  | "architecture"
  | "block"
  | "c4"
  | "class"
  | "cynefin"
  | "er"
  | "eventmodeling"
  | "flowchart"
  | "gantt"
  | "gitGraph"
  | "info"
  | "ishikawa"
  | "journey"
  | "kanban"
  | "mindmap"
  | "packet"
  | "pie"
  | "quadrantChart"
  | "radar"
  | "railroad"
  | "requirement"
  | "sankey"
  | "sequence"
  | "state"
  | "swimlane"
  | "timeline"
  | "treeView"
  | "treemap"
  | "usecase"
  | "venn"
  | "wardley"
  | "xychart"

/**
 * Every type, loaded now, for a caller that reads them all. Each is held to a module of its own model, so a module
 * without its `Model` or its `type`, or whose two disagree, fails to compile.
 *
 * @stability stable
 * @category layers
 * @since 0.1.0
 */
export const layerAll: Layer.Layer<Types> = /* @__PURE__ */ layer(
  Agentflow satisfies Type.Module<Agentflow.Model>,
  Architecture satisfies Type.Module<Architecture.Model>,
  Block satisfies Type.Module<Block.Model>,
  C4 satisfies Type.Module<C4.Model>,
  Class satisfies Type.Module<Class.Model>,
  Cynefin satisfies Type.Module<Cynefin.Model>,
  Er satisfies Type.Module<Er.Model>,
  EventModeling satisfies Type.Module<EventModeling.Model>,
  Flowchart satisfies Type.Module<Flowchart.Model>,
  Gantt satisfies Type.Module<Gantt.Model>,
  GitGraph satisfies Type.Module<GitGraph.Model>,
  Info satisfies Type.Module<Info.Model>,
  Ishikawa satisfies Type.Module<Ishikawa.Model>,
  Journey satisfies Type.Module<Journey.Model>,
  Kanban satisfies Type.Module<Kanban.Model>,
  Mindmap satisfies Type.Module<Mindmap.Model>,
  Packet satisfies Type.Module<Packet.Model>,
  Pie satisfies Type.Module<Pie.Model>,
  Quadrant satisfies Type.Module<Quadrant.Model>,
  Radar satisfies Type.Module<Radar.Model>,
  Railroad satisfies Type.Module<Railroad.Model>,
  Requirement satisfies Type.Module<Requirement.Model>,
  Sankey satisfies Type.Module<Sankey.Model>,
  Sequence satisfies Type.Module<Sequence.Model>,
  State satisfies Type.Module<State.Model>,
  Swimlane satisfies Type.Module<Swimlane.Model>,
  Timeline satisfies Type.Module<Timeline.Model>,
  TreeView satisfies Type.Module<TreeView.Model>,
  Treemap satisfies Type.Module<Treemap.Model>,
  Usecase satisfies Type.Module<Usecase.Model>,
  Venn satisfies Type.Module<Venn.Model>,
  Wardley satisfies Type.Module<Wardley.Model>,
  XyChart satisfies Type.Module<XyChart.Model>,
)
