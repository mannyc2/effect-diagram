/**
 * Mind map, part 2 of 4: the drawing and its forms. Type-only imports of the model: no Schema here.
 *
 * The graph kit draws it with the tree engine: each root in the accent tint at the heading size, branches as pills,
 * leaves as their words, Mermaid's six shapes as their outlines, and a plain line from each idea to its parent.
 * `<br/>` breaks a label. Icons stay in the model and are reported `omitted`: Mermaid draws them from a font the
 * page loads. The line into node `b` belongs to `nodes/b`; a `Port` rule names it `lines/b`. Look rules see each
 * node's `depth`, 0 at a root (`where: { depth: { is: 1 } }` styles the first branches).
 *
 * Forms, widest first; each fills only what the author left unset:
 * - `two-sided`: LR, each root's branches split between its two sides by their leaves, the later half growing on
 *   the `before` side (`Port` rules on their lines, which an author's own rule on a line overrides). Its spacing
 *   is already tight, so the ladder lays it out once.
 * - `down`: TB, an indented outline, one idea a row.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Compose from "../../internal/compose.ts"
import * as Kit from "../../internal/graph.ts"
import * as Run from "../../internal/run.ts"
import type * as Layout from "../../Layout.ts"
import type * as Look from "../../Look.ts"
import type * as Problem from "../../Problem.ts"
import type { Mindmap } from "./model.ts"

type Node = Mindmap["nodes"][number]

const SHAPES: Record<NonNullable<Node["shape"]>, string> = {
  rounded: "round",
  square: "box",
  circle: "circle",
  cloud: "cloud",
  bang: "bang",
  hexagon: "hexagon"
}

/** A root's emphasis; an author's rule on the same nodes, by class or id, wins. */
const ROOT: Look.Rule = {
  when: { collection: "nodes", where: { depth: { is: 0 } } },
  set: { fill: "accentTint", stroke: "accentLine", color: "text", size: "heading" }
}

/** Alt text: the title, the count, the root and its first branches. */
const describe = (model: Mindmap, root: Node | undefined, branches: ReadonlyArray<Node>): string => {
  const head = model.title === undefined ? "A mind map" : `${model.title}: a mind map`
  const around = root === undefined ? "" : ` around ${root.label ?? root.id}`
  const first = branches.slice(0, 4).map((n) => n.label ?? n.id).join("; ")
  return `${head} of ${model.nodes.length} ideas${around}${first === "" ? "" : `, branching into ${first}`}.`
}

export const drawing: Diagram.Drawing<Mindmap> = (model, context) => {
  const ids = new Set(model.nodes.map((n) => n.id))
  const parentOf = (n: Node) => (n.parent !== n.id && ids.has(n.parent ?? "") ? n.parent : undefined)
  const kids = new Map<string, Array<Node>>()
  for (const n of model.nodes) {
    const p = parentOf(n)
    if (p !== undefined) kids.set(p, [...(kids.get(p) ?? []), n])
  }
  const roots = model.nodes.filter((n) => parentOf(n) === undefined)
  // Look rules see each node's depth, 0 at a root.
  const depth = new Map<string, number>()
  const down = (n: Node, d: number): void => {
    if (depth.has(n.id)) return
    depth.set(n.id, d)
    for (const c of kids.get(n.id) ?? []) down(c, d + 1)
  }
  for (const r of roots) down(r, 0)
  // Two-sided: the branches after the cut that best halves a root's leaves (the later, on a tie) grow before it.
  const count = new Map<string, number>()
  const leaves = (n: Node): number => {
    const known = count.get(n.id)
    if (known !== undefined) return known
    count.set(n.id, 1)
    const k = Math.max(1, (kids.get(n.id) ?? []).reduce((s, c) => s + leaves(c), 0))
    count.set(n.id, k)
    return k
  }
  const { settings } = context
  const rules: Array<Layout.Rule> = []
  if (settings.direction === "LR" || settings.direction === "RL") {
    for (const root of roots) {
      const list = kids.get(root.id) ?? []
      const total = list.reduce((s, c) => s + leaves(c), 0)
      let [best, cut, sum] = [Infinity, list.length, 0]
      list.forEach((c, k) => {
        sum += leaves(c)
        if (Math.abs(2 * sum - total) <= best) [best, cut] = [Math.abs(2 * sum - total), k + 1]
      })
      const back = list.slice(cut).map((c) => `lines/${c.id}`)
      if (back.length > 0) rules.push({ _tag: "Port", lines: back, end: "from", side: "before" })
    }
  }
  const spec: Kit.Spec = {
    type: "mindmap",
    title: model.title,
    description: model.description ?? describe(model, roots[0], kids.get(roots[0]?.id ?? "") ?? []),
    nodes: model.nodes.map((n) => ({
      key: `nodes/${n.id}`,
      id: n.id,
      element: { ...n, depth: depth.get(n.id) },
      label: (n.label ?? n.id).replace(/<br\s*\/?>/gi, "\n"),
      shape: n.shape !== undefined ? SHAPES[n.shape] : parentOf(n) === undefined || kids.has(n.id) ? "stadium" : "text"
    })),
    edges: model.nodes.flatMap((n): Array<Kit.EdgeSpec> => {
      const p = parentOf(n)
      if (p === undefined) return []
      const [from, to] = [`nodes/${p}`, `nodes/${n.id}`]
      return [{ key: `lines/${n.id}`, id: n.id, element: n, from, to, line: "solid", head: "none", tail: "none" }]
    }),
    groups: []
  }
  const m = context.look.metrics
  const [pb, pi] = m.space.nodePadding
  const metrics: Look.Metrics = {
    ...m,
    space: { ...m.space, nodePadding: [Math.round(pb * 0.6), Math.round(pi * 0.72)] },
    label: { ...m.label, wrap: model.maxNodeWidth === undefined ? m.label.wrap : model.maxNodeWidth / m.font.size }
  }
  const look = { ...context.look, metrics, rules: [ROOT, ...context.look.rules] }
  const icons = model.nodes.flatMap((n): Array<Problem.Problem> =>
    n.icon === undefined ? [] : [{
      code: "omitted",
      severity: "info",
      at: `/nodes/${n.id}/icon`,
      message: `the icon ${n.icon} on ${n.id} is not drawn`
    }]
  )
  const run = Kit.draw(spec, {
    ...context,
    look,
    settings: { ...settings, rules: [...rules, ...(settings.rules ?? [])] }
  })
  return Run.map(run, (scene) => ({
    ...scene,
    marks: scene.marks.map((mark) =>
      mark.part?.startsWith("lines/") === true ? { ...mark, part: `nodes/${mark.part.slice(6)}` } : mark
    ),
    fit: icons.length === 0 ? scene.fit : { ...scene.fit, problems: [...icons, ...scene.fit.problems] }
  }))
}

export const forms: ReadonlyArray<Fit.Form<Mindmap>> = [
  { name: "two-sided", settings: () => ({ direction: "LR", spacing: { node: 10, rank: 28 } }), tight: false },
  { name: "down", settings: () => ({ direction: "TB", spacing: { node: 8, rank: 24 } }) }
]

/** The tree engine first (the default), then layered and manual, for a model that names one. */
export const engines: ReadonlyArray<Layout.Engine> = [Compose.tree, Compose.layered, Compose.manual]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Mindmap> = { name: "mindmap", drawing, forms, engines }
