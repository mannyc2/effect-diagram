// Written by scripts/tables.ts from the modules in src/types and src/mermaid. Run `bun scripts/tables.ts` again, don't edit.
/**
 * The keywords of every kind Mermaid's grammars read, each kind's in its grammar's order: the kind, Mermaid's name
 * for it, and the start of a first line that names it. A text's kind is found here before any grammar loads.
 */
import type { Name } from "../types/index.ts"

/**
 * Each kind's keywords, as its grammar gives them: the kind, Mermaid's name for it, and the start of a first line
 * that names it.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const KEYWORDS: ReadonlyArray<readonly [Name, string, RegExp]> = [
  ["agentflow", "agentflow", /^\s*agentflow-beta\b/],
  ["architecture", "architecture", /^\s*architecture/],
  ["block", "block", /^\s*block(-beta)?/],
  ["c4", "c4", /^\s*(?:C4Context|C4Container|C4Component|C4Dynamic|C4Deployment)/],
  ["class", "classDiagram", /^\s*classDiagram/],
  ["cynefin", "cynefin", /^\s*cynefin-beta(?:[\s:]|$)/],
  ["er", "er", /^\s*erDiagram/],
  ["eventmodeling", "eventmodeling", /^\s*eventmodeling/],
  ["flowchart", "flowchart-elk", /^\s*flowchart-elk/],
  ["flowchart", "flowchart-v2", /^\s*(graph|flowchart)/],
  ["gantt", "gantt", /^\s*gantt/],
  ["gitGraph", "gitGraph", /^\s*gitGraph/],
  ["info", "info", /^\s*info/],
  ["ishikawa", "ishikawa", /^\s*ishikawa(-beta)?\b/i],
  ["journey", "journey", /^\s*journey/],
  ["kanban", "kanban", /^\s*kanban/],
  ["mindmap", "mindmap", /^\s*mindmap/],
  ["packet", "packet", /^\s*packet(-beta)?/],
  ["pie", "pie", /^\s*pie/],
  ["quadrantChart", "quadrantChart", /^\s*quadrantChart/],
  ["radar", "radar", /^\s*radar-beta/],
  ["railroad", "railroad", /^\s*railroad-beta/i],
  ["railroad", "railroadEbnf", /^\s*railroad-ebnf-beta/i],
  ["railroad", "railroadAbnf", /^\s*railroad-abnf-beta/i],
  ["railroad", "railroadPeg", /^\s*railroad-peg-beta/i],
  ["requirement", "requirement", /^\s*requirement(Diagram)?/],
  ["sankey", "sankey", /^\s*sankey(-beta)?/],
  ["sequence", "sequence", /^\s*sequenceDiagram/],
  ["state", "stateDiagram", /^\s*stateDiagram/],
  ["swimlane", "swimlane", /^\s*swimlane-beta\b/],
  ["timeline", "timeline", /^\s*timeline/],
  ["treeView", "treeView", /^\s*treeView-beta/],
  ["treemap", "treemap", /^\s*treemap/],
  ["usecase", "usecase", /^\s*usecase-beta(?:\s|$)/],
  ["venn", "venn", /^\s*venn-beta/],
  ["wardley", "wardley", /^\s*wardley-beta/i],
  ["xychart", "xychart", /^\s*xychart(-beta)?/],
]
