/**
 * Requirement diagram, part 1 of 4: the model Schema. Requirements with the number they go by, their text, their
 * risk and how they are verified; elements that satisfy, verify or trace them; and the relations between the two.
 * Flowchart's shape: parts annotated, layout and look in the model; Mermaid's `classDef` and `style` lines are look
 * rules, `direction` is `layout.direction`.
 *
 * @since 1.0.0
 */
import * as M from "@effect-diagram/core/kit/Model"
import * as Part from "@effect-diagram/doc/Part"
import * as Schema from "effect/Schema"

/** What a requirement is: a plain one, functional, interface, performance, physical, or a design constraint. */
export const Kind = /*#__PURE__*/ Schema.Literals(
  ["requirement", "functional", "interface", "performance", "physical", "design-constraint"]
)
/** What a relation says its `from` does to its `to`. */
export const RelationType = /*#__PURE__*/ Schema.Literals(
  ["contains", "copies", "derives", "satisfies", "verifies", "refines", "traces"]
)

export const Requirement = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    /** The name drawn, when not the id: a quoted name an id cannot hold. */
    label: M.str,
    /** Absent is a plain requirement. */
    kind: M.opt(Kind),
    /** The number it goes by, `1.2.1` (Mermaid's `id:`). */
    number: M.str,
    text: M.str,
    risk: M.optLit(["low", "medium", "high"]),
    /** How it is shown to be met (Mermaid's `verifymethod:`). */
    verification: M.optLit(["analysis", "demonstration", "inspection", "test"]),
    class: M.str
  }, ["Requirement", "Something the system must do or be"]))()

export const Element = /*#__PURE__*/ (() =>
  M.struct({
    id: Part.Id,
    label: M.str,
    /** What it is: `simulation`, `service`, `test suite` (Mermaid's `type:`). */
    type: M.str,
    /** Where its document is (Mermaid's `docref:`). */
    reference: M.str,
    class: M.str
  }, ["Element", "Something that meets, verifies or traces a requirement"]))()

export const Relation = /*#__PURE__*/ (() =>
  M.struct({
    /** A requirement or an element. */
    ...M.ends(["requirements", "elements"]),
    type: RelationType
  }, ["Relation", "An arrow from one part to another, named for what it means"]))()

const _Model = /*#__PURE__*/ (() =>
  M.model({
    requirements: Part.collection(Requirement, { role: "node", label: "label" }),
    elements: M.opt(Part.collection(Element, { role: "node", label: "label" })),
    relations: Part.collection(Relation, { role: "edge", label: "type" })
  }, { identifier: "RequirementDiagram", title: "Requirement diagram" }))()

export interface RequirementDiagram extends M.Of<typeof _Model> {}
export type Kind = typeof Kind.Type
export type RelationType = typeof RelationType.Type
export type Requirement = typeof Requirement.Type
export type Element = typeof Element.Type
export type Relation = typeof Relation.Type
export const Model: Schema.Codec<RequirementDiagram, unknown> = _Model
