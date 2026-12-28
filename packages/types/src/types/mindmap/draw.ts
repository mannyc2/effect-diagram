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
import type * as Kit from "@effect-diagram/core/kit/Graph"
import { graph, parts } from "@effect-diagram/core/kit/Table"
import * as Tree from "@effect-diagram/core/kit/Tree"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Look from "@effect-diagram/scene/Look"
import * as Array from "effect/Array"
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

/** Each idea's leaves. */
const leavesOf = (kids: ReturnType<typeof Tree.kidsOf<Node>>) => {
  const count = new Map<string, number>()
  const leaves = (n: Node): number => {
    const known = count.get(n.id)
    if (known !== undefined) return known
    count.set(n.id, 1)
    const k = Math.max(1, Number.sumAll(Array.map(kids.get(n.id) ?? [], leaves)))
    count.set(n.id, k)
    return k
  }
  return leaves
}

/** The branches that grow on the `before` side of their root, across the page: the later half of its leaves. */
const beforeOf = (model: Mindmap, { settings: { direction } }: Kit.Prepared): ReadonlyArray<ReadonlyArray<string>> => {
  if (direction !== "LR" && direction !== "RL") return []
  const kids = Tree.kidsOf(model.nodes)
  const leaves = leavesOf(kids)
  return Array.map(kids.get(undefined) ?? [], (root) => {
    const list = kids.get(root.id) ?? []
    const total = Number.sumAll(Array.map(list, leaves))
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
    return Array.map(list.slice(cut), (c) => c.id)
  })
}

/**
 * What the two-sided form needs, from its sizes before layout: on each side of a root its longest chain of ideas
 * as the tree engine spaces them (a root's first ring 1.5 ranks out), and the smallest label. Unknown (0) when the
 * author's settings could move ideas (layout rules, an engine other than the tree, a direction down the page), or two
 * ideas share an id.
 */
const twoSided = (model: Mindmap, p: Kit.Prepared): Fit.Need => {
  const { margin, nodes, spacing } = p
  const { direction, engine = "tree", rules = [] } = p.settings
  const unique = new Set(Array.map(model.nodes, (n) => n.id)).size === model.nodes.length
  if (rules.length > 0 || engine !== "tree" || !(direction === "LR" || direction === "RL") || !unique) {
    return { width: 0, smallestText: 0 }
  }
  const kids = Tree.kidsOf(model.nodes)
  const before = new Set(Array.flatten(beforeOf(model, p)))
  const w = new Map(Array.map(nodes, (n) => [n.id, n.w / 2]))
  const reach = (n: Node, gap: number, of = kids.get(n.id) ?? []): number =>
    Math.max(
      0,
      Number.ReducerMax.combineAll(Array.map(of, (c) => gap + 2 * (w.get(c.id) ?? 0) + reach(c, spacing.rank)))
    )
  const side = (r: Node, back: boolean) =>
    reach(r, spacing.rank * 1.5, Array.filter(kids.get(r.id) ?? [], (c) => before.has(c.id) === back)) +
    (w.get(r.id) ?? 0)
  const texts = Array.flatMap(nodes, (n) => (Array.some(n.text.box.lines, (l) => l !== "") ? [n.text.font.size] : []))
  const sides = Array.map(kids.get(undefined) ?? [], (r) => side(r, true) + side(r, false))
  const width = Math.max(0, Number.ReducerMax.combineAll(sides)) + 2 * margin
  return { width, smallestText: texts.length === 0 ? 0 : Number.ReducerMin.combineAll(texts) }
}

export const drawable: Diagram.Drawable<Mindmap> = /*#__PURE__*/ graph<Mindmap>({
  name: "mindmap",
  kind: "mind map",
  describe,
  derive,
  draws: (model) => {
    const kids = Tree.kidsOf(model.nodes)
    const tops = new Set(Array.map(kids.get(undefined) ?? [], (n) => n.id))
    return {
      nodes: parts(["idea", "ideas"], derive(model).nodes, ({ icon, id, label = id, parent, shape }) => ({
        under: parent,
        // pattern-exception: PAT-04 — a node's line breaks, for every node drawn (bench: mindmap draw 1.014 with this regex replace through effect/String, 1.005 native)
        // oxlint-disable-next-line effecttsgo/prefer-effect-string
        label: label.replace(/<br\s*\/?>/gi, "\n"),
        shape: shape !== undefined ? SHAPES[shape] : tops.has(id) || kids.has(id) ? "stadium" : "text",
        style: tops.has(id) ? ROOT : undefined,
        omits: icon === undefined ? undefined : ["icon", `the icon ${icon} on ${id} is not drawn`]
      }))
    }
  },
  metrics: (m, { maxNodeWidth }) => {
    const [pb, pi] = m.space.nodePadding
    return {
      ...m,
      space: { ...m.space, nodePadding: [Math.round(pb * 0.6), Math.round(pi * 0.72)] },
      label: { ...m.label, wrap: maxNodeWidth === undefined ? m.label.wrap : maxNodeWidth / m.font.size }
    }
  },
  // The type's ports go ahead of the author's rules, which win, and whose problems keep their pointers.
  arrange: (model, p) => ({
    rules: Array.flatMap(beforeOf(model, p), (back): ReadonlyArray<Layout.Asked> => {
      const lines = Array.map(back, (id) => `lines/${id}`)
      return lines.length === 0 ? [] : [
        { _tag: "Port", lines, end: "from", side: "before", pointer: Layout.OWN },
        { _tag: "Port", lines, end: "to", side: "after", pointer: Layout.OWN }
      ]
    })
  }),
  needs: twoSided,
  forms: [
    { name: "two-sided", settings: () => ({ direction: "LR", spacing: { node: 10, rank: 28 } }), tight: false },
    { name: "down", settings: () => ({ direction: "TB", spacing: { node: 8, rank: 24 } }) }
  ],
  engines: Tree.engines
})
