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
 * (`Layout.provide([Layout.grid])`).
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Kit from "../../internal/graph.ts"
import { counted, keysOf } from "../../internal/keys.ts"
import type * as Layout from "../../Layout.ts"
import type * as Problem from "../../Problem.ts"
import type { RequirementDiagram } from "./model.ts"

const RELATIONS = { key: "relations", id: "id", ends: ["from", "to"] as const }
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
  value === undefined || value === "" ? [] : [[name, cap ? value.charAt(0).toUpperCase() + value.slice(1) : value]]

/** Alt text: the title, the counts, and the first requirements. */
export const describe = (model: RequirementDiagram): string => {
  const head = model.title === undefined ? "A requirement diagram" : `${model.title}: a requirement diagram`
  const first = model.requirements.slice(0, 4).map((r) => r.label ?? r.id).join("; ")
  const elements = counted(model.elements?.length ?? 0, "element", "elements")
  const counts = `${counted(model.requirements.length, "requirement", "requirements")}, ${elements}`
  return `${head} of ${counts} and ${counted(model.relations.length, "relation", "relations")}${
    first === "" ? "" : `: ${first}`
  }.`
}

export const drawing: Diagram.Drawing<RequirementDiagram> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const reqs = new Set(model.requirements.map((r) => r.id))
  const els = new Set((model.elements ?? []).map((e) => e.id))
  const end = (id: string) => (reqs.has(id) ? `requirements/${id}` : els.has(id) ? `elements/${id}` : undefined)
  const keys = keysOf(model.relations, RELATIONS)
  const box = (key: string, id: string, element: unknown, kind: string, name: string, rows: Array<Array<string>>) => ({
    key,
    id,
    element,
    label: `«${kind}»\n${name}`,
    shape: "box",
    sections: rows.length === 0 ? undefined : [rows]
  })
  const nodes: Array<Kit.NodeSpec> = [
    ...model.requirements.map((r) =>
      box(`requirements/${r.id}`, r.id, r, KINDS[r.kind ?? "requirement"], r.label ?? r.id, [
        ...row("ID", r.number),
        ...row("Text", r.text),
        ...row("Risk", r.risk, true),
        ...row("Verification", r.verification, true)
      ])
    ),
    ...(model.elements ?? []).map((e) =>
      box(`elements/${e.id}`, e.id, e, "Element", e.label ?? e.id, [
        ...row("Type", e.type),
        ...row("Doc Ref", e.reference)
      ])
    )
  ]
  const edges = model.relations.flatMap((r, i): Array<Kit.EdgeSpec> => {
    const [key, from, to] = [keys[i] ?? "", end(r.from), end(r.to)]
    if (from === undefined || to === undefined) {
      const at = `/relations/${key}/${from === undefined ? "from" : "to"}`
      problems.push({ code: "omitted", severity: "warning", at, message: `the relation ${key} names no part` })
      return []
    }
    const contains = r.type === "contains"
    const line = contains ? "solid" : "dotted"
    const ends = contains ? { head: "none", tail: "circle-plus" } : { head: "arrow", tail: "none" }
    return [{ key: `relations/${key}`, id: key, element: r, from, to, line, ...ends, label: `«${r.type}»` }]
  })
  const description = model.description ?? describe(model)
  const spec = { type: "requirement", title: model.title, description, nodes, edges, groups: [], markers, problems }
  return Kit.draw(spec, context)
}

/** The graph kit's forms: tall, wide, narrow and stacked. */
export const forms: ReadonlyArray<Fit.Form<RequirementDiagram>> = Kit.forms

export const engines: ReadonlyArray<Layout.Engine> = Kit.engines

export const drawable: Diagram.Drawable<RequirementDiagram> = { name: "requirement", drawing, forms, engines }
