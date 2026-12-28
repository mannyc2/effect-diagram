/**
 * Flowchart, part 1 of 4: the model Schema. The reference type for every graph-family type (state, class, ER, C4,
 * architecture, block, requirement, mind map share its shape: parts annotated, layout and look in the model).
 *
 * A type is four modules so pages pay only for what they use:
 * - `model.ts` (this): the Schema. Readers, checks and agents load it; drawing does not. A page that draws imports
 *   only its type, `Flowchart`.
 * - `draw.ts`: the plain drawing, forms and engines as `drawable`, with type-only imports of the model, so a page
 *   that draws typed models never loads Schema.
 * - `index.ts`: `Diagram.make`, the model Schema with `drawable` attached.
 * - `mermaid.ts`: the grammar and the Mermaid codec.
 *
 * Mermaid `classDef` and `style` lines become look rules (`look.rules`), `flowchart LR` sets `layout.direction`, a
 * subgraph's `direction` becomes a `Group` rule. With no direction set, forms choose one for the width. The model
 * holds 54 shapes, edges that end at a node or a group, `~~~` lines, tails and lengths.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/**
 * The ten shapes the look draws by name, then Mermaid's short names, then the seven Mermaid draws that are not in
 * its documented table (folder to cloud); the reader maps Mermaid's aliases onto them.
 */
// dprint-ignore: a table of names
export const Shape = /*#__PURE__*/ Schema.Literals([
  "box", "round", "stadium", "diamond", "hexagon", "circle", "cylinder", "parallelogram", "subroutine", "note",
  "odd", "lean-l", "trap-b", "trap-t", "dbl-circ", "text", "notch-rect", "lin-rect", "sm-circ", "fr-circ", "fork",
  "hourglass", "brace", "brace-r", "braces", "bolt", "doc", "delay", "h-cyl", "lin-cyl", "curv-trap", "div-rect",
  "tri", "win-pane", "f-circ", "lin-doc", "notch-pent", "flip-tri", "sl-rect", "docs", "st-rect", "flag", "bow-rect",
  "cross-circ", "tag-doc", "tag-rect", "datastore", "folder", "bucket", "console", "browser", "person", "bang", "cloud"
])

const End = /*#__PURE__*/ Schema.Literals(["arrow", "none", "circle", "cross"])

export const Node = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    label: M.str,
    shape: M.opt(Shape),
    group: M.optRef("groups", true),
    class: M.str,
    link: M.str
  }, ["Node", "A step or decision"]))()

export const Edge = /*#__PURE__*/ (() =>
  M.struct({
    /** Optional: an edge without an id is keyed `from->to` (`#2` for repeats). */
    id: M.idOpt,
    ...M.ends(["nodes", "groups"]),
    label: M.str,
    line: M.optLit(["solid", "dotted", "thick", "invisible"]),
    /** The end at `to`; absent is an arrow. */
    head: M.opt(End),
    /** The end at `from`; absent is none. */
    tail: M.opt(End),
    /** The fewest ranks the edge spans (Mermaid's extra dashes); absent is one. */
    length: M.optInt(1, 16),
    class: M.str
  }, "Edge"))()

export const Group = /*#__PURE__*/ (() => M.struct({ ...M.groupFields("groups"), class: M.str }, "Group"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    nodes: Part.collection(Node, { role: "node", label: "label" }),
    edges: Part.collection(Edge, { role: "edge", label: "label" }),
    groups: M.opt(Part.collection(Group, { role: "group", label: "label" }))
  }, { identifier: "Flowchart", title: "Flowchart" }).check(Part.acyclic("groups", "parent")))()

export interface Flowchart extends M.Of<typeof _Model> {}
export type Shape = typeof Shape.Type
export type Node = typeof Node.Type
export type Edge = typeof Edge.Type
export type Group = typeof Group.Type
export const Model: Schema.Codec<Flowchart, unknown> = _Model
