/**
 * Block diagram, part 1 of 4: the model Schema. Blocks in rows and columns: a grid of so many columns (all in one
 * row when unset) filled in order, each block spanning one column or more, spaces as empty cells, groups as blocks
 * holding a grid of their own, arrow blocks pointing ways, and edges between blocks. Flowchart's shape: parts
 * annotated, layout and look in the model; Mermaid's `style`, `classDef` and `class` lines are look rules and a
 * block's class.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

/** The shapes the look draws by name that Mermaid's block brackets stand for; absent is a box. */
// dprint-ignore: a table of names
export const Shape = /*#__PURE__*/ Schema.Literals([
  "round", "stadium", "subroutine", "cylinder", "circle", "dbl-circ", "odd", "diamond", "hexagon", "parallelogram",
  "lean-l", "trap-b", "trap-t"
])
/** A way an arrow block points: right, left, up, down, or x and y for both ways along an axis. */
export const Way = /*#__PURE__*/ Schema.Literals(["right", "left", "up", "down", "x", "y"])
const Count = /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: 1, maximum: 1000 }))

export const Block = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Absent on a space. */
    id: Schema.optionalKey(Part.Id),
    /** A space (empty cells) or a group (a block holding a grid of its own); absent, a block. */
    kind: Schema.optionalKey(Schema.Literals(["space", "group"])),
    label: Schema.optionalKey(Schema.String),
    shape: Schema.optionalKey(Shape),
    /** An arrow block's ways; absent, not an arrow. */
    points: Schema.optionalKey(Schema.Array(Way)),
    /** The columns it spans; absent, one. */
    span: Schema.optionalKey(Count),
    /** A group's columns; absent, its blocks in one row. */
    columns: Schema.optionalKey(Count),
    /** The group it sits in; absent, the top grid. */
    parent: Schema.optionalKey(Part.ref("blocks", { parent: true })),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Block", description: "A cell of the grid: a block, a space or a group" }))()

const End = /*#__PURE__*/ Schema.Literals(["arrow", "none"])
export const Edge = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Optional: an edge without an id is keyed `from->to` (`#2` for repeats). */
    id: Schema.optionalKey(Part.Id),
    from: Part.ref("blocks", { end: "from" }),
    to: Part.ref("blocks", { end: "to" }),
    label: Schema.optionalKey(Schema.String),
    line: Schema.optionalKey(Schema.Literals(["solid", "dotted", "thick"])),
    /** The end at `to`; absent is an arrow. */
    head: Schema.optionalKey(End),
    /** The end at `from`; absent is none. */
    tail: Schema.optionalKey(End)
  }).annotate({ identifier: "Edge", description: "A line between two blocks" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    /** The top grid's columns; absent, its blocks in one row. */
    columns: Schema.optionalKey(Count),
    blocks: Part.collection(Block, { role: "node", label: "label", order: true }),
    edges: Part.collection(Edge, { role: "edge", label: "label" })
  }).check(Part.acyclic("blocks", "parent")).annotate({ identifier: "BlockDiagram", title: "Block diagram" }))()

export type BlockDiagram = typeof Model.Type
