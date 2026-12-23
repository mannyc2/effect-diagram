/**
 * C4 diagram. An element is a card (a database a cylinder, a queue a tube) with its kind, its name, its technology in
 * brackets and its description: a person or a system in the accent, a container tinted, a component plain, an external
 * one grey. A boundary is a frame with its name, and its type in brackets. As Mermaid places them, each frame holds
 * its elements in rows, then its boundaries in rows, in the order written; layered and grid lay the elements out as a
 * graph instead. A relation is a line with its label and its technology; `back` runs from `to` to `from`, `both` has a
 * head at each end. Forms: `rows`, then `column`, one to a row, then `notes`, its line labels as numbered notes.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import type * as Kit from "@effect-diagram/core/kit/Graph"
import * as Cells from "@effect-diagram/core/kit/Grid"
import { graph, lines, parts } from "@effect-diagram/core/kit/Table"
import * as Layout from "@effect-diagram/layout/Layout"
import { BOUNDARIES_IN_ROW, type C4Diagram, ELEMENTS_IN_ROW } from "@effect-diagram/types/types/c4/model"
import * as Array from "effect/Array"
import * as String from "effect/String"

const NAMES: Readonly<Record<string, string>> = { system: "software system" }
const SHAPES = { database: "cylinder", queue: "h-cyl", card: "round" }
const ACCENT = { fill: "accent", stroke: "accent", color: "textOnAccent" }
// dprint-ignore: a table of tones by kind, an external element grey
const TONE = {
  person: ACCENT,
  system: ACCENT,
  container: { fill: "accentTint", stroke: "accentLine", color: "text" },
  component: { fill: "surface", stroke: "accentLine", color: "text" },
  external: { fill: "muted", stroke: "strong", color: "text" }
}

/** Lines of words, those with any. */
const stacked = (...words: ReadonlyArray<string | undefined>) =>
  Array.join(Array.filter(words, (w): w is string => !!w), "\n")
const bracketed = (technology: string | undefined) => (technology ? `[${technology}]` : "")

/** Each frame a column of two grids: its elements' rows, then its boundaries', with room for the lines' words. */
const rows = (model: C4Diagram, p: Kit.Prepared): Kit.Arranged => {
  const kids = new Map<string, Array<Cells.Item>>()
  const columns = new Map<string, number>()
  for (const f of ["", ...Array.map(p.groups, (g) => g.key)]) {
    const inF = Array.filter(p.nodes, (n) => (n.group ?? "") === f)
    const framed = Array.filter(p.groups, (g) => (g.parent ?? "") === f)
    kids.set(`${f}#e`, Array.map(inF, (n) => Cells.item(n.key, false, true)))
    kids.set(`${f}#b`, Array.map(framed, (g) => Cells.item(g.key, true, false)))
    const held = Array.filter(["#e", "#b"], (r) => (kids.get(f + r)?.length ?? 0) > 0)
    kids.set(f, Array.map(held, (r) => Cells.item(f + r, true, false)))
    columns.set(f, 1)
    columns.set(`${f}#e`, Math.min(model.elementsInRow ?? ELEMENTS_IN_ROW, inF.length))
    columns.set(`${f}#b`, Math.min(model.boundariesInRow ?? BOUNDARIES_IN_ROW, framed.length))
  }
  const words = Array.map(p.edges, (e) => e.text ?? { width: 0, height: 0 })
  const wide = Math.max(48, ...Array.map(words, (t) => t.width + 24))
  return Cells.arrange(kids, columns, false, p, [wide, Math.max(56, ...Array.map(words, (t) => t.height + 32))], "fit")
}

const COLUMN: Fit.Form<C4Diagram>["restate"] = () => [
  { op: "add", path: "/elementsInRow", value: 1 },
  { op: "add", path: "/boundariesInRow", value: 1 }
]

export const drawable: Diagram.Drawable<C4Diagram> = /*#__PURE__*/ graph<C4Diagram>({
  name: "c4",
  kind: (model) => `C4 ${model.level ?? "context"} diagram`,
  counts: (m) => [
    [m.elements.length, "element", "elements"],
    [m.boundaries?.length ?? 0, "boundary", "boundaries"],
    [m.relations.length, "relation", "relations"]
  ],
  names: (m) => m.elements,
  parts: (m) => [
    ...parts("elements", m.elements, (e) => {
      const kind = Array.join([...(e.external === true ? ["external"] : []), NAMES[e.kind] ?? e.kind], " ")
      return {
        in: e.boundary,
        label: stacked(
          `«${e.variant ? `${kind} ${e.variant}` : kind}»`,
          e.label ?? e.id,
          bracketed(e.technology),
          e.description
        ),
        shape: SHAPES[e.variant ?? "card"],
        style: TONE[e.external === true ? "external" : e.kind]
      }
    }),
    ...parts("boundaries", m.boundaries, (b) => ({
      holds: true,
      in: b.boundary,
      label: stacked(b.label ?? b.id, bracketed(b.technology))
    }))
  ],
  lines: (m) =>
    lines("relations", "relation", m.relations, ({ from, label, technology, to, way }) => ({
      ...(way === "back" && { from: to, to: from }),
      label: technology ? String.trim(`${label ?? ""} ${bracketed(technology)}`) : label,
      tail: way === "both" ? "arrow" : "none"
    })),
  arrange: rows,
  forms: [
    { name: "rows", settings: () => ({ engine: "manual" }) },
    { name: "column", settings: () => ({ engine: "manual" }), restate: COLUMN },
    { name: "notes", settings: () => ({ engine: "manual", edgeLabels: "notes" }), restate: COLUMN }
  ],
  engines: [Layout.manual, Layout.layered, Layout.grid]
})
