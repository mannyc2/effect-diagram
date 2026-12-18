/**
 * C4 diagram, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * An element is a card (a database a cylinder, a queue a tube) with its kind, its name, its technology in brackets
 * and its description: a person or a system in the accent, a container tinted, a component plain, an external one
 * grey. A boundary is a frame with its name, and its type in brackets. As Mermaid places them, each frame holds its
 * elements in rows (`ELEMENTS_IN_ROW` to a row, or `elementsInRow`), then its boundaries in rows (`BOUNDARIES_IN_ROW`,
 * or `boundariesInRow`), in the order written. A relation is a line with its label and its technology; `back` runs
 * from `to` to `from`, `both` has a head at each end.
 *
 * The manual engine (the default) puts each element in its row; layered and grid lay the elements out as a graph
 * instead. Forms: `rows`, then `column`, one element and one boundary to a row, then `notes`, the column with its line
 * labels as numbered notes.
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import { namesOf, says } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Cells from "@effect-diagram/core/kit/Grid"
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as String from "effect/String"
import { BOUNDARIES_IN_ROW, type C4Diagram, ELEMENTS_IN_ROW } from "./model.ts"

type Element = C4Diagram["elements"][number]
const RELATIONS: Part.Keying = { key: "relations", ends: ["from", "to"] }
const NAMES: Readonly<Record<string, string>> = { system: "software system" }
// dprint-ignore: a table of tones by kind, an external element grey
const TONE: Readonly<Record<string, Look.Style>> = {
  person: { fill: "accent", stroke: "accent", color: "textOnAccent" },
  system: { fill: "accent", stroke: "accent", color: "textOnAccent" },
  container: { fill: "accentTint", stroke: "accentLine", color: "text" },
  component: { fill: "surface", stroke: "accentLine", color: "text" },
  external: { fill: "muted", stroke: "strong", color: "text" }
}

/** A card's words: its kind in guillemets, its name, its technology in brackets, and its description. */
const said = (e: Element): string => {
  const kind = `${e.external === true ? "external " : ""}${NAMES[e.kind] ?? e.kind}${e.variant ? ` ${e.variant}` : ""}`
  const tech = e.technology === undefined || e.technology === "" ? [] : [`[${e.technology}]`]
  return Array.join([`«${kind}»`, e.label ?? e.id, ...tech, ...(e.description ? [e.description] : [])], "\n")
}

/** Alt text: the level, the counts, and the first elements. */
export const describe = (model: C4Diagram): string =>
  says({
    title: model.title,
    kind: `C4 ${model.level ?? "context"} diagram`,
    counts: [
      [model.elements.length, "element", "elements"],
      [model.boundaries?.length ?? 0, "boundary", "boundaries"],
      [model.relations.length, "relation", "relations"]
    ],
    items: namesOf(model.elements)
  })

export const drawing: Diagram.Drawing<C4Diagram> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const bounds = model.boundaries ?? []
  const known = new Set(Array.map(bounds, (b) => b.id))
  const frame = (id: string | undefined) => (id !== undefined && known.has(id) ? `boundaries/${id}` : "")
  const kids = new Map<string, Array<Cells.Item>>()
  const add = (grid: string, it: Cells.Item) => void (kids.get(grid) ?? kids.set(grid, []).get(grid))?.push(it)
  const at = new Map<string, string>()
  const groups = Array.map(bounds, (b): Kit.GroupSpec => {
    const key = `boundaries/${b.id}`
    const parent = frame(b.boundary)
    add(`${parent}#b`, Cells.item(key, true, false))
    at.set(b.id, key)
    const label = `${b.label ?? b.id}${b.technology ? `\n[${b.technology}]` : ""}`
    return { key, id: b.id, element: b, label, parent: parent || undefined }
  })
  const keys = Part.keysOf(model.elements, { key: "elements", id: "id" })
  const nodes = Array.map(model.elements, (e, i): Kit.NodeSpec => {
    const key = `elements/${keys[i] ?? ""}`
    const group = frame(e.boundary)
    add(`${group}#e`, Cells.item(key, false, true))
    at.set(e.id, key)
    const shape = e.variant === "database" ? "cylinder" : e.variant === "queue" ? "h-cyl" : "round"
    return { key, id: e.id, element: e, label: said(e), shape, group: group || undefined, link: e.link }
  })
  // Each frame a column of two grids: its elements' rows, then its boundaries'.
  const columns = new Map<string, number | undefined>()
  for (const f of ["", ...Array.map(groups, (g) => g.key)]) {
    kids.set(f, Array.map(Array.filter(["#e", "#b"], (r) => kids.has(f + r)), (r) => Cells.item(f + r, true, false)))
    columns.set(f, 1)
    columns.set(`${f}#e`, Math.min(model.elementsInRow ?? ELEMENTS_IN_ROW, kids.get(`${f}#e`)?.length ?? 1))
    columns.set(`${f}#b`, Math.min(model.boundariesInRow ?? BOUNDARIES_IN_ROW, kids.get(`${f}#b`)?.length ?? 1))
  }
  const relKeys = Part.keysOf(model.relations, RELATIONS)
  const edges = Array.flatMap(model.relations, (r, i): Array<Kit.EdgeSpec> => {
    const key = `relations/${relKeys[i] ?? ""}`
    const [a, b] = r.way === "back" ? [r.to, r.from] : [r.from, r.to]
    const from = at.get(a)
    const to = at.get(b)
    if (from === undefined || to === undefined) {
      return (Kit.omit(
        problems,
        `/${key}`,
        `the relation's end ${from === undefined ? a : b} is no element or boundary`
      ),
        [])
    }
    const label = r.technology ? String.trim(`${r.label ?? ""} [${r.technology}]`) : r.label
    const tail = r.way === "both" ? "arrow" : "none"
    return [{ key, id: relKeys[i] ?? "", element: r, from, to, label, line: "solid", head: "arrow", tail }]
  })
  const description = model.description ?? describe(model)
  const spec = { type: "c4", title: model.title, description, nodes, edges, groups, problems }
  // Room between the cards for a line and its words, as wide as the widest words and as tall as the tallest.
  return Kit.draw(spec, context, (p) => {
    const words = Array.map(p.edges, (e) => e.text ?? { width: 0, height: 0 })
    const room = [
      Math.max(48, ...Array.map(words, (t) => t.width + 24)),
      Math.max(56, ...Array.map(words, (t) => t.height + 32))
    ] as const
    return Cells.arrange(kids, columns, false, p, room, "fit")
  })
}

const COLUMN: Fit.Form<C4Diagram>["restate"] = () => [
  { op: "add", path: "/elementsInRow", value: 1 },
  { op: "add", path: "/boundariesInRow", value: 1 }
]
export const forms: ReadonlyArray<Fit.Form<C4Diagram>> = [
  { name: "rows", settings: () => ({ engine: "manual" }) },
  { name: "column", settings: () => ({ engine: "manual" }), restate: COLUMN },
  { name: "notes", settings: () => ({ engine: "manual", edgeLabels: "notes" }), restate: COLUMN }
]

/** The manual engine first (each element in its row), then layered and grid. */
export const engines: ReadonlyArray<Layout.Engine> = [Layout.manual, Layout.layered, Layout.grid]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<C4Diagram> = {
  name: "c4",
  describe,
  drawing,
  forms,
  engines,
  draws: Kit.DRAWS,
  // Each element in its kind's tone, under the look's rules.
  styles: (model) => {
    const keys = Part.keysOf(model.elements, { key: "elements", id: "id" })
    return Array.flatMap(model.elements, (e, i) => {
      const tone = TONE[e.external === true ? "external" : e.kind]
      return tone === undefined ? [] : [[`elements/${keys[i]}`, tone] as const]
    })
  }
}
