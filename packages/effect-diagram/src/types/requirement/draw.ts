/**
 * Requirement diagram, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * A requirement is a box: its kind in guillemets over its name, then a compartment of what it says, a row each: its
 * number, its text, its risk and how it is verified. An element is a box the same way, its type and document under
 * it. A relation is a line labelled with its type in guillemets: `contains` solid with a circled cross at the
 * container, the rest dotted with an arrow at the part they name.
 *
 * Forms, each filling only what the author left unset: `tall` (top to bottom, Mermaid's default), `wide` (left to
 * right), `narrow` (top to bottom, line labels as numbered notes), then `stacked` (as narrow, one box a row) where
 * boxes side by side would scroll.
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
  // The stacked form's rules give way to a pin, which their align would move, unsaid by the layered engine.
  const rules = context.settings.rules ?? []
  if (!rules.some((r) => r._tag === "Pin") || !rules.some((r) => ours.has(r))) return Kit.draw(spec, context)
  return Kit.draw(spec, { ...context, settings: { ...context.settings, rules: rules.filter((r) => !ours.has(r)) } })
}

/** The stacked form's own rules, known by identity, so a drawing with a pin can leave them out. */
const ours = /*#__PURE__*/ new WeakSet<Layout.Rule>()

/**
 * The boxes in one column, each after the boxes whose lines lead to it (in the model's order among equals, and where
 * lines loop): an `Order` rule along the flow, for the layered engine (the default) only.
 */
const stacked = (model: RequirementDiagram): Layout.Settings => {
  if ((model.layout?.engine ?? "layered") !== "layered") return {}
  const reqs = new Set(model.requirements.map((r) => r.id))
  const keyOf = (id: string) => (reqs.has(id) ? `requirements/${id}` : `elements/${id}`)
  const left = [...model.requirements.map((r) => keyOf(r.id)), ...(model.elements ?? []).map((e) => `elements/${e.id}`)]
  const lines = model.relations.map((r) => [keyOf(r.from), keyOf(r.to)] as const).filter(([a, b]) => a !== b)
  const into = new Map<string, number>()
  for (const [, b] of lines) into.set(b, (into.get(b) ?? 0) + 1)
  const targets: Array<string> = []
  while (left.length > 0) {
    const [key = ""] = left.splice(Math.max(0, left.findIndex((k) => (into.get(k) ?? 0) <= 0)), 1)
    targets.push(key)
    for (const [a, b] of lines) if (a === key) into.set(b, (into.get(b) ?? 0) - 1)
  }
  const rules: ReadonlyArray<Layout.Rule> = [{ _tag: "Order", targets, axis: "flow" }, {
    _tag: "Align",
    targets,
    axis: "x"
  }]
  for (const r of rules) ours.add(r)
  return { rules }
}

/** One box a row, top to bottom, line labels as numbered notes. */
const stackedForm: Fit.Form<RequirementDiagram> = {
  name: "stacked",
  settings: (model) => ({ direction: "TB", edgeLabels: "notes", ...stacked(model) })
}

/** The graph's forms, then `stacked`. */
export const forms: ReadonlyArray<Fit.Form<RequirementDiagram>> = /*#__PURE__*/ (() => [...Kit.forms, stackedForm])()

export const engines: ReadonlyArray<Layout.Engine> = Kit.engines

export const drawable: Diagram.Drawable<RequirementDiagram> = { name: "requirement", drawing, forms, engines }
