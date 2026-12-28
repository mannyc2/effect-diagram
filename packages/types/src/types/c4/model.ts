/**
 * C4 diagram, part 1 of 4: the model Schema. The people, systems, containers and components of a piece of software,
 * the boundaries round them and the relations between them, at one of the C4 model's levels. Flowchart's shape: parts
 * annotated, layout and look in the model; Mermaid's `UpdateElementStyle` and `UpdateRelStyle` lines are look rules,
 * and its `UpdateLayoutConfig` the elements and boundaries a row holds.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** Which of the C4 model's diagrams it is: how much it shows. */
export const Level = /*#__PURE__*/ Schema.Literals(["context", "container", "component", "dynamic", "deployment"])
/** What an element is in the software's own terms. */
export const Kind = /*#__PURE__*/ Schema.Literals(["person", "system", "container", "component"])
const Count = /*#__PURE__*/ M.optInt(1, 1000)
const In = /*#__PURE__*/ M.optRef("boundaries", true)
/** The elements a row of a frame holds when `elementsInRow` is absent. */
export const ELEMENTS_IN_ROW = 4
/** The boundaries a row of a frame holds when `boundariesInRow` is absent. */
export const BOUNDARIES_IN_ROW = 2

export const Element = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    label: M.str,
    kind: Kind,
    /** A database is drawn as a cylinder and a queue as a tube; absent, a card. */
    variant: M.optLit(["database", "queue"]),
    /** Outside the software the diagram is about. */
    external: M.bool,
    technology: M.str,
    description: M.str,
    /** Tags, comma between. */
    tags: M.str,
    link: M.str,
    boundary: In
  }, ["Element", "A person, system, container or component"]))()

export const Boundary = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    label: M.str,
    /** What it encloses; absent, a plain `Boundary`. */
    kind: M.optLit(["enterprise", "system", "container", "node", "node-left", "node-right"]),
    technology: M.str,
    description: M.str,
    tags: M.str,
    link: M.str,
    boundary: In
  }, ["Boundary", "A frame round elements and other boundaries"]))()

export const Relation = /*#__PURE__*/ (() =>
  M.struct({
    /** Optional: a relation without an id is keyed `from->to` (`#2` for repeats). */
    id: M.idOpt,
    ...M.ends(["elements", "boundaries"]),
    label: M.str,
    technology: M.str,
    description: M.str,
    /** As written: `up`, `down`, `left`, `right`, `back`, or `both`; absent, `Rel`. */
    way: M.optLit(["up", "down", "left", "right", "back", "both"])
  }, ["Relation", "What one element or boundary does with another"]))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    /** Absent, `context`. */
    level: M.opt(Level),
    /** The elements a row of a frame holds; absent, {@link ELEMENTS_IN_ROW}. */
    elementsInRow: Count,
    /** The boundaries a row of a frame holds; absent, {@link BOUNDARIES_IN_ROW}. */
    boundariesInRow: Count,
    elements: Part.collection(Element, { role: "node", label: "label", order: true }),
    boundaries: M.opt(Part.collection(Boundary, { role: "group", label: "label", order: true })),
    relations: Part.collection(Relation, { role: "edge", label: "label" })
  }, { identifier: "C4Diagram", title: "C4 diagram" }).check(Part.acyclic("boundaries", "boundary")))()

export interface C4Diagram extends M.Of<typeof _Model> {}
export type Level = typeof Level.Type
export type Kind = typeof Kind.Type
export type Element = typeof Element.Type
export type Boundary = typeof Boundary.Type
export type Relation = typeof Relation.Type
export const Model: Schema.Codec<C4Diagram, unknown> = _Model
