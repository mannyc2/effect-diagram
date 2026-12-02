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
 * right), `narrow` (top to bottom, line labels as numbered notes).
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Compose from "../../internal/compose.ts"
import * as Kit from "../../internal/graph.ts"
import { keysOf } from "../../internal/keys.ts"
import * as Run from "../../internal/run.ts"
import type * as Layout from "../../Layout.ts"
import type * as Problem from "../../Problem.ts"
import type { ClassDiagram } from "./model.ts"

const RELATIONS = { key: "relations", id: "id", ends: ["from", "to"] as const }
const DIAMOND = "M0 0.5L0.5 0.2L1 0.5L0.5 0.8Z"
/** The ends a class diagram draws besides the look's arrow. */
const markers = {
  triangle: { path: "M0 0L1 0.5L0 1Z", size: 10, filled: false },
  diamond: { path: DIAMOND, size: 13, filled: false },
  "filled-diamond": { path: DIAMOND, size: 13, filled: true }
}

/** `List~int~` as `List<int>`: a `~` before a name opens, any other closes. */
const generic = (s: string): string => s.replace(/~(?=[\p{L}\p{N}_])/gu, "<").replace(/~/g, ">")

/** Alt text: the title, the counts, and the first classes. */
const describe = (model: ClassDiagram): string => {
  const head = model.title === undefined ? "A class diagram" : `${model.title}: a class diagram`
  const first = model.classes.slice(0, 4).map((c) => c.label ?? c.id).join("; ")
  return `${head} of ${model.classes.length} classes and ${model.relations.length} relations${
    first === "" ? "" : `: ${first}`
  }.`
}

export const drawing: Diagram.Drawing<ClassDiagram> = (model, context) => {
  const problems: Array<Problem.Problem> = []
  const ids = new Set(model.classes.map((c) => c.id))
  const spaces = new Set((model.namespaces ?? []).map((n) => n.id))
  const group = (g: string | undefined) => (g !== undefined && spaces.has(g) ? `namespaces/${g}` : undefined)
  const keys = keysOf(model.relations, RELATIONS)
  const nodes = model.classes.map((c): Kit.NodeSpec => {
    const part = { key: `classes/${c.id}`, id: c.id, element: c, group: group(c.namespace), link: c.link }
    const name = c.label ?? c.id
    if (c.kind === "lollipop") return { ...part, label: name, shape: "sm-circ", style: { fill: "surface" } }
    const members = (c.members ?? []).map((m) => [generic(m)])
    return {
      ...part,
      label: [
        ...(c.annotations ?? []).map((a) => `«${a}»`),
        generic(c.generic === undefined ? name : `${name}~${c.generic}~`)
      ]
        .join("\n"),
      shape: "box",
      sections: [members.filter(([m]) => !m?.includes("(")), members.filter(([m]) => m?.includes("("))]
    }
  })
  const edges = model.relations.flatMap((r, i): Array<Kit.EdgeSpec> => {
    const key = keys[i] ?? ""
    if (!ids.has(r.from) || !ids.has(r.to)) {
      const at = `/relations/${key}/${ids.has(r.from) ? "to" : "from"}`
      problems.push({ code: "omitted", severity: "warning", at, message: `the relation ${key} names no class` })
      return []
    }
    const line = r.line === "dashed" ? "dotted" : "solid"
    const { head = "none", tail = "none" } = r
    const ends = { fromLabel: r.fromLabel, toLabel: r.toLabel, label: r.label }
    return [{
      key: `relations/${key}`,
      id: key,
      element: r,
      from: `classes/${r.from}`,
      to: `classes/${r.to}`,
      line,
      head,
      tail,
      ...ends
    }]
  })
  for (const n of model.notes ?? []) {
    const key = `notes/${n.id}`
    nodes.push({ key, id: n.id, element: n, label: n.text, shape: "note" })
    if (n.for === undefined || !ids.has(n.for)) continue
    const to = `classes/${n.for}`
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
  const spec: Kit.Spec = {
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
    markers
  }
  return Run.map(
    Kit.draw(spec, context),
    (scene) =>
      problems.length === 0
        ? scene
        : { ...scene, fit: { ...scene.fit, problems: [...problems, ...scene.fit.problems] } }
  )
}

export const forms: ReadonlyArray<Fit.Form<ClassDiagram>> = [
  { name: "tall", settings: () => ({ direction: "TB", edgeLabels: "inline" }) },
  { name: "wide", settings: () => ({ direction: "LR", edgeLabels: "inline" }) },
  { name: "narrow", settings: () => ({ direction: "TB", edgeLabels: "notes" }) }
]

export const engines: ReadonlyArray<Layout.Engine> = [Compose.layered, Compose.grid, Compose.manual]

export const drawable: Diagram.Drawable<ClassDiagram> = { name: "class", drawing, forms, engines }
