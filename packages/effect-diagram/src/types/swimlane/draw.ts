/**
 * Swimlane, part 2 of 4: the drawing, flowchart's with lanes. Type-only imports of the model: no Schema here.
 *
 * Its engines are flowchart's, each run with lanes: the lanes leave the graph the engine sees, so it places the flow
 * as if they were not there; then each lane's parts move across into its band, keeping their places along the flow
 * and among themselves. A band is as deep as its parts or its title, the bands follow the groups' order 8 px apart
 * (the parts in no lane last), the titles take the start of the flow (a column at the left of rows, a row at the top
 * of columns), and the lines are routed again where their ends now sit. A line to a lane goes to its first node; a
 * group inside a lane is laid out by the engine and moves with its lane.
 *
 * Forms: flowchart's wide, tall and narrow.
 *
 * @since 1.0.0
 */
import type * as Diagram from "../../Diagram.ts"
import type * as Fit from "../../Fit.ts"
import * as Compose from "../../internal/compose.ts"
import { counted } from "../../internal/keys.ts"
import { indexOf, sizes, targetIds } from "../../internal/place.ts"
import * as Run from "../../internal/run.ts"
import type * as Layout from "../../Layout.ts"
import { drawingOf } from "../flowchart/drawing.ts"
import type { Swimlane } from "./model.ts"

const at = (a: ArrayLike<number>, i: number): number => a[i] ?? 0

const laned = (inner: Layout.Engine): Layout.Engine => ({
  name: inner.name,
  honors: inner.honors.filter((t) => t !== "Group"),
  run: (graph, spacing) => {
    const up = new Map(graph.groups.map((g) => [g.id, g.parent] as const))
    const laneOf = (id?: string): string | undefined => (up.get(id ?? "") === undefined ? id : laneOf(up.get(id ?? "")))
    const isLane = (id: string | undefined) => id !== undefined && up.has(id) && up.get(id) === undefined
    const within = (g: string | undefined, id: string): boolean =>
      g !== undefined && (g === id || within(up.get(g), id))
    const first = (id: string) => (up.has(id) ? graph.nodes.find((n) => within(n.group, id))?.id ?? id : id)
    const nested = graph.groups.filter((g) => !isLane(g.id))
    const flat: Layout.Graph = {
      ...graph,
      nodes: graph.nodes.map((n) => (isLane(n.group) ? { ...n, group: undefined } : n)),
      edges: graph.edges.map((e) => ({ ...e, from: first(e.from), to: first(e.to) })),
      groups: nested.map((g) => (isLane(g.parent) ? { ...g, parent: undefined } : g))
    }
    return Run.flatMap(inner.run(flat, spacing), (placed) => {
      const tb = graph.direction === "TB" || graph.direction === "BT"
      const { h, w } = sizes(flat, indexOf(flat))
      const lanes = graph.groups.filter((g) => isLane(g.id))
      const pad = lanes[0]?.padding ?? 14
      const head = Math.max(0, ...lanes.map((g) => (tb ? g.label?.height : g.label?.width) ?? 0)) + 2 * pad
      const G = placed.groups
      // Each part's lane and its span across: the nodes, then the groups inside lanes.
      const spans = [
        ...graph.nodes.map((n, i) => {
          const [c, size] = tb ? [at(placed.x, i), at(w, i)] : [at(placed.y, i), at(h, i)]
          return [laneOf(n.group), c - size / 2, c + size / 2] as const
        }),
        ...nested.map((g, j) => {
          const lo = at(G, j * 4 + (tb ? 0 : 1))
          return [laneOf(g.id), lo, lo + at(G, j * 4 + (tb ? 2 : 3))] as const
        })
      ]
      const shift = new Map<string | undefined, number>()
      const bands = new Map<string, readonly [number, number]>()
      let end = 0
      for (const g of [...lanes, undefined]) {
        const mine = spans.filter((s) => s[0] === g?.id)
        if (g === undefined && mine.length === 0) break
        const [lo, hi] = [Math.min(...mine.map((s) => s[1])), Math.max(...mine.map((s) => s[2]))]
        const size = Math.max(hi - lo, (tb ? g?.label?.width : g?.label?.height) ?? 0) + 2 * pad
        shift.set(g?.id, end + size / 2 - (lo + hi) / 2)
        if (g !== undefined) bands.set(g.id, [end, size])
        end += size + 8
      }
      const length = (tb ? placed.height : placed.width) + head + pad
      const move = (id: string | undefined): readonly [number, number] => {
        const s = shift.get(laneOf(id)) ?? 0
        return tb ? [s, head] : [head, s]
      }
      const groups = Float64Array.from(graph.groups.flatMap((g) => {
        const [band, j, [dx, dy]] = [bands.get(g.id), nested.indexOf(g) * 4, move(g.id)]
        if (band !== undefined) return tb ? [band[0], 0, band[1], length] : [0, band[0], length, band[1]]
        return [at(G, j) + dx, at(G, j + 1) + dy, at(G, j + 2), at(G, j + 3)]
      }))
      // The engine again, each node pinned where its lane puts it and the lanes in order, to route the lines.
      const xy = graph.nodes.map((n, i) =>
        [n.id, at(placed.x, i) + move(n.group)[0], at(placed.y, i) + move(n.group)[1]] as const
      )
      const targets = [...xy].sort((a, b) => (tb ? a[1] - b[1] : a[2] - b[2])).map(([id]) => id)
      const pins = xy.map(([part, x, y]): Layout.Rule => ({ _tag: "Pin", part, x, y }))
      const ours: Array<Layout.Rule> = [...pins, { _tag: "Order", axis: "across", targets }]
      const nodes = graph.nodes.map((n) => ({ ...n, group: undefined }))
      const pinned: Layout.Graph = { ...flat, nodes, groups: [], rules: [...graph.rules, ...ours] }
      // A lane is a band the type places, and its parts move across into it: a rule placing a lane, or relating parts
      // of several lanes across the flow, is unmet.
      const laneOfPart = (id: string) => (up.has(id) ? laneOf(id) : laneOf(graph.nodes.find((n) => n.id === id)?.group))
      const banded = graph.rules.filter((r) => {
        const ids = r._tag === "Pin"
          ? [r.part]
          : r._tag === "Gap"
          ? [r.from, r.to]
          : "targets" in r
          ? targetIds(r.targets)
          : []
        const across = "axis" in r && (r.axis === "across" || r.axis === (tb ? "x" : "y"))
        const parts = ids.filter((id) => up.has(id) || graph.nodes.some((n) => n.id === id))
        return (r._tag !== "Nudge" && parts.some(isLane)) || (across && new Set(parts.map(laneOfPart)).size > 1)
      })
      const [width, height] = tb ? [Math.max(0, end - 8), length] : [length, Math.max(0, end - 8)]
      return Run.map(inner.run(pinned, spacing), (routed): Layout.Placed => ({
        ...routed,
        width,
        height,
        groups,
        unmet: [...new Set([...placed.unmet, ...routed.unmet.filter((r) => !ours.includes(r)), ...banded])]
      }))
    })
  }
})

/** Alt text: the title, the counts, and the lanes. */
export const describe = (model: Swimlane): string => {
  const lanes = (model.groups ?? []).filter((g) => g.parent === undefined).map((g) => g.label ?? g.id)
  const head = model.title === undefined ? "A swimlane diagram" : `${model.title}: a swimlane diagram`
  const counts = `${counted(model.nodes.length, "step", "steps")} and ${counted(model.edges.length, "line", "lines")}`
  return `${head} of ${counts} in ${counted(lanes.length, "lane", "lanes")}${
    lanes.length > 0 ? `: ${lanes.join(", ")}` : ""
  }.`
}

const flowchart = /*#__PURE__*/ drawingOf("swimlane")

export const drawing: Diagram.Drawing<Swimlane> = (model, context) =>
  flowchart({ ...model, description: model.description ?? describe(model) }, context)

/** Flowchart's first three forms: wide, tall and narrow. */
export const forms: ReadonlyArray<Fit.Form<Swimlane>> = [
  { name: "wide", settings: () => ({ direction: "LR", edgeLabels: "inline" }) },
  { name: "tall", settings: () => ({ direction: "TB", edgeLabels: "inline" }) },
  { name: "narrow", settings: () => ({ direction: "TB", edgeLabels: "notes" }) }
]

/** Flowchart's layered (the default), grid and manual, each with lanes. */
export const engines: ReadonlyArray<Layout.Engine> = /*#__PURE__*/ [Compose.layered, Compose.grid, Compose.manual].map(
  laned
)

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Swimlane> = { name: "swimlane", drawing, forms, engines }
