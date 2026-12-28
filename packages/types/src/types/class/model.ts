/**
 * Class diagram, part 1 of 4: the model Schema. Classes with their members as written, relations whose ends say
 * what they are (a triangle for inheritance, a diamond for aggregation, a filled one for composition), namespaces
 * that hold classes, and notes. Flowchart's shape: parts annotated, layout and look in the model; Mermaid's
 * `classDef` and `style` lines are look rules, `direction` is `layout.direction`.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** What a relation's end is drawn as: none, an arrow, a triangle (inheritance), a diamond, or a filled one. */
export const End = /*#__PURE__*/ Schema.Literals(["none", "arrow", "triangle", "diamond", "filled-diamond"])

export const Class = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    /** The name drawn, when not the id (`class A["A label"]`, a name in backticks). */
    label: M.str,
    /** The type a generic class takes: `Shape` in `Square~Shape~`. */
    generic: M.str,
    /** Words drawn in guillemets over the name: `interface`, `enumeration`. */
    annotations: M.strs,
    /** Attributes and methods as written (`+String name`, `+deposit(amount) bool`); one with `(` is a method. */
    members: M.strs,
    /** A lollipop is the open circle an interface is drawn as, its label beside it. */
    kind: M.optLit(["lollipop"]),
    namespace: M.optRef("namespaces", true),
    class: M.str,
    link: M.str
  }, ["Class", "A class with its attributes and methods"]))()

export const Relation = /*#__PURE__*/ (() =>
  M.struct({
    ...M.ends("classes"),
    /** The end at `to`; absent is none. */
    head: M.opt(End),
    /** The end at `from`; absent is none. */
    tail: M.opt(End),
    /** Dashed for a dependency or a realization; absent is solid. */
    line: M.optLit(["solid", "dashed"]),
    label: M.str,
    /** Counts beside the ends: `1`, `0..*`, `many`. */
    fromLabel: M.str,
    toLabel: M.str
  }, ["Relation", "A line between two classes, its ends saying what it is"]))()

export const Namespace = /*#__PURE__*/ (() => M.group("namespaces", "Namespace"))()
export const Note = /*#__PURE__*/ (() => M.note("classes"))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    classes: Part.collection(Class, { role: "node", label: "label" }),
    relations: Part.collection(Relation, { role: "edge", label: "label" }),
    namespaces: M.opt(Part.collection(Namespace, { role: "group", label: "label" })),
    notes: M.opt(Part.collection(Note, { role: "note", label: "text" }))
  }, { identifier: "ClassDiagram", title: "Class diagram" }).check(Part.acyclic("namespaces", "parent")))()

export interface ClassDiagram extends M.Of<typeof _Model> {}
export type End = typeof End.Type
export type Class = typeof Class.Type
export type Relation = typeof Relation.Type
export type Namespace = typeof Namespace.Type
export type Note = typeof Note.Type
export const Model: Schema.Codec<ClassDiagram, unknown> = _Model
