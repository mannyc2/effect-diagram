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
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Fit from "@effect-diagram/core/Fit"
import { namesOf, says } from "@effect-diagram/core/kit/Draw"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { drawingOf, DRAWS } from "../flowchart/drawing.ts"
import type { Swimlane } from "./model.ts"

const at = (a: ArrayLike<number>, i: number): number => a[i] ?? 0
type Prev = ReadonlyMap<string, Scene.Point>
type Unit = readonly [key: string, lane: string | undefined, lo: number, hi: number, a0: number, a1: number]
/** A part's id and where it sits: a node's centre, a group's middle. */
type Spot = readonly [id: string, x: number, y: number]

/** Orders one lane row: fresh across-flow order, or the last scene's where fresh flips previously drawn units. */
const orderRow = (row: ReadonlyArray<Unit>, prev: Prev | undefined, tb: boolean) => {
  const fresh = [...row].sort((p, q) => p[2] + p[3] - q[2] - q[3])
  if (prev === undefined || fresh.length < 2) return fresh
  let last = -Infinity
  let flipped = false
  const keys = Array.map(fresh, ([k]) => {
    const q = prev.get(k)
    const p = q === undefined ? undefined : tb ? q.x : q.y
    if (p !== undefined) {
      if (p < last) flipped = true
      last = p
    }
    return last
  })
  return flipped
    ? Array.map(Array.map(fresh, (u, i) => [u, keys[i] ?? 0] as const).sort((a, b) => a[1] - b[1]), ([u]) => u)
    : fresh
}

/** Whether `p` holds every part in `prev` up to one uniform shift (a drawing given its own scene stays bit-identical). */
const isStill = (graph: Layout.Graph, p: Layout.Placed, prev: Prev): boolean => {
  const ds = Array.flatMap([
    ...Array.map(graph.nodes, (n, i) => [n.id, at(p.x, i), at(p.y, i)] as const),
    ...Array.map(graph.groups, (g, j) => {
      const k = j * 4
      return [g.id, at(p.groups, k) + at(p.groups, k + 2) / 2, at(p.groups, k + 1) + at(p.groups, k + 3) / 2] as const
    })
  ], ([id, x, y]: Spot) => {
    const q = prev.get(id)
    return q === undefined ? [] : [[x - q.x, y - q.y] as const]
  })
  const flat = (i: 0 | 1) =>
    Number.ReducerMax.combineAll(Array.map(ds, (d) => d[i])) -
        Number.ReducerMin.combineAll(Array.map(ds, (d) => d[i])) <= 1e-6
  return ds.length === 0 || (flat(0) && flat(1))
}

/** Packs top-level units into lane bands, returning per-unit across-flow shifts, band spans, and end offset. */
const packLanes = (
  units: ReadonlyArray<Unit>,
  lanes: ReadonlyArray<Layout.Graph["groups"][number]>,
  [tb, pad, apart, gap]: readonly [boolean, number, number, number],
  prev?: Prev
) => {
  const shift = new Map<string, number>()
  const bands = new Map<string, readonly [number, number]>()
  const loose = Array.some(units, (u) => u[1] === undefined)
  let end = 0
  for (const g of [...lanes, ...(loose ? [undefined] : [])]) {
    const rows: Array<Array<Unit>> = []
    let reach = -Infinity
    for (const u of Array.filter(units, (u) => u[1] === g?.id).sort((p, q) => p[4] - q[4])) {
      const row = rows.at(-1)
      const next = row === undefined || u[4] >= reach
      if (next) rows.push([u])
      else row.push(u)
      reach = next ? u[5] : Math.max(reach, u[5])
    }
    const widths = Array.map(rows, (r) => Array.reduce(r, (r.length - 1) * gap, (s, u) => s + u[3] - u[2]))
    const size = Math.max(0, Number.ReducerMax.combineAll(widths), (tb ? g?.label?.width : g?.label?.height) ?? 0) +
      2 * pad
    Array.forEach(rows, (row, k) => {
      let at0 = end + (size - (widths[k] ?? 0)) / 2
      for (const u of orderRow(row, prev, tb)) {
        shift.set(u[0], at0 - u[2])
        at0 += u[3] - u[2] + gap
      }
    })
    if (g !== undefined) bands.set(g.id, [end, size])
    end += size + apart
  }
  return [shift, bands, loose, end] as const
}

/** What an engine that has no resumable run places: nothing. A draw hands a drawing none (`Diagram.draw` waits for it). */
const UNPLACED: Layout.Placed = {
  width: 0,
  height: 0,
  x: /*#__PURE__*/ new Float64Array(0),
  y: /*#__PURE__*/ new Float64Array(0),
  routes: [],
  groups: /*#__PURE__*/ new Float64Array(0),
  unmet: []
}

const laned = (inner: Layout.Engine): Layout.Engine => ({
  name: inner.name,
  honors: Array.filter(inner.honors, (t) => t !== "Group"),
  run: inner.run,
  resumable: (graph, spacing, options) => {
    const run = (g: Layout.Graph) => inner.resumable?.(g, spacing, options) ?? Kernel.done(UNPLACED)
    const up = new Map(Array.map(graph.groups, (g) => [g.id, g.parent] as const))
    const laneOf = (id?: string): string | undefined => (up.get(id ?? "") === undefined ? id : laneOf(up.get(id ?? "")))
    const isLane = (id: string | undefined) => id !== undefined && up.has(id) && up.get(id) === undefined
    const within = (g: string | undefined, id: string): boolean =>
      g !== undefined && (g === id || within(up.get(g), id))
    // A line to a lane or a group goes to its first node.
    const first = (id: string) =>
      up.has(id)
        ? Option.match(Array.findFirst(graph.nodes, (n) => within(n.group, id)), {
          onNone: () => id,
          onSome: (n) => n.id
        })
        : id
    const nested = Array.filter(graph.groups, (g) => !isLane(g.id))
    const lanes = Array.filter(graph.groups, (g) => isLane(g.id))
    const tb = graph.direction === "TB" || graph.direction === "BT"
    const pad = lanes[0]?.padding ?? 14
    const apart = Math.min(8, pad)
    const head =
      Math.max(0, Number.ReducerMax.combineAll(Array.map(lanes, (g) => (tb ? g.label?.height : g.label?.width) ?? 0))) +
      2 * pad
    const unitOf = (g: string | undefined, own: string): string => {
      let found = own
      for (let c = g; c !== undefined && !isLane(c); c = up.get(c)) found = c
      return found
    }
    // A group's lane, or its node's group's (none for an id that names no part).
    const laneOfPart = (id: string) =>
      up.has(id)
        ? laneOf(id)
        : Option.match(Array.findFirst(graph.nodes, (n) => n.id === id), {
          onNone: () => laneOf(),
          onSome: (n) => laneOf(n.group)
        })
    const idsOf = (r: Layout.Rule) =>
      r._tag === "Pin"
        ? [r.part]
        : r._tag === "Gap"
        ? [r.from, r.to]
        : "targets" in r
        ? Layout.targetIds(r.targets)
        : []
    const banded = Array.filter(graph.rules, (r) => {
      const parts = Array.filter(idsOf(r), (id) => up.has(id) || Array.some(graph.nodes, (n) => n.id === id))
      const across = "axis" in r && (r.axis === "across" || r.axis === (tb ? "x" : "y"))
      return (r._tag !== "Nudge" && Array.some(parts, isLane)) ||
        (across && new Set(Array.map(parts, laneOfPart)).size > 1)
    })
    const baseFlat: Layout.Graph = {
      ...graph,
      nodes: Array.map(graph.nodes, (n) => (isLane(n.group) ? { ...n, group: undefined } : n)),
      edges: Array.map(graph.edges, (e) => ({ ...e, from: first(e.from), to: first(e.to) })),
      groups: Array.map(nested, (g) => (isLane(g.parent) ? { ...g, parent: undefined } : g)),
      previous: undefined
    }
    const layout = (prev?: Prev): Kernel.Run<Layout.Placed> => {
      const nestedPrev = new Map<string, Scene.Point>()
      const keep = (id: string, p: string | undefined) => {
        const q = p !== undefined && !isLane(p) ? prev?.get(id) : undefined
        if (q !== undefined) nestedPrev.set(id, q)
      }
      Array.forEach(graph.nodes, (n) => keep(n.id, n.group))
      Array.forEach(nested, (g) => keep(g.id, g.parent))
      const flat = nestedPrev.size > 0 ? { ...baseFlat, previous: nestedPrev } : baseFlat
      return Kernel.flatMap(run(flat), (placed) => {
        const { h, w } = Layout.sizes(flat, Layout.nodeIndex(flat))
        const G = placed.groups
        const units = new globalThis.Array<Unit>()
        Array.forEach(graph.nodes, (n, i) => {
          if (unitOf(n.group, n.id) !== n.id) return
          const [c, s, a, l] = tb
            ? [at(placed.x, i), at(w, i), at(placed.y, i), at(h, i)]
            : [at(placed.y, i), at(h, i), at(placed.x, i), at(w, i)]
          units.push([n.id, laneOf(n.group), c - s / 2, c + s / 2, a - l / 2, a + l / 2])
        })
        Array.forEach(nested, (g, j) => {
          if (unitOf(g.id, g.id) !== g.id) return
          const k = j * 4
          const [lo, a0, s, l] = tb
            ? [at(G, k), at(G, k + 1), at(G, k + 2), at(G, k + 3)]
            : [at(G, k + 1), at(G, k), at(G, k + 3), at(G, k + 2)]
          units.push([g.id, laneOf(g.id), lo, lo + s, a0, a0 + l])
        })
        const [shift, bands, loose, end] = packLanes(units, lanes, [tb, pad, apart, spacing.node], prev)
        const length = (tb ? placed.height : placed.width) + head + pad
        const move = (g: string | undefined, own: string): readonly [number, number] => {
          const s = shift.get(unitOf(g, own)) ?? 0
          return tb ? [s, head] : [head, s]
        }
        const groups = Float64Array.from(Array.flatMap(graph.groups, (g) => {
          const band = bands.get(g.id)
          const j = nested.indexOf(g) * 4
          const [dx, dy] = move(up.get(g.id), g.id)
          return band !== undefined
            ? (tb ? [band[0], 0, band[1], length] : [0, band[0], length, band[1]])
            : [at(G, j) + dx, at(G, j + 1) + dy, at(G, j + 2), at(G, j + 3)]
        }))
        const xy = Array.map(graph.nodes, (n, i) => {
          const [dx, dy] = move(n.group, n.id)
          return [n.id, at(placed.x, i) + dx, at(placed.y, i) + dy] as const
        })
        const targets = Array.map([...xy].sort((a, b) => (tb ? a[1] - b[1] : a[2] - b[2])), ([id]) => id)
        const ours: Array<Layout.Rule> = [
          ...Array.map(xy, ([part, x, y]): Layout.Rule => ({ _tag: "Pin", part, x, y })),
          { _tag: "Order", axis: "across", targets }
        ]
        const pinned: Layout.Graph = {
          ...baseFlat,
          nodes: Array.map(graph.nodes, (n) => ({ ...n, group: undefined })),
          groups: [],
          rules: [...graph.rules, ...ours]
        }
        return Kernel.map(run(pinned), (routed): Layout.Placed => {
          let lo = Infinity
          let hi = -Infinity
          for (const r of routed.routes) {
            for (let i = tb ? 0 : 1; i < r.length; i += 2) {
              lo = Math.min(lo, at(r, i))
              hi = Math.max(hi, at(r, i))
            }
          }
          const box = Math.max(0, end - apart)
          const ends = [lanes[0]?.id, lanes.at(-1)?.id]
          const last = bands.size > 0 && !loose
          const before = Math.max(0, pad - lo)
          const after = Math.max(0, hi + pad - box)
          const across = (q: ArrayLike<number>) =>
            Float64Array.from(q, (c, i) => (i % 2 === (tb ? 0 : 1) ? c + before : c))
          const grown = Float64Array.from(groups)
          Array.forEach(graph.groups, (g, j) => {
            const o = j * 4 + (tb ? 0 : 1)
            const band = bands.get(g.id)
            const isFirst = band !== undefined && g.id === ends[0]
            grown[o] = at(grown, o) + (isFirst ? 0 : before)
            grown[o + 2] = at(grown, o + 2) + (isFirst ? before : 0) +
              (band !== undefined && last && g.id === ends[1] ? after : 0)
          })
          const deep = box + before + after
          const shift1 = (a: Float64Array) => Float64Array.from(a, (c) => c + before)
          return {
            ...routed,
            width: tb ? deep : length,
            height: tb ? length : deep,
            x: tb ? shift1(routed.x) : routed.x,
            y: tb ? routed.y : shift1(routed.y),
            routes: Array.map(routed.routes, across),
            ...(routed.labels !== undefined && { labels: across(routed.labels) }),
            groups: grown,
            unmet: [...new Set([...placed.unmet, ...Array.filter(routed.unmet, (r) => !ours.includes(r)), ...banded])],
            problems: [...(placed.problems ?? []), ...(routed.problems ?? [])]
          }
        })
      })
    }
    const prev = graph.previous
    return prev === undefined
      ? layout()
      : Kernel.flatMap(layout(), (fresh) => (isStill(graph, fresh, prev) ? Kernel.done(fresh) : layout(prev)))
  }
})

/** Alt text: the title, the counts, and the lanes. */
export const describe = (model: Swimlane): string => {
  const lanes = namesOf(Array.filter(model.groups ?? [], (g) => g.parent === undefined))
  return says({
    title: model.title,
    kind: "swimlane diagram",
    counts: [[model.nodes.length, "step", "steps"], [model.edges.length, "line", "lines"]],
    within: [lanes.length, "lane", "lanes"],
    items: lanes
  })
}

// The narrow form (top to bottom, notes): each lane's words wrap at its share of the room (16 px margins, lanes 4 px
// apart and in, a step's words 6 px in), never inside a word, so four lanes fit a phone.
const flowchart = /*#__PURE__*/ drawingOf("swimlane", undefined, (spec, context) => {
  const { direction, edgeLabels } = context.settings
  if (edgeLabels !== "notes" || (direction !== "TB" && direction !== "BT")) return spec
  const lanes = Math.max(1, Array.countBy(spec.groups, (g) => g.parent === undefined))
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

const ALL = [Layout.layered, Layout.grid, Layout.manual]
/** Flowchart's layered (the default), grid and manual, each with lanes. */
export const engines: ReadonlyArray<Layout.Engine> = /*#__PURE__*/ Array.map(ALL, laned)

/** The Schema-free members: `Diagram.draw(drawable)` draws with them; `index.ts` builds the type from them. */
export const drawable: Diagram.Drawable<Swimlane> = {
  name: "swimlane",
  describe,
  drawing,
  forms,
  engines,
  draws: DRAWS
}
