/**
 * Class diagram, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * A class is a box: its annotations in guillemets and its name (generics as `<T>`), then a compartment of
 * attributes and one of methods (a member with `(` is a method). A lollipop is an open ring with its name under
 * it. Relations end in the class's own marks, hollow triangles and diamonds and a filled diamond, beside the look's
 * arrow, with their counts beside the ends. Namespaces are nested boxes; a note is the look's note shape, joined to
 * its class by a dotted line.
 *
 * Forms, each filling only what the author left unset: `tall` (top to bottom, Mermaid's default), `wide` (left to
 * right), `narrow` (top to bottom, line labels as numbered notes), `stacked` (one box a row in one column).
 * Engines: the graph kit's, layered (the default) and manual; grid when the host offers it by name
 * (`Layout.register([Layout.grid])`).
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import { counted } from "../../internal/kits/describe.ts"
import * as Kit from "../../internal/kits/graph.ts"
import * as Cards from "../../internal/kits/graphCards.ts"
import type * as Layout from "../../Layout.ts"
import * as Part from "../../Part.ts"
import type * as Problem from "../../Problem.ts"
import type { ClassDiagram } from "./model.ts"

const DIAMOND = "M0 0.5L0.5 0.2L1 0.5L0.5 0.8Z"
/** The ends a class diagram draws besides the look's arrow. */
const markers = {
  triangle: Cards.TRIANGLE,
  diamond: { path: DIAMOND, size: 13, filled: false },
  "filled-diamond": { path: DIAMOND, size: 13, filled: true }
}

/** `List~int~` as `List<int>`: a `~` before a name opens, any other closes. */
const generic = (s: string): string => s.replace(/~(?=[\p{L}\p{N}_])/gu, "<").replace(/~/g, ">")

/** Alt text: the title, the counts, and the first classes. */
export const describe = (model: ClassDiagram): string =>
  Cards.describeList(
    model.title,
    "class diagram",
    `${counted(model.classes.length, "class", "classes")} and ${
      counted(model.relations.length, "relation", "relations")
    }`,
    model.classes
  )

export const drawing: Diagram.Drawing<ClassDiagram> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const ids = new Set(model.classes.map((c) => c.id))
  const spaces = new Set((model.namespaces ?? []).map((n) => n.id))
  const group = (g: string | undefined) => (g !== undefined && spaces.has(g) ? `namespaces/${g}` : undefined)
  const nodes = model.classes.map((c): Kit.NodeSpec => {
    const part = { key: `classes/${c.id}`, id: c.id, element: c, group: group(c.namespace), link: c.link }
    const name = c.label ?? c.id
    if (c.kind === "lollipop") return { ...part, label: name, shape: "sm-circ" }
    const members = (c.members ?? []).map((m): readonly [string] => [generic(m)])
    const label = [
      ...(c.annotations ?? []).map((a) => `«${a}»`),
      generic(c.generic === undefined ? name : `${name}~${c.generic}~`)
    ].join("\n")
    return {
      ...part,
      label,
      shape: "box",
      sections: [members.filter(([m]) => !m.includes("(")), members.filter(([m]) => m.includes("("))]
    }
  })
  const keys = Part.keysOf(model.relations, { key: "relations", ends: ["from", "to"] })
  const edges = model.relations.flatMap((r, i): Array<Kit.EdgeSpec> => {
    const id = keys[i] ?? ""
    if (!ids.has(r.from) || !ids.has(r.to)) {
      return Cards.missingEnd(problems, "relations", id, !ids.has(r.from), "relation", "class")
    }
    return [{
      key: `relations/${id}`,
      id,
      element: r,
      from: `classes/${r.from}`,
      to: `classes/${r.to}`,
      line: r.line === "dashed" ? "dotted" : "solid",
      head: r.head ?? "none",
      tail: r.tail ?? "none",
      fromLabel: r.fromLabel,
      toLabel: r.toLabel,
      label: r.label
    }]
  })
  Cards.addNotes(model.notes, nodes, edges, (id) => (ids.has(id) ? `classes/${id}` : undefined))
  return Kit.draw(
    {
      type: "class",
      title: model.title,
      description: model.description ?? describe(model),
      nodes,
      edges,
      groups: (model.namespaces ?? []).map((g) => ({
        key: `namespaces/${g.id}`,
        id: g.id,
        element: g,
        label: g.label ?? g.id,
        parent: group(g.parent)
      })),
      markers,
      problems
    },
    context
  )
}

export const forms: ReadonlyArray<Fit.Form<ClassDiagram>> = Kit.forms

export const engines: ReadonlyArray<Layout.Engine> = Kit.engines

/** An interface's lollipop is an open ring, under the look's rules. */
const styles = (model: ClassDiagram) =>
  model.classes.flatMap((c) => (c.kind === "lollipop" ? [[`classes/${c.id}`, { fill: "surface" }] as const] : []))

export const drawable: Diagram.Drawable<ClassDiagram> = {
  name: "class",
  drawing,
  forms,
  engines,
  draws: Kit.DRAWS,
  styles
}
