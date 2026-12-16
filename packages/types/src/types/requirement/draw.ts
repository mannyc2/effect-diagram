/**
 * Requirement diagram, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * A requirement is a box: its kind in guillemets over its name, then a compartment of what it says, a row each: its
 * number, its text, its risk and how it is verified. An element is a box the same way, its type and document under
 * it. A relation is a line labelled with its type in guillemets: `contains` solid with a circled cross at the
 * container, the rest dotted with an arrow at the part they name.
 *
 * Forms: the graph kit's, `tall` (top to bottom, Mermaid's default), `wide`, `narrow` and `stacked`.
 * Engines: the graph kit's, layered (the default) and manual; grid when the host offers it by name
 * (`Layout.register([Layout.grid])`).
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import { namesOf, says } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import * as String from "effect/String"
import type { RequirementDiagram } from "./model.ts"

// dprint-ignore: a table
const KINDS = {
  requirement: "Requirement", functional: "Functional Requirement", interface: "Interface Requirement",
  performance: "Performance Requirement", physical: "Physical Requirement", "design-constraint": "Design Constraint"
}
/** A ring with a cross through it, at the end of a `contains` line at its container. */
const markers = {
  "circle-plus": {
    path: "M0.06 0.5C0.06 0.26 0.26 0.06 0.5 0.06C0.74 0.06 0.94 0.26 0.94 0.5C0.94 0.74 0.74 0.94 0.5 0.94" +
      "C0.26 0.94 0.06 0.74 0.06 0.5ZM0.5 0.06L0.5 0.94L0.5 0.5L0.06 0.5L0.94 0.5",
    size: 18,
    filled: false
  }
}

/** A compartment's row, when it has a value: `Risk` and `High`. */
const row = (name: string, value: string | undefined, cap = false): Array<Array<string>> =>
  value === undefined || value === "" ? [] : [[name, cap ? String.capitalize(value) : value]]

/** Alt text: the title, the counts, and the first requirements. */
export const describe = (model: RequirementDiagram): string =>
  says({
    title: model.title,
    kind: "requirement diagram",
    counts: [
      [model.requirements.length, "requirement", "requirements"],
      [model.elements?.length ?? 0, "element", "elements"],
      [model.relations.length, "relation", "relations"]
    ],
    items: namesOf(model.requirements)
  })

export const drawing: Diagram.Drawing<RequirementDiagram> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const reqs = new Set(Array.map(model.requirements, (r) => r.id))
  const els = new Set(Array.map(model.elements ?? [], (e) => e.id))
  const end = (id: string) => (reqs.has(id) ? `requirements/${id}` : els.has(id) ? `elements/${id}` : undefined)
  const box = (key: string, id: string, element: unknown, kind: string, name: string, rows: Array<Array<string>>) => ({
    key,
    id,
    element,
    label: `«${kind}»\n${name}`,
    shape: "box",
    sections: rows.length === 0 ? undefined : [rows]
  })
  const nodes: Array<Kit.NodeSpec> = [
    ...Array.map(
      model.requirements,
      (r) =>
        box(`requirements/${r.id}`, r.id, r, KINDS[r.kind ?? "requirement"], r.label ?? r.id, [
          ...row("ID", r.number),
          ...row("Text", r.text),
          ...row("Risk", r.risk, true),
          ...row("Verification", r.verification, true)
        ])
    ),
    ...Array.map(model.elements ?? [], (e) =>
      box(`elements/${e.id}`, e.id, e, "Element", e.label ?? e.id, [
        ...row("Type", e.type),
        ...row("Doc Ref", e.reference)
      ]))
  ]
  const keys = Part.keysOf(model.relations, { key: "relations", ends: ["from", "to"] })
  const edges = Array.flatMap(model.relations, (r, i): Array<Kit.EdgeSpec> => {
    const id = keys[i] ?? ""
    const from = end(r.from)
    const to = end(r.to)
    if (from === undefined || to === undefined) {
      return Kit.missingEnd(problems, "relations", id, from === undefined, "relation", "part")
    }
    const contains = r.type === "contains"
    return [{
      key: `relations/${id}`,
      id,
      element: r,
      from,
      to,
      line: contains ? "solid" : "dotted",
      head: contains ? "none" : "arrow",
      tail: contains ? "circle-plus" : "none",
      label: `«${r.type}»`
    }]
  })
  const description = model.description ?? describe(model)
  return Kit.draw(
    { type: "requirement", title: model.title, description, nodes, edges, groups: [], markers, problems },
    context
  )
}

/** The graph kit's forms: tall, wide, narrow and stacked. */
export const forms: ReadonlyArray<Fit.Form<RequirementDiagram>> = Kit.forms

export const engines: ReadonlyArray<Layout.Engine> = Kit.engines

export const drawable: Diagram.Drawable<RequirementDiagram> = {
  name: "requirement",
  describe,
  drawing,
  forms,
  engines,
  draws: Kit.DRAWS
}
