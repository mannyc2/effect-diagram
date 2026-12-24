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
import { graph, within } from "@effect-diagram/core/kit/Table"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { flow, forms } from "../flowchart/draw.ts"
import type { Swimlane } from "./model.ts"

type Group = Layout.Graph["groups"][number]
type Sizes = ArrayLike<number>
type Previous = ReadonlyMap<string, Scene.Point>
/** What moves as one into a band: where it starts and ends across the lanes, and along the flow. */
interface Unit {
  readonly id: string
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
}

const at = (a: ArrayLike<number>, i: number): number => a[i] ?? 0

/** A placement with x and y changed about: turned twice, it is as it was. */
const turn = (p: Layout.Placed): Layout.Placed => {
  const swap = (q: Float64Array) => Float64Array.from(q, (_, i) => at(q, i ^ 1))
  return {
    ...p,
    width: p.height,
    height: p.width,
    x: p.y,
    y: p.x,
    groups: swap(p.groups),
    routes: Array.map(p.routes, swap),
    ...(p.labels !== undefined && { labels: swap(p.labels) })
  }
}

/** Which lane each part is in: a lane is a group in no other. */
const familyOf = ({ groups, nodes }: Layout.Graph) => {
  const up = new Map(Array.map(groups, (g) => [g.id, g.parent] as const))
  const own = new Map(Array.map(nodes, (n) => [n.id, n.group] as const))
  /** The groups round a part, a group itself first, its lane last. */
  const round = (id: string | undefined): ReadonlyArray<string> =>
    id === undefined ? [] : up.has(id) ? [id, ...round(up.get(id))] : round(own.get(id))
  const isLane = (id: string | undefined) => id !== undefined && up.has(id) && up.get(id) === undefined
  return {
    isLane,
    lanes: Array.filter(groups, (g) => isLane(g.id)),
    nested: Array.filter(groups, (g) => !isLane(g.id)),
    has: (id: string) => up.has(id) || own.has(id),
    laneOf: (id: string) => round(id).at(-1),
    /** What a part moves with: the group in its lane that holds it, or itself. */
    unitOf: (id: string) => round(id).at(-2) ?? id,
    /** Where a line to a part ends: at a lane's or a group's first node. */
    endOf: (id: string) =>
      Option.match(Array.findFirst(up.has(id) ? nodes : [], (n) => round(n.id).includes(id)), {
        onNone: () => id,
        onSome: (n) => n.id
      })
  }
}
type Family = ReturnType<typeof familyOf>

/** The flow without its lanes, as the engine sees it; what is in a group of a lane keeps near its last place. */
const flatOf = (graph: Layout.Graph, { endOf, isLane, nested }: Family, prev?: Previous): Layout.Graph => {
  const inner = [
    ...Array.map(graph.nodes, (n) => [n.id, n.group] as const),
    ...Array.map(nested, (g) => [g.id, g.parent] as const)
  ]
  const previous = new Map(Array.flatMap(inner, ([id, group]) => {
    const was = group === undefined || isLane(group) ? undefined : prev?.get(id)
    return was === undefined ? [] : [[id, was] as const]
  }))
  return {
    ...graph,
    nodes: Array.map(graph.nodes, (n) => (isLane(n.group) ? { ...n, group: undefined } : n)),
    edges: Array.map(graph.edges, (e) => ({ ...e, from: endOf(e.from), to: endOf(e.to) })),
    groups: Array.map(nested, (g) => (isLane(g.parent) ? { ...g, parent: undefined } : g)),
    previous: previous.size > 0 ? previous : undefined
  }
}

/** The rules lanes leave unmet: one on a lane itself, and one across the lanes on parts of more than one. */
const unmetIn = ({ rules }: Layout.Graph, { has, isLane, laneOf }: Family, down: boolean) =>
  Array.filter(rules, (r) => {
    const parts = Array.filter(Layout.namesOf(r), has)
    const across = "axis" in r && (r.axis === "across" || r.axis === (down ? "x" : "y"))
    return (!Layout.isNudge(r) && !Layout.isGroup(r) && Array.some(parts, isLane)) ||
      (across && new Set(Array.map(parts, laneOf)).size > 1)
  })

/** Units in rows down the flow, those that share any of it side by side. */
const rowsOf = (units: ReadonlyArray<Unit>) => {
  const rows: Array<Array<Unit>> = []
  let reach = -Infinity
  for (const u of [...units].sort((p, q) => p.top - q.top)) {
    const row = rows.at(-1)
    if (row !== undefined && u.top < reach) row.push(u)
    else rows.push([u])
    reach = row !== undefined && u.top < reach ? Math.max(reach, u.bottom) : u.bottom
  }
  return rows
}

/** A row's units as the engine has them across, but those of the last scene in the order they had there. */
const inOrder = (row: ReadonlyArray<Unit>, was: (id: string) => number | undefined): ReadonlyArray<Unit> => {
  const [, keyed] = Array.mapAccum(
    [...row].sort((p, q) => p.left + p.right - q.left - q.right),
    -Infinity,
    (last, u) => [was(u.id) ?? last, { u, key: was(u.id) ?? last }]
  )
  return Array.map(keyed.sort((a, b) => a.key - b.key), ({ u }) => u)
}

/**
 * The bands across the page, one a lane and a last one for the parts in none: each as deep as its rows or its `title`,
 * `pad` round them and `apart` between bands. Gives each band's place, how far each unit moves into its own, and the
 * end.
 */
const bandsOf = (
  lanes: ReadonlyArray<Group | undefined>,
  { apart, gap, inLane, pad, title, was }: {
    readonly apart: number
    readonly gap: number
    readonly pad: number
    readonly title: (lane: Group | undefined) => number
    readonly inLane: (id: string | undefined) => ReadonlyArray<Unit>
    readonly was: (id: string) => number | undefined
  }
) => {
  const shift = new Map<string, number>()
  const bands = new Map<string | undefined, readonly [at: number, size: number]>()
  let end = 0
  for (const lane of lanes) {
    const rows = Array.map(rowsOf(inLane(lane?.id)), (row) => ({
      units: inOrder(row, was),
      width: Array.reduce(row, (row.length - 1) * gap, (sum, u) => sum + u.right - u.left)
    }))
    const size = Math.max(0, title(lane), ...Array.map(rows, (r) => r.width)) + 2 * pad
    for (const { units, width } of rows) {
      let next = end + (size - width) / 2
      for (const u of units) {
        shift.set(u.id, next - u.left)
        next += u.right - u.left + gap
      }
    }
    bands.set(lane?.id, [end, size])
    end += size + apart
  }
  return { bands, shift, end: Math.max(0, end - apart) }
}

/** Each node as a unit, by its middle and its size across the lanes and along the flow. */
const unitsOf = (graph: Layout.Graph, { x, y }: Layout.Placed, [wide, tall]: readonly [Sizes, Sizes]) =>
  Array.map(graph.nodes, ({ id }, i): Unit => ({
    id,
    left: at(x, i) - at(wide, i) / 2,
    right: at(x, i) + at(wide, i) / 2,
    top: at(y, i) - at(tall, i) / 2,
    bottom: at(y, i) + at(tall, i) / 2
  }))

/** Each group's box as the engine placed it, and the unit it is. */
const boxesOf = (nested: ReadonlyArray<Group>, { groups }: Layout.Placed) =>
  new Map(Array.map(nested, ({ id }, j) => {
    const x = at(groups, 4 * j)
    const y = at(groups, 4 * j + 1)
    const width = at(groups, 4 * j + 2)
    const height = at(groups, 4 * j + 3)
    const unit: Unit = { id, left: x, right: x + width, top: y, bottom: y + height }
    return [id, { x, y, width, height, unit }] as const
  }))

/** The flow placed with no lanes, each lane's parts moved into its band, then the lines routed where their ends sit. */
const place = /*#__PURE__*/ Effect.fnUntraced(function*(
  { flow, inner }: { readonly flow: Layout.Engine; readonly inner: Layout.Engine },
  graph: Layout.Graph,
  spacing: Layout.Spacing,
  options: Layout.RunOptions | undefined,
  prev?: Previous
) {
  // Worked out as for a flow down the page, x across the lanes and y along the flow, and turned back at the end.
  const down = graph.direction === "TB" || graph.direction === "BT"
  const facing = (p: Layout.Placed) => (down ? p : turn(p))
  const [across, along] = down ? (["width", "height"] as const) : (["height", "width"] as const)
  const family = familyOf(graph)
  const { laneOf, lanes, nested, unitOf } = family
  const pad = lanes[0]?.padding ?? 14
  const head = Math.max(0, ...Array.map(lanes, (g) => g.label?.[along] ?? 0)) + 2 * pad

  const flat = flatOf(graph, family, prev)
  const placed = facing(yield* flow.run(flat, spacing, options))
  const { h, w } = Layout.sizes(flat, Layout.nodeIndex(flat))
  const boxes = boxesOf(nested, placed)
  const units = Array.filter(
    [...unitsOf(graph, placed, down ? [w, h] : [h, w]), ...Array.map([...boxes.values()], ({ unit }) => unit)],
    (u) => unitOf(u.id) === u.id
  )
  const loose = Array.some(units, (u) => laneOf(u.id) === undefined)
  const { bands, end, shift } = bandsOf(loose ? [...lanes, undefined] : lanes, {
    apart: Math.min(8, pad),
    gap: spacing.node,
    pad,
    title: (lane) => lane?.label?.[across] ?? 0,
    inLane: (id) => Array.filter(units, (u) => laneOf(u.id) === id),
    was: (id) => prev?.get(id)?.[down ? "x" : "y"]
  })
  const moved = (id: string) => shift.get(unitOf(id)) ?? 0

  const spots = Array.map(
    graph.nodes,
    ({ id }, i) => ({ id, x: at(placed.x, i) + moved(id), y: at(placed.y, i) + head })
  )
  const pins = Array.map(spots, ({ id: part, x, y }) => {
    return { _tag: "Pin", part, x: down ? x : y, y: down ? y : x, pointer: Layout.OWN } as const
  })
  const targets = Array.map([...spots].sort((a, b) => a.x - b.x), (s) => s.id)
  const ours: ReadonlyArray<Layout.Asked> = [...pins, { _tag: "Order", axis: "across", targets, pointer: Layout.OWN }]
  const nodes = Array.map(graph.nodes, (n) => ({ ...n, group: undefined }))
  const pinned = { ...flat, nodes, groups: [], rules: [...graph.rules, ...ours], previous: undefined }
  const routed = facing(yield* inner.run(pinned, spacing, options))

  // Lines past the first band or the last widen it, and the rest moves over.
  const reach = Array.flatMap(routed.routes, (r) => Array.filter(Array.fromIterable(r), (_, i) => i % 2 === 0))
  const before = Math.max(0, pad - Number.ReducerMin.combineAll(reach))
  const after = Math.max(0, Number.ReducerMax.combineAll(reach) + pad - end)
  const over = (q: Float64Array) => Float64Array.from(q, (c, i) => (i % 2 === 0 ? c + before : c))
  const length = placed.height + head + pad
  const groups = Array.flatMap(graph.groups, ({ id }) => {
    const box = boxes.get(id)
    if (box !== undefined) return [box.x + moved(id) + before, box.y + head, box.width, box.height]
    const [start, size] = bands.get(id) ?? [0, 0]
    const first = id === lanes[0]?.id
    const last = !loose && id === lanes.at(-1)?.id
    return [first ? start : start + before, 0, size + (first ? before : 0) + (last ? after : 0), length]
  })
  return facing({
    ...routed,
    width: end + before + after,
    height: length,
    x: Float64Array.from(routed.x, (x) => x + before),
    routes: Array.map(routed.routes, over),
    ...(routed.labels !== undefined && { labels: over(routed.labels) }),
    groups: Float64Array.from(groups),
    unmet: [...new Set([...placed.unmet, ...routed.unmet, ...unmetIn(graph, family, down)])],
    problems: [...(placed.problems ?? []), ...(routed.problems ?? [])]
  })
})

/** Whether a placement has every part of the last scene where it was, up to one shift of them all. */
const isStill = (graph: Layout.Graph, { groups, x, y }: Layout.Placed, prev: Previous): boolean => {
  const middle = (o: number) => at(groups, o) + at(groups, o + 2) / 2
  const moves = Array.flatMap([
    ...Array.map(graph.nodes, (n, i) => [n.id, at(x, i), at(y, i)] as const),
    ...Array.map(graph.groups, (g, j) => [g.id, middle(4 * j), middle(4 * j + 1)] as const)
  ], ([id, x, y]: readonly [string, number, number]) => {
    const was = prev.get(id)
    return was === undefined ? [] : [[x - was.x, y - was.y] as const]
  })
  const level = (by: ReadonlyArray<number>) =>
    Number.ReducerMax.combineAll(by) - Number.ReducerMin.combineAll(by) <= 1e-6
  return level(Array.map(moves, ([dx]) => dx)) && level(Array.map(moves, ([, dy]) => dy))
}

/**
 * An engine run with lanes (see the module): the flow placed by `inner`, or by a solver standing in for it (`flow`), and
 * the lines routed by `inner`. A scene drawn again from itself stays as it was, to the bit.
 */
const laned = (inner: Layout.Engine, flow = inner): Layout.Engine => ({
  name: inner.name,
  honors: Array.filter(inner.honors, (t) => t !== "Group"),
  meta: { over: (meet) => laned(inner, meet(inner)) },
  run: Effect.fnUntraced(function*(graph, spacing, options) {
    const fresh = yield* place({ flow, inner }, graph, spacing, options)
    const { previous } = graph
    return previous === undefined || isStill(graph, fresh, previous)
      ? fresh
      : yield* place({ flow, inner }, graph, spacing, options, previous)
  })
})

const lanesOf = (m: Swimlane) => Array.filter(m.groups ?? [], (g) => g.parent === undefined)

/** Flowchart's table with its first three forms, and its layered (the default), grid and manual engines with lanes. */
export const drawable: Diagram.Drawable<Swimlane> = /*#__PURE__*/ graph<Swimlane>(flow, {
  name: "swimlane",
  kind: "swimlane diagram",
  // Every group is drawn, and those in no other are the lanes the alt text counts.
  draws: (m) => ({ ...flow.draws(m), groups: { ...within(["lane", "lanes"], m.groups), list: lanesOf(m) } }),
  names: lanesOf,
  // Top to bottom, each lane's words wrap at its share of the room (16 px margins, lanes 4 px apart and in, a step's
  // words 6 px in), never inside a word, so four lanes fit a phone.
  narrow: (m, { settings: { direction }, width = 800 }) => {
    const lanes = Math.max(1, lanesOf(m).length)
    const share = (width - 32 - (lanes - 1) * 4) / lanes - 20
    return direction === "TB" || direction === "BT" ? Math.max(1, share) : undefined
  },
  forms,
  engines: /*#__PURE__*/ Array.map([Layout.layered, Layout.grid, Layout.manual], (e) => laned(e)),
  visual: false
})
