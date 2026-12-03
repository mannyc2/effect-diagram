/**
 * C4 diagram, part 1 of 4: the model Schema. The people, systems, containers and components of a piece of software,
 * the boundaries round them and the relations between them, at one of the C4 model's levels. Flowchart's shape: parts
 * annotated, layout and look in the model; Mermaid's `UpdateElementStyle` and `UpdateRelStyle` lines are look rules,
 * and its `UpdateLayoutConfig` the elements and boundaries a row holds.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

/** Which of the C4 model's diagrams it is: how much it shows. */
export const Level = /*#__PURE__*/ Schema.Literals(["context", "container", "component", "dynamic", "deployment"])
/** What an element is in the software's own terms. */
export const Kind = /*#__PURE__*/ Schema.Literals(["person", "system", "container", "component"])
const Count = /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: 1, maximum: 1000 }))
const Words = /*#__PURE__*/ Schema.optionalKey(Schema.String)
const In = /*#__PURE__*/ Schema.optionalKey(/*#__PURE__*/ Part.ref("boundaries", { parent: true }))

export const Element = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    /** The element's name; absent, its id. */
    label: Words,
    kind: Kind,
    /** A database is drawn as a cylinder and a queue as a tube; absent, a card. */
    variant: Schema.optionalKey(Schema.Literals(["database", "queue"])),
    /** Outside the software the diagram is about. */
    external: Schema.optionalKey(Schema.Boolean),
    /** What it is built with: Java, Spring MVC. */
    technology: Words,
    /** What it does, in a sentence. */
    description: Words,
    /** Tags, comma between. */
    tags: Words,
    /** Where pressing the element goes. */
    link: Words,
    /** The boundary it sits in; absent, the top. */
    boundary: In
  }).annotate({ identifier: "Element", description: "A person, system, container or component" }))()

export const Boundary = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    /** The name at the top of its frame; absent, its id. */
    label: Words,
    /** What it encloses: Mermaid's `Enterprise_Boundary`, `System_Boundary`, `Container_Boundary`, `Node`, `Node_L`
     * and `Node_R`; absent, a plain `Boundary`. */
    kind: Schema.optionalKey(Schema.Literals(["enterprise", "system", "container", "node", "node-left", "node-right"])),
    /** The type it says it is, drawn under its name: a node's `Ubuntu 16.04 LTS`. */
    technology: Words,
    description: Words,
    tags: Words,
    link: Words,
    /** The boundary it sits in; absent, the top. */
    boundary: In
  }).annotate({ identifier: "Boundary", description: "A frame round elements and other boundaries" }))()

const ENDS = ["elements", "boundaries"]
export const Relation = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** Optional: a relation without an id is keyed `from->to` (`#2` for repeats). */
    id: Schema.optionalKey(Part.Id),
    from: Part.ref(ENDS, { end: "from" }),
    to: Part.ref(ENDS, { end: "to" }),
    /** What it is: Uses, Sends e-mails to. */
    label: Words,
    /** How it happens: HTTPS, SMTP. */
    technology: Words,
    description: Words,
    /** As written: `up`, `down`, `left` or `right` (Mermaid's `Rel_U` ...), `back` (`Rel_Back`, drawn from `to` to
     * `from`) or `both` (`BiRel`, a head at each end); absent, `Rel`. */
    way: Schema.optionalKey(Schema.Literals(["up", "down", "left", "right", "back", "both"]))
  }).annotate({ identifier: "Relation", description: "What one element or boundary does with another" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    /** Absent, `context`. */
    level: Schema.optionalKey(Level),
    /** The elements a row of a frame holds; absent, 4. */
    elementsInRow: Schema.optionalKey(Count),
    /** The boundaries a row of a frame holds; absent, 2. */
    boundariesInRow: Schema.optionalKey(Count),
    elements: Part.collection(Element, { role: "node", label: "label", order: true }),
    boundaries: Schema.optionalKey(Part.collection(Boundary, { role: "group", label: "label", order: true })),
    relations: Part.collection(Relation, { role: "edge", label: "label" })
  }).check(Part.acyclic("boundaries", "boundary")).annotate({ identifier: "C4Diagram", title: "C4 diagram" }))()

export type C4Diagram = typeof Model.Type
