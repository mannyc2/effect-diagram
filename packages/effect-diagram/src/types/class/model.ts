/**
 * Class diagram, part 1 of 4: the model Schema. Classes with their members as written, relations whose ends say
 * what they are (a triangle for inheritance, a diamond for aggregation, a filled one for composition), namespaces
 * that hold classes, and notes. Flowchart's shape: parts annotated, layout and look in the model; Mermaid's
 * `classDef` and `style` lines are look rules, `direction` is `layout.direction`.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

/** What a relation's end is drawn as: none, an arrow, a triangle (inheritance), a diamond, or a filled one. */
export const End = /*#__PURE__*/ Schema.Literals(["none", "arrow", "triangle", "diamond", "filled-diamond"])

export const Class = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    /** The name drawn, when not the id (`class A["A label"]`, a name in backticks). */
    label: Schema.optionalKey(Schema.String),
    /** The type a generic class takes: `Shape` in `Square~Shape~`. */
    generic: Schema.optionalKey(Schema.String),
    /** Words drawn in guillemets over the name: `interface`, `enumeration`. */
    annotations: Schema.optionalKey(Schema.Array(Schema.String)),
    /** Attributes and methods as written (`+String name`, `+deposit(amount) bool`); one with `(` is a method. */
    members: Schema.optionalKey(Schema.Array(Schema.String)),
    /** A lollipop is the open circle an interface is drawn as, its label beside it. */
    kind: Schema.optionalKey(Schema.Literals(["lollipop"])),
    namespace: Schema.optionalKey(Part.ref("namespaces", { parent: true })),
    class: Schema.optionalKey(Schema.String),
    link: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Class", description: "A class with its attributes and methods" }))()

export const Relation = /*#__PURE__*/ (() =>
  Schema.Struct({
    from: Part.ref("classes", { end: "from" }),
    to: Part.ref("classes", { end: "to" }),
    /** The end at `to`; absent is none. */
    head: Schema.optionalKey(End),
    /** The end at `from`; absent is none. */
    tail: Schema.optionalKey(End),
    /** Dashed for a dependency or a realization; absent is solid. */
    line: Schema.optionalKey(Schema.Literals(["solid", "dashed"])),
    label: Schema.optionalKey(Schema.String),
    /** Counts beside the ends: `1`, `0..*`, `many`. */
    fromLabel: Schema.optionalKey(Schema.String),
    toLabel: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Relation", description: "A line between two classes, its ends saying what it is" }))()

export const Namespace = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    parent: Schema.optionalKey(Part.ref("namespaces", { parent: true }))
  }).annotate({ identifier: "Namespace" }))()

export const Note = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    text: Schema.String,
    /** The class the note is for; absent, the note stands alone. */
    for: Schema.optionalKey(Part.ref("classes"))
  }).annotate({ identifier: "Note" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    classes: Part.collection(Class, { role: "node", label: "label" }),
    relations: Part.collection(Relation, { role: "edge", label: "label" }),
    namespaces: Schema.optionalKey(Part.collection(Namespace, { role: "group", label: "label" })),
    notes: Schema.optionalKey(Part.collection(Note, { role: "note", label: "text" }))
  }).check(Part.acyclic("namespaces", "parent")).annotate({ identifier: "ClassDiagram", title: "Class diagram" }))()

export type ClassDiagram = typeof Model.Type
