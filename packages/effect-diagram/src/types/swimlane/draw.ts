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
 * Forms: flowchart's wide, tall and narrow; in narrow, the lanes are as narrow as words allow (each step's words and
 * each lane's title wrapped at the longest word, the lanes 4 px apart and in), so four lanes fit 390 px.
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
    // The last scene's places are the lanes', not the engine's (the lanes move its parts after it): it starts fresh.
    const flat: Layout.Graph = {
      ...graph,
      nodes: graph.nodes.map((n) => (isLane(n.group) ? { ...n, group: undefined } : n)),
      edges: graph.edges.map((e) => ({ ...e, from: first(e.from), to: first(e.to) })),
      groups: nested.map((g) => (isLane(g.parent) ? { ...g, parent: undefined } : g)),
      previous: undefined
    }
    return Run.flatMap(inner.run(flat, spacing), (placed) => {
      const tb = graph.direction === "TB" || graph.direction === "BT"
      const { h, w } = sizes(flat, indexOf(flat))
      const lanes = graph.groups.filter((g) => isLane(g.id))
      const pad = lanes[0]?.padding ?? 14
      const head = Math.max(0, ...lanes.map((g) => (tb ? g.label?.height : g.label?.width) ?? 0)) + 2 * pad
      const apart = Math.min(8, pad)
      const G = placed.groups
      // What moves across as one: a node, or a group inside a lane with all it holds (its outermost such group).
      const unitOf = (g: string | undefined, own: string): string => {
        let found = own
        for (let c = g; c !== undefined && !isLane(c); c = up.get(c)) found = c
        return found
      }
      const units = [
        ...graph.nodes.flatMap((n, i) => {
          if (unitOf(n.group, n.id) !== n.id) return []
          const [c, size, a, along] = tb
            ? [at(placed.x, i), at(w, i), at(placed.y, i), at(h, i)]
            : [at(placed.y, i), at(h, i), at(placed.x, i), at(w, i)]
          return [{
            key: n.id,
            lane: laneOf(n.group),
            lo: c - size / 2,
            hi: c + size / 2,
            a0: a - along / 2,
            a1: a + along / 2
          }]
        }),
        ...nested.flatMap((g, j) => {
          if (unitOf(g.id, g.id) !== g.id) return []
          const [lo, a0] = [at(G, j * 4 + (tb ? 0 : 1)), at(G, j * 4 + (tb ? 1 : 0))]
          const [hi, a1] = [lo + at(G, j * 4 + (tb ? 2 : 3)), a0 + at(G, j * 4 + (tb ? 3 : 2))]
          return [{ key: g.id, lane: laneOf(g.id), lo, hi, a0, a1 }]
        })
      ]
      // Each lane as wide as its widest row: its parts that overlap along the flow side by side, in the order the
      // engine gave them, a node gap apart, each row in the middle of the lane. The parts in no lane last.
      const shift = new Map<string, number>()
      const bands = new Map<string, readonly [number, number]>()
      const loose = units.some((u) => u.lane === undefined)
      let end = 0
      for (const g of [...lanes, ...(loose ? [undefined] : [])]) {
        const rows: Array<Array<(typeof units)[number]>> = []
        let reach = -Infinity
        for (const u of units.filter((u) => u.lane === g?.id).sort((p, q) => p.a0 - q.a0)) {
          const row = rows.at(-1)
          if (row === undefined || u.a0 >= reach) rows.push([u])
          else row.push(u)
          reach = row === undefined || u.a0 >= reach ? u.a1 : Math.max(reach, u.a1)
        }
        const widths = rows.map((row) => row.reduce((s, u) => s + u.hi - u.lo, (row.length - 1) * spacing.node))
        const content = Math.max(0, ...widths)
        const size = Math.max(content, (tb ? g?.label?.width : g?.label?.height) ?? 0) + 2 * pad
        rows.forEach((row, k) => {
          let at0 = end + (size - (widths[k] ?? 0)) / 2
          for (const u of [...row].sort((p, q) => p.lo + p.hi - q.lo - q.hi)) {
            shift.set(u.key, at0 - u.lo)
            at0 += u.hi - u.lo + spacing.node
          }
        })
        if (g !== undefined) bands.set(g.id, [end, size])
        end += size + apart
      }
      const length = (tb ? placed.height : placed.width) + head + pad
      const move = (g: string | undefined, own: string): readonly [number, number] => {
        const s = shift.get(unitOf(g, own)) ?? 0
        return tb ? [s, head] : [head, s]
      }
      const groups = Float64Array.from(graph.groups.flatMap((g) => {
        const [band, j, [dx, dy]] = [bands.get(g.id), nested.indexOf(g) * 4, move(up.get(g.id), g.id)]
        if (band !== undefined) return tb ? [band[0], 0, band[1], length] : [0, band[0], length, band[1]]
        return [at(G, j) + dx, at(G, j + 1) + dy, at(G, j + 2), at(G, j + 3)]
      }))
      // The engine again, each node pinned where its lane puts it and the lanes in order, to route the lines.
      const xy = graph.nodes.map((n, i) =>
        [n.id, at(placed.x, i) + move(n.group, n.id)[0], at(placed.y, i) + move(n.group, n.id)[1]] as const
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
      return Run.map(inner.run(pinned, spacing), (routed): Layout.Placed => {
        // A line the engine ran past the outer lanes (a long one, round the parts between its ends) widens the first
        // or the last lane to hold it, the rest moving across with it: no line leaves the lanes.
        let [lo, hi] = [Infinity, -Infinity]
        for (const r of routed.routes) {
          for (let i = tb ? 0 : 1; i < r.length; i += 2) [lo, hi] = [Math.min(lo, at(r, i)), Math.max(hi, at(r, i))]
        }
        const box = Math.max(0, end - apart)
        const [before, after] = [Math.max(0, pad - lo), Math.max(0, hi + pad - box)]
        const [ends, last] = [[lanes[0]?.id, lanes.at(-1)?.id], bands.size > 0 && !loose]
        const across = (q: ArrayLike<number>, from: number) =>
          Float64Array.from(q, (c, i) => i % 2 === from ? c + before : c)
        const grown = Float64Array.from(groups)
        graph.groups.forEach((g, j) => {
          const [o, s] = tb ? [j * 4, j * 4 + 2] : [j * 4 + 1, j * 4 + 3]
          const band = bands.get(g.id)
          const first = band !== undefined && g.id === ends[0]
          grown[o] = at(grown, o) + (first ? 0 : before)
          grown[s] = at(grown, s) + (first ? before : 0) + (band !== undefined && last && g.id === ends[1] ? after : 0)
        })
        const deep = box + before + after
        return {
          ...routed,
          width: tb ? deep : length,
          height: tb ? length : deep,
          x: tb ? Float64Array.from(routed.x, (c) => c + before) : routed.x,
          y: tb ? routed.y : Float64Array.from(routed.y, (c) => c + before),
          routes: routed.routes.map((r) => across(r, tb ? 0 : 1)),
          ...(routed.labels === undefined ? {} : { labels: across(routed.labels, tb ? 0 : 1) }),
          groups: grown,
          unmet: [...new Set([...placed.unmet, ...routed.unmet.filter((r) => !ours.includes(r)), ...banded])],
          problems: [...(placed.problems ?? []), ...(routed.problems ?? [])]
        }
      })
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

// The narrow form (top to bottom, notes): each lane's words wrap at its share of the room (16 px margins, lanes 4 px
// apart and in, a step's words 6 px in), never inside a word, so four lanes fit a phone.
const flowchart = /*#__PURE__*/ drawingOf("swimlane", undefined, (spec, context) => {
  const { direction, edgeLabels } = context.settings
  if (edgeLabels !== "notes" || (direction !== "TB" && direction !== "BT")) return spec
  const lanes = Math.max(1, spec.groups.filter((g) => g.parent === undefined).length)
  return { ...spec, narrow: Math.max(1, ((context.width ?? 800) - 32 - (lanes - 1) * 4) / lanes - 20) }
})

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
