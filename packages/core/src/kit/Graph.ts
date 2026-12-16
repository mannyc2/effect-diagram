/**
 * What a node-and-edge drawing is written with, as flowchart, state, class, ER, C4, architecture, block, requirement,
 * use case, agent flow, mind map, ishikawa and tree view are. A type describes what it draws as a `Spec` (nodes, lines
 * and groups, each a part by key), and `draw` measures every label once, sizes each shape round its label from the
 * look's outline, lays the graph out with the chosen engine as one resumable run, and paints it in the look's tokens.
 *
 * - The spec: `Spec`, `NodeSpec`, `EdgeSpec` and `GroupSpec`, each a `PartSpec`; a node's picture (`ImageSpec`), above
 *   its label, before it, filling the node or as a badge, makes the node one scene group.
 * - Drawing: `draw`; `prepare` measures a spec ahead (`Prepared`) for a form that says what it needs before layout
 *   (`needs`), and an arrangement settles sizes and rules once the parts are measured (`Arranged`; kit/Grid's cells).
 * - What a graph type offers: its forms (`forms`), its engines (`engines`), the fields of a look rule it draws
 *   (`DRAWS`), and how its edges are keyed (`EDGES`).
 * - Cards: notes linked to what they are for (`addNotes`), warnings for parts left out (`omit`, `missingEnd`), and the
 *   hollow triangle of a generalisation (`TRIANGLE`).
 *
 * @since 1.0.0
 */
export { draw, DRAWS, EDGES, engines, forms } from "../internal/kits/graph.ts"
export type { Arranged } from "../internal/kits/graphArrange.ts"
export { addNotes, missingEnd, omit, TRIANGLE } from "../internal/kits/graphCards.ts"
export {
  type EdgeSpec,
  type GroupSpec,
  type ImageSpec,
  type NodeSpec,
  type PartSpec,
  prepare,
  type Prepared,
  type PreparedEdge,
  type PreparedGroup,
  type PreparedNode,
  type PreparedNudge,
  type PreparedPicture,
  type Spec
} from "../internal/kits/graphPrepare.ts"
export { needs } from "../internal/kits/needs.ts"
