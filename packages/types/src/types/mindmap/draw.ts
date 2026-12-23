/**
 * Mind map. The graph kit draws it with the tree engine: each root in the accent tint at the heading size, branches as
 * pills, leaves as their words, Mermaid's six shapes as their outlines, and a plain line from each idea to its parent.
 * `<br/>` breaks a label. Icons are said `omitted`: Mermaid draws them from a font the page loads. The line into node
 * `b` belongs to `nodes/b`; a `Port` rule names it `lines/b`. Look rules see each node's `depth`, 0 at a root.
 *
 * Forms, widest first; each fills only what the author left unset:
 * - `two-sided`: LR, each root's branches split between its two sides by their leaves, the later half growing on
 *   the `before` side (`Port` rules on their lines, which an author's own rule on a line overrides). Its spacing
 *   is already tight, so the ladder lays it out once.
 * - `down`: TB, an indented outline, one idea a row.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import { namesOf, says } from "@effect-diagram/core/kit/Draw"
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Tree from "@effect-diagram/core/kit/Tree"
import * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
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
const depths = (nodes: ReadonlyArray<Node>, kids = Tree.kidsOf(nodes)) => {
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
const describe = (model: Mindmap): string => {
  const kids = Tree.kidsOf(model.nodes)
  const root = kids.get(undefined)?.[0]
  return says({
    title: model.title,
    kind: "mind map",
    counts: [[model.nodes.length, "idea", "ideas"]],
    ...(root && { detail: `, around ${root.label ?? root.id}`, items: namesOf(kids.get(root.id) ?? []) })
  })
}

const NONE: Fit.Need = { width: 0, smallestText: 0 }

/** The kit's spec and context for a model, with each idea's children, the roots and the branches grown before. */
const kit = (model: Mindmap, context: Diagram.DrawAttempt) => {
  const kids = Tree.kidsOf(model.nodes)
  const roots = kids.get(undefined) ?? []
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
  const rules = new globalThis.Array<Layout.Rule>()
  const before = new Set<string>()
  if (settings.direction === "LR" || settings.direction === "RL") {
    for (const root of roots) {
      const list = kids.get(root.id) ?? []
      const total = Number.sumAll(Array.map(list, (c) => leaves(c)))
      let best = Infinity
      let cut = list.length
      let sum = 0
      Array.forEach(list, (c, k) => {
        sum += leaves(c)
        if (Math.abs(2 * sum - total) <= best) {
          best = Math.abs(2 * sum - total)
          cut = k + 1
        }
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
    ...Tree.spec("nodes", derive(model).nodes, (n, under, root) => ({
      // pattern-exception: PAT-04 — a node's line breaks, for every node drawn (bench: mindmap draw 1.014 with this regex replace through effect/String, 1.005 native)
      // oxlint-disable-next-line effecttsgo/prefer-effect-string
      label: (n.label ?? n.id).replace(/<br\s*\/?>/gi, "\n"),
      shape: n.shape !== undefined ? SHAPES[n.shape] : root || under > 0 ? "stadium" : "text"
    })),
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

const drawing: Diagram.Drawing<Mindmap> = (model, context) => {
  // The type's ports go ahead of the author's rules, which win, and whose problems keep their pointers.
  const { spec, context: ruled, rules, icons } = kit(model, context)
  return Effect.map(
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
const twoSided = (model: Mindmap, context: Diagram.DrawAttempt): Fit.Need => {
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
  const texts = Array.flatMap(nodes, (n) => (Array.some(n.text.box.lines, (l) => l !== "") ? [n.text.font.size] : []))
  const width = Math.max(0, Number.ReducerMax.combineAll(Array.map(k.roots, (r) => side(r, true) + side(r, false)))) +
    2 * margin
  return { width, smallestText: texts.length === 0 ? 0 : Number.ReducerMin.combineAll(texts) }
}

export const drawable: Diagram.Drawable<Mindmap> = {
  name: "mindmap",
  describe,
  drawing,
  forms: [
    {
      name: "two-sided",
      settings: () => ({ direction: "LR", spacing: { node: 10, rank: 28 } }),
      tight: false,
      needs: twoSided
    },
    { name: "down", settings: () => ({ direction: "TB", spacing: { node: 8, rank: 24 } }) }
  ],
  engines: Tree.engines,
  draws: Kit.DRAWS,
  derive,
  // A root in the accent's tint, a heading, under the look's rules.
  styles: (model) =>
    Array.flatMap([...depths(model.nodes)], ([id, d]) => (d === 0 ? [[`nodes/${id}`, ROOT] as const] : []))
}
