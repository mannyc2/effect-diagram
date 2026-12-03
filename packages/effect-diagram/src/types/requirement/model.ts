/**
 * Requirement diagram, part 1 of 4: the model Schema. Requirements with the number they go by, their text, their
 * risk and how they are verified; elements that satisfy, verify or trace them; and the relations between the two.
 * Flowchart's shape: parts annotated, layout and look in the model; Mermaid's `classDef` and `style` lines are look
 * rules, `direction` is `layout.direction`.
 *
 * @since 1.0.0
 */
import * as Schema from "effect/Schema"
import * as Diagram from "../../Diagram.ts"
import * as Part from "../../Part.ts"

/** What a requirement is: a plain one, functional, interface, performance, physical, or a design constraint. */
export const Kind = /*#__PURE__*/ Schema.Literals(
  ["requirement", "functional", "interface", "performance", "physical", "design-constraint"]
)
/** What a relation says its `from` does to its `to`. */
export const RelationType = /*#__PURE__*/ Schema.Literals(
  ["contains", "copies", "derives", "satisfies", "verifies", "refines", "traces"]
)

export const Requirement = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    /** The name drawn, when not the id: a quoted name an id cannot hold. */
    label: Schema.optionalKey(Schema.String),
    /** Absent is a plain requirement. */
    kind: Schema.optionalKey(Kind),
    /** The number it goes by, `1.2.1` (Mermaid's `id:`). */
    number: Schema.optionalKey(Schema.String),
    text: Schema.optionalKey(Schema.String),
    risk: Schema.optionalKey(Schema.Literals(["low", "medium", "high"])),
    /** How it is shown to be met (Mermaid's `verifymethod:`). */
    verification: Schema.optionalKey(Schema.Literals(["analysis", "demonstration", "inspection", "test"])),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Requirement", description: "Something the system must do or be" }))()

export const Element = /*#__PURE__*/ (() =>
  Schema.Struct({
    id: Part.Id,
    label: Schema.optionalKey(Schema.String),
    /** What it is: `simulation`, `service`, `test suite` (Mermaid's `type:`). */
    type: Schema.optionalKey(Schema.String),
    /** Where its document is (Mermaid's `docref:`). */
    reference: Schema.optionalKey(Schema.String),
    class: Schema.optionalKey(Schema.String)
  }).annotate({ identifier: "Element", description: "Something that meets, verifies or traces a requirement" }))()

export const Relation = /*#__PURE__*/ (() =>
  Schema.Struct({
    /** A requirement or an element. */
    from: Part.ref(["requirements", "elements"], { end: "from" }),
    to: Part.ref(["requirements", "elements"], { end: "to" }),
    type: RelationType
  }).annotate({ identifier: "Relation", description: "An arrow from one part to another, named for what it means" }))()

export const Model = /*#__PURE__*/ (() =>
  Schema.Struct({
    ...Diagram.fields,
    requirements: Part.collection(Requirement, { role: "node", label: "label" }),
    elements: Schema.optionalKey(Part.collection(Element, { role: "node", label: "label" })),
    relations: Part.collection(Relation, { role: "edge" })
  }).annotate({ identifier: "RequirementDiagram", title: "Requirement diagram" }))()

export type RequirementDiagram = typeof Model.Type
