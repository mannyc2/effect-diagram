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
import * as Kit from "../../internal/kits/graph.ts"
import { kidsOf } from "../../internal/kits/tree.ts"
import * as Compose from "../../internal/layout/compose.ts"
import { counted } from "../../internal/model/keys.ts"
import { problem } from "../../internal/model/problem.ts"
import * as Run from "../../internal/run/run.ts"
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

/** A root's emphasis, under the author's rules. */
const ROOT: Look.Style = { fill: "accentTint", stroke: "accentLine", color: "text", size: "heading" }

/** Each node's depth, 0 at a root. */
const depths = (nodes: ReadonlyArray<Node>, kids = kidsOf(nodes)) => {
  const depth = new Map<string, number>()
  const down = (n: Node, d: number): void => {
    if (depth.has(n.id)) return
    depth.set(n.id, d)
    for (const c of kids.get(n.id) ?? []) down(c, d + 1)
  }
  for (const r of kids.get(undefined) ?? []) down(r, 0)
  return depth
}

/** Each node with its `depth`, for look rules to test. */
const derive = (model: Mindmap): Mindmap => {
  const depth = depths(model.nodes)
  return { ...model, nodes: model.nodes.map((n) => ({ ...n, depth: depth.get(n.id) })) }
}

/** Alt text: the title, the count, the root and its first branches. */
export const describe = (model: Mindmap): string => {
  const ids = new Set(model.nodes.map((n) => n.id))
  const root = model.nodes.find((n) => n.parent === n.id || !ids.has(n.parent ?? ""))
  const branches = model.nodes.filter((n) => n !== root && n.parent === root?.id)
  const head = model.title === undefined ? "A mind map" : `${model.title}: a mind map`
  const around = root === undefined ? "" : ` around ${root.label ?? root.id}`
  const first = branches.slice(0, 4).map((n) => n.label ?? n.id).join("; ")
  return `${head} of ${counted(model.nodes.length, "idea", "ideas")}${around}${first && `, branching into ${first}`}.`
}

const NONE: Fit.Need = { width: 0, smallestText: 0 }

/** The kit's spec and context for a model, with each idea's children, the roots and the branches grown before. */
const kit = (model: Mindmap, context: Diagram.Context) => {
  const kids = kidsOf(model.nodes)
  const roots = kids.get(undefined) ?? []
  const isRoot = new Set(roots)
  const depth = depths(model.nodes, kids)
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
  const [rules, before] = [new Array<Layout.Rule>(), new Set<string>()]
  if (settings.direction === "LR" || settings.direction === "RL") {
    for (const root of roots) {
      const list = kids.get(root.id) ?? []
      const total = list.reduce((s, c) => s + leaves(c), 0)
      let [best, cut, sum] = [Infinity, list.length, 0]
      list.forEach((c, k) => {
        sum += leaves(c)
        if (Math.abs(2 * sum - total) <= best) [best, cut] = [Math.abs(2 * sum - total), k + 1]
      })
      for (const c of list.slice(cut)) before.add(c.id)
      const back = list.slice(cut).map((c) => `lines/${c.id}`)
      if (back.length > 0) rules.push({ _tag: "Port", lines: back, end: "from", side: "before" })
      if (back.length > 0) rules.push({ _tag: "Port", lines: back, end: "to", side: "after" })
    }
  }
  const spec: Kit.Spec = {
    type: "mindmap",
    title: model.title,
    description: model.description ?? describe(model),
    nodes: model.nodes.map((n) => ({
      key: `nodes/${n.id}`,
      id: n.id,
      element: { ...n, depth: depth.get(n.id) },
      label: (n.label ?? n.id).replace(/<br\s*\/?>/gi, "\n"),
      shape: n.shape !== undefined ? SHAPES[n.shape] : isRoot.has(n) || kids.has(n.id) ? "stadium" : "text"
    })),
    edges: model.nodes.flatMap((n): Array<Kit.EdgeSpec> => {
      if (isRoot.has(n) || n.parent === undefined) return []
      const [from, to, id, element] = [`nodes/${n.parent}`, `nodes/${n.id}`, n.id, n]
      return [{ key: `lines/${id}`, part: to, id, element, from, to, line: "solid", head: "none", tail: "none" }]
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
  const look = { ...context.look, metrics }
  const icons = model.nodes.flatMap((n): Array<Problem.Problem> =>
    n.icon === undefined
      ? []
      : [problem("omitted", `/nodes/${n.id}/icon`, `the icon ${n.icon} on ${n.id} is not drawn`)]
  )
  return { spec, context: { ...context, look }, rules, icons, kids, roots, before }
}

export const drawing: Diagram.Drawing<Mindmap> = (model, context) => {
  // The type's ports go ahead of the author's rules, which win, and whose problems keep their pointers.
  const { spec, context: ruled, rules, icons } = kit(model, context)
  return Run.map(
    Kit.draw(spec, ruled, () => ({ rules })),
    (scene) =>
      icons.length === 0 ? scene : { ...scene, fit: { ...scene.fit, problems: [...icons, ...scene.fit.problems] } }
  )
}

/**
 * What the two-sided form needs, from its sizes before layout: on each side of a root its longest chain of ideas
 * as the tree engine spaces them (a root's first ring 1.5 ranks out), and the smallest label. Unknown (0) when the
 * author's settings could move ideas (layout rules, an engine other than the tree, a direction down the page), or two
 * ideas share an id.
 */
const twoSided = (model: Mindmap, context: Diagram.Context): Fit.Need => {
  const { rules = [], engine = "tree", direction } = context.settings
  const unique = new Set(model.nodes.map((n) => n.id)).size === model.nodes.length
  if (rules.length > 0 || engine !== "tree" || !(direction === "LR" || direction === "RL") || !unique) return NONE
  const k = kit(model, context)
  const { nodes, margin, spacing } = Kit.prepare(k.spec, k.context)
  const w = new Map(nodes.map((n) => [n.id, n.w / 2]))
  const reach = (n: Node, gap: number, of = k.kids.get(n.id) ?? []): number =>
    Math.max(0, ...of.map((c) => gap + 2 * (w.get(c.id) ?? 0) + reach(c, spacing.rank)))
  const side = (r: Node, back: boolean) =>
    reach(r, spacing.rank * 1.5, k.kids.get(r.id)?.filter((c) => k.before.has(c.id) === back)) + (w.get(r.id) ?? 0)
  const texts = nodes.flatMap((n) => (n.text.lines.some((l) => l !== "") ? [n.font.size] : []))
  const width = Math.max(0, ...k.roots.map((r) => side(r, true) + side(r, false))) + 2 * margin
  return { width, smallestText: texts.length === 0 ? 0 : Math.min(...texts) }
}

export const forms: ReadonlyArray<Fit.Form<Mindmap>> = [
  {
    name: "two-sided",
    settings: () => ({ direction: "LR", spacing: { node: 10, rank: 28 } }),
    tight: false,
    needs: twoSided
  },
  { name: "down", settings: () => ({ direction: "TB", spacing: { node: 8, rank: 24 } }) }
]

/** The tree engine first (the default), then layered and manual, for a model that names one. */
export const engines: ReadonlyArray<Layout.Engine> = [Compose.tree, Compose.layered, Compose.manual]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Mindmap> = {
  name: "mindmap",
  drawing,
  forms,
  engines,
  draws: Kit.DRAWS,
  derive,
  // A root in the accent's tint, a heading, under the look's rules.
  styles: (model) => [...depths(model.nodes)].flatMap(([id, d]) => (d === 0 ? [[`nodes/${id}`, ROOT] as const] : []))
}
