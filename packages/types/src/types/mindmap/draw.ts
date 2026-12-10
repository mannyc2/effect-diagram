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
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import { counted } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import { kidsOf } from "@effect-diagram/core/kit/Tree"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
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
  return { ...model, nodes: Array.map(model.nodes, (n) => ({ ...n, depth: depth.get(n.id) })) }
}

/** Alt text: the title, the count, the root and its first branches. */
export const describe = (model: Mindmap): string => {
  const ids = new Set(Array.map(model.nodes, (n) => n.id))
  const root = Array.findFirst(model.nodes, (n) => n.parent === n.id || !ids.has(n.parent ?? ""))
  const head = model.title === undefined ? "A mind map" : `${model.title}: a mind map`
  const [around, first] = Option.match(root, {
    onNone: () => ["", ""],
    onSome: (r) => {
      const branches = Array.filter(model.nodes, (n) => n !== r && n.parent === r.id)
      return [` around ${r.label ?? r.id}`, Array.join(Array.map(branches.slice(0, 4), (n) => n.label ?? n.id), "; ")]
    }
  })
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
    const k = Math.max(1, Number.sumAll(Array.map(kids.get(n.id) ?? [], (c) => leaves(c))))
    count.set(n.id, k)
    return k
  }
  const { settings } = context
  const [rules, before] = [new globalThis.Array<Layout.Rule>(), new Set<string>()]
  if (settings.direction === "LR" || settings.direction === "RL") {
    for (const root of roots) {
      const list = kids.get(root.id) ?? []
      const total = Number.sumAll(Array.map(list, (c) => leaves(c)))
      let [best, cut, sum] = [Infinity, list.length, 0]
      Array.forEach(list, (c, k) => {
        sum += leaves(c)
        if (Math.abs(2 * sum - total) <= best) [best, cut] = [Math.abs(2 * sum - total), k + 1]
      })
      for (const c of list.slice(cut)) before.add(c.id)
      const back = Array.map(list.slice(cut), (c) => `lines/${c.id}`)
      if (back.length > 0) rules.push({ _tag: "Port", lines: back, end: "from", side: "before" })
      if (back.length > 0) rules.push({ _tag: "Port", lines: back, end: "to", side: "after" })
    }
  }
  const spec: Kit.Spec = {
    type: "mindmap",
    title: model.title,
    description: model.description ?? describe(model),
    nodes: Array.map(model.nodes, (n) => ({
      key: `nodes/${n.id}`,
      id: n.id,
      element: { ...n, depth: depth.get(n.id) },
      // pattern-exception: PAT-04 — a node's line breaks, for every node drawn (bench: mindmap draw 1.014 with this regex replace through effect/String, 1.005 native)
      // oxlint-disable-next-line effecttsgo/prefer-effect-string
      label: (n.label ?? n.id).replace(/<br\s*\/?>/gi, "\n"),
      shape: n.shape !== undefined ? SHAPES[n.shape] : isRoot.has(n) || kids.has(n.id) ? "stadium" : "text"
    })),
    edges: Array.flatMap(model.nodes, (n): Array<Kit.EdgeSpec> => {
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
  const icons = Array.flatMap(model.nodes, (n): Array<Problem.Problem> =>
    n.icon === undefined
      ? []
      : [Problem.make("omitted", `/nodes/${n.id}/icon`, `the icon ${n.icon} on ${n.id} is not drawn`)])
  return { spec, context: { ...context, look }, rules, icons, kids, roots, before }
}

export const drawing: Diagram.Drawing<Mindmap> = (model, context) => {
  // The type's ports go ahead of the author's rules, which win, and whose problems keep their pointers.
  const { spec, context: ruled, rules, icons } = kit(model, context)
  return Kernel.map(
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
  const unique = new Set(Array.map(model.nodes, (n) => n.id)).size === model.nodes.length
  if (rules.length > 0 || engine !== "tree" || !(direction === "LR" || direction === "RL") || !unique) return NONE
  const k = kit(model, context)
  const { nodes, margin, spacing } = Kit.prepare(k.spec, k.context)
  const w = new Map(Array.map(nodes, (n) => [n.id, n.w / 2]))
  const reach = (n: Node, gap: number, of = k.kids.get(n.id) ?? []): number =>
    Math.max(
      0,
      Number.ReducerMax.combineAll(Array.map(of, (c) => gap + 2 * (w.get(c.id) ?? 0) + reach(c, spacing.rank)))
    )
  const side = (r: Node, back: boolean) =>
    reach(r, spacing.rank * 1.5, Array.filter(k.kids.get(r.id) ?? [], (c) => k.before.has(c.id) === back)) +
    (w.get(r.id) ?? 0)
  const texts = Array.flatMap(nodes, (n) => (Array.some(n.text.lines, (l) => l !== "") ? [n.font.size] : []))
  const width = Math.max(0, Number.ReducerMax.combineAll(Array.map(k.roots, (r) => side(r, true) + side(r, false)))) +
    2 * margin
  return { width, smallestText: texts.length === 0 ? 0 : Number.ReducerMin.combineAll(texts) }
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
export const engines: ReadonlyArray<Layout.Engine> = [Layout.tree, Layout.layered, Layout.manual]

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Mindmap> = {
  name: "mindmap",
  drawing,
  forms,
  engines,
  draws: Kit.DRAWS,
  derive,
  // A root in the accent's tint, a heading, under the look's rules.
  styles: (model) =>
    Array.flatMap([...depths(model.nodes)], ([id, d]) => (d === 0 ? [[`nodes/${id}`, ROOT] as const] : []))
}
