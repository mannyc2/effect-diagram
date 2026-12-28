/**
 * Block diagram, part 1 of 4: the model Schema. Blocks in rows and columns: a grid of so many columns (all in one
 * row when unset) filled in order, each block spanning one column or more, spaces as empty cells, groups as blocks
 * holding a grid of their own, arrow blocks pointing ways, and edges between blocks. Flowchart's shape: parts
 * annotated, layout and look in the model; Mermaid's `style`, `classDef` and `class` lines are look rules and a
 * block's class.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** The shapes the look draws by name that Mermaid's block brackets stand for; absent is a box. */
// dprint-ignore: a table of names
export const Shape = /*#__PURE__*/ Schema.Literals([
  "round", "stadium", "subroutine", "cylinder", "circle", "dbl-circ", "odd", "diamond", "hexagon", "parallelogram",
  "lean-l", "trap-b", "trap-t"
])
/** A way an arrow block points: right, left, up, down, or x and y for both ways along an axis. */
export const Way = /*#__PURE__*/ Schema.Literals(["right", "left", "up", "down", "x", "y"])
const Count = /*#__PURE__*/ M.optInt(1, 1000)

export const Block = /*#__PURE__*/ (() =>
  M.struct({
    /** Absent on a space. */
    id: M.idOpt,
    /** A space (empty cells) or a group (a block holding a grid of its own); absent, a block. */
    kind: M.optLit(["space", "group"]),
    label: M.str,
    shape: M.opt(Shape),
    /** An arrow block's ways; absent, not an arrow. */
    points: M.opt(Schema.Array(Way)),
    /** The columns it spans; absent, one. */
    span: Count,
    /** A group's columns; absent, its blocks in one row. */
    columns: Count,
    /** The group it sits in; absent, the top grid. */
    parent: M.optRef("blocks", true),
    class: M.str
  }, ["Block", "A cell of the grid: a block, a space or a group"]))()

const End = /*#__PURE__*/ Schema.Literals(["arrow", "none"])
export const Edge = /*#__PURE__*/ (() =>
  M.struct({
    /** Optional: an edge without an id is keyed `from->to` (`#2` for repeats). */
    id: M.idOpt,
    ...M.ends("blocks"),
    label: M.str,
    line: M.optLit(["solid", "dotted", "thick"]),
    /** The end at `to`; absent is an arrow. */
    head: M.opt(End),
    /** The end at `from`; absent is none. */
    tail: M.opt(End)
  }, ["Edge", "A line between two blocks"]))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    /** The top grid's columns; absent, its blocks in one row. */
    columns: Count,
    blocks: Part.collection(Block, { role: "node", label: "label", order: true }),
    edges: Part.collection(Edge, { role: "edge", label: "label" })
  }, { identifier: "BlockDiagram", title: "Block diagram" }).check(Part.acyclic("blocks", "parent")))()

export interface BlockDiagram extends M.Of<typeof _Model> {}
export type Shape = typeof Shape.Type
export type Way = typeof Way.Type
export type Block = typeof Block.Type
export type Edge = typeof Edge.Type
export const Model: Schema.Codec<BlockDiagram, unknown> = _Model
