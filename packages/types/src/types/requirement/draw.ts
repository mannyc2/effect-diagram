/**
 * Requirement diagram. A requirement is a box: its kind in guillemets over its name, then a compartment of what it
 * says, a row each: its number, its text, its risk and how it is verified. An element is a box the same way, its type
 * and document under it. A relation is a line labelled with its type in guillemets: `contains` solid with a circled
 * cross at the container, the rest dotted with an arrow at the part they name.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import { graph, lines, parts } from "@effect-diagram/core/kit/Table"
import * as Array from "effect/Array"
import * as String from "effect/String"
import type { RequirementDiagram } from "./model.ts"

// dprint-ignore: a table
const KINDS = {
  requirement: "Requirement", functional: "Functional Requirement", interface: "Interface Requirement",
  performance: "Performance Requirement", physical: "Physical Requirement", "design-constraint": "Design Constraint"
}
/** A ring with a cross through it, at the end of a `contains` line at its container. */
const PLUS = "M0.06 0.5C0.06 0.26 0.26 0.06 0.5 0.06C0.74 0.06 0.94 0.26 0.94 0.5C0.94 0.74 0.74 0.94 0.5 0.94" +
  "C0.26 0.94 0.06 0.74 0.06 0.5ZM0.5 0.06L0.5 0.94L0.5 0.5L0.06 0.5L0.94 0.5"

/** A card: its kind over its name, then a row for each field with a value. */
const card = (kind: string, name: string, fields: ReadonlyArray<readonly [string, string | undefined]>) => {
  const rows = Array.filter(fields, (f): f is readonly [string, string] => f[1] !== undefined && f[1] !== "")
  return { label: `«${kind}»\n${name}`, sections: rows.length === 0 ? undefined : [rows] }
}

export const drawable: Diagram.Drawable<RequirementDiagram> = /*#__PURE__*/ graph<RequirementDiagram>({
  name: "requirement",
  kind: "requirement diagram",
  counts: (m) => [
    [m.requirements.length, "requirement", "requirements"],
    [m.elements?.length ?? 0, "element", "elements"],
    [m.relations.length, "relation", "relations"]
  ],
  names: (m) => m.requirements,
  parts: (m) => [
    ...parts("requirements", m.requirements, (r) =>
      card(KINDS[r.kind ?? "requirement"], r.label ?? r.id, [
        ["ID", r.number],
        ["Text", r.text],
        ["Risk", String.capitalize(r.risk ?? "")],
        ["Verification", String.capitalize(r.verification ?? "")]
      ])),
    ...parts(
      "elements",
      m.elements,
      ({ id, label = id, reference, type }) => card("Element", label, [["Type", type], ["Doc Ref", reference]])
    )
  ],
  lines: (m) =>
    lines("relations", "relation", m.relations, ({ type }) =>
      type === "contains"
        ? { label: "«contains»", head: "none", tail: "circle-plus" }
        : { label: `«${type}»`, line: "dotted" }),
  markers: { "circle-plus": { path: PLUS, size: 18, filled: false } }
})
