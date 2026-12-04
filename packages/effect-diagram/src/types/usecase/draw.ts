/**
 * Use case diagram, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * An actor is a figure over its label: a stick figure, a person outlined (`hollow`) or filled (`awesome`), its head
 * struck through for a business actor. A use case is an ellipse round its label, a rounded box for `rect`, struck
 * through for a business one; a stereotype goes in guillemets over the label. A boundary is a box round what it
 * holds, JSON data a box of its keys and values, a note the look's note shape joined to what it is for. An
 * association is a solid line with its ends, an include or an extend a dotted arrow labelled in guillemets, a
 * generalization a solid line to a hollow triangle.
 *
 * Forms, each filling only what the author left unset: `wide` (left to right, Mermaid's default), `tall` (top to
 * bottom), `narrow` (top to bottom, line labels as numbered notes), `stacked` (one box a row in one column).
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
import type { UseCaseDiagram } from "./model.ts"

const RELATIONSHIPS = { key: "relationships", id: "id", ends: ["from", "to"] as const }
// Figures in a 28 by 44 px box. The stick figure is its head, then one stroke for the legs, the body and the arms.
const HEAD = "M0.5 0C0.64 0 0.75 0.07 0.75 0.16C0.75 0.25 0.64 0.32 0.5 0.32C0.36 0.32 0.25 0.25 0.25 0.16" +
  "C0.25 0.07 0.36 0 0.5 0Z"
const STICK = `!${HEAD}M0.15 1L0.5 0.68L0.85 1L0.5 0.68L0.5 0.45L0.1 0.45L0.9 0.45L0.5 0.45L0.5 0.32`
const PERSON = "M0 1L0 0.64C0 0.5 0.18 0.43 0.36 0.42C0.27 0.38 0.22 0.3 0.22 0.21C0.22 0.09 0.35 0 0.5 0" +
  "C0.65 0 0.78 0.09 0.78 0.21C0.78 0.3 0.73 0.38 0.64 0.42C0.82 0.43 1 0.5 1 0.64L1 1Z"
const ELLIPSE = "M0.5 0C0.78 0 1 0.22 1 0.5C1 0.78 0.78 1 0.5 1C0.22 1 0 0.78 0 0.5C0 0.22 0.22 0 0.5 0Z"
const shapes = {
  actor: { path: STICK },
  "business-actor": { path: `${STICK}M0.3 0.3L0.7 0.02` },
  hollow: { path: `!${PERSON}` },
  awesome: { path: PERSON },
  ellipse: { path: ELLIPSE },
  "business-ellipse": { path: `${ELLIPSE}M0.1 0.75L0.3 0.12` }
}
const markers = { triangle: { path: "M0 0L1 0.5L0 1Z", size: 10, filled: false } }

/** Alt text: the title, the counts, and the first use cases. */
export const describe = (model: UseCaseDiagram): string => {
  const head = model.title === undefined ? "A use case diagram" : `${model.title}: a use case diagram`
  const first = model.useCases.slice(0, 4).map((u) => u.label ?? u.id).join("; ")
  const counts = `${counted(model.actors?.length ?? 0, "actor", "actors")}, ${
    counted(model.useCases.length, "use case", "use cases")
  }`
  const relationships = counted(model.relationships.length, "relationship", "relationships")
  return `${head} of ${counts} and ${relationships}${first === "" ? "" : `: ${first}`}.`
}
/** A JSON value as text: a string as it is at the top, quoted inside. */
const show = (v: unknown, top = false): string =>
  Array.isArray(v)
    ? `[${v.map((x) => show(x)).join(", ")}]`
    : typeof v === "object" && v !== null
    ? `{ ${Object.entries(v).map(([k, x]) => `"${k}": ${show(x)}`).join(", ")} }`
    : typeof v === "string" && !top
    ? `"${v}"`
    : String(v)

export const drawing: Diagram.Drawing<UseCaseDiagram> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const keys = new Map<string, string>()
  const say = (at: string, message: string) => problems.push({ code: "omitted", severity: "warning", at, message })
  const nodes: Array<Kit.NodeSpec> = []
  const groups = (model.boundaries ?? []).map((b) => ({
    key: `boundaries/${b.id}`,
    id: b.id,
    element: b,
    label: b.label ?? b.id
  }))
  for (const g of groups) keys.set(g.id, g.key)
  const node = (coll: string, n: { readonly id: string; readonly label?: string; readonly stereotype?: string }) => {
    const key = `${coll}/${n.id}`
    keys.set(n.id, key)
    const label = n.label ?? n.id
    return { key, id: n.id, element: n, label: n.stereotype === undefined ? label : `«${n.stereotype}»\n${label}` }
  }
  for (const a of model.actors ?? []) {
    const shape = a.kind ?? (a.business === true ? "business-actor" : "actor")
    const style = a.kind === "awesome" ? { fill: "strong" } : undefined
    nodes.push({
      ...node("actors", a),
      shape,
      figure: [28, 44],
      style,
      group: a.boundary && `boundaries/${a.boundary}`
    })
  }
  for (const u of model.useCases) {
    const shape = u.shape === "rect" ? "round" : u.business === true ? "business-ellipse" : "ellipse"
    nodes.push({ ...node("useCases", u), shape, group: u.boundary && `boundaries/${u.boundary}` })
  }
  for (const d of model.data ?? []) {
    const rows = Object.entries(d.json).map(([k, v]) => [k, show(v, true)])
    nodes.push({ ...node("data", d), shape: "box", sections: rows.length === 0 ? undefined : [rows] })
  }
  const edges = model.relationships.flatMap((r, i): Array<Kit.EdgeSpec> => {
    const [key, from, to] = [keysOf(model.relationships, RELATIONSHIPS)[i] ?? "", keys.get(r.from), keys.get(r.to)]
    if (from === undefined || to === undefined) {
      say(`/relationships/${key}/${from === undefined ? "from" : "to"}`, `the relationship ${key} names no part`)
      return []
    }
    const said = r.type === "include" || r.type === "extend" ? `«${r.type}»` : undefined
    const label = [said, r.label].filter((t) => t !== undefined).join(" ") || undefined
    const head = r.type === "generalization" ? "triangle" : r.head ?? "arrow"
    const line = said === undefined ? "solid" : "dotted"
    return [{
      key: `relationships/${key}`,
      id: key,
      element: r,
      from,
      to,
      line,
      head,
      tail: r.tail ?? "none",
      label,
      length: r.length
    }]
  })
  for (const n of model.notes ?? []) {
    const [key, to] = [`notes/${n.id}`, n.for === undefined ? undefined : keys.get(n.for)]
    nodes.push({ key, id: n.id, element: n, label: n.text, shape: "note" })
    if (to !== undefined) {
      edges.push({
        key: `${key}#for`,
        part: key,
        id: n.id,
        element: n,
        from: key,
        to,
        line: "dotted",
        head: "none",
        tail: "none"
      })
    }
  }
  const description = model.description ?? describe(model)
  return Kit.draw(
    { type: "usecase", title: model.title, description, nodes, edges, groups, shapes, markers, problems },
    context
  )
}

/** The graph kit's forms, wide first: Mermaid draws a use case diagram left to right. */
export const forms: ReadonlyArray<Fit.Form<UseCaseDiagram>> = /*#__PURE__*/ [1, 0, 2, 3].flatMap((i) =>
  Kit.forms[i] ?? []
)

export const engines: ReadonlyArray<Layout.Engine> = Kit.engines

export const drawable: Diagram.Drawable<UseCaseDiagram> = { name: "usecase", drawing, forms, engines }
