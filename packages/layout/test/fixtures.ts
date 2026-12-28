/** What this package's tests share: small graphs to place, the spacing, reading a placement. */
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Option from "effect/Option"

export const SPACING: Layout.Spacing = { node: 24, rank: 48, edge: 12 }
export const W = 60
export const H = 30

export const node = (id: string, group?: string) => ({
  id,
  width: W,
  height: H,
  ...(group === undefined ? {} : { group })
})
export const edge = (from: string, to: string) => ({ id: `${from}${to}`, from, to })

/** a→b, b→c, a→d. */
export const fan: Layout.Graph = {
  direction: "TB",
  nodes: Array.map(["a", "b", "c", "d"], (id) => node(id)),
  edges: [edge("a", "b"), edge("b", "c"), edge("a", "d")],
  groups: [],
  rules: []
}

/** s, then x, y and z in group g, then t. */
export const grouped: Layout.Graph = {
  direction: "TB",
  nodes: [node("s"), node("x", "g"), node("y", "g"), node("z", "g"), node("t")],
  edges: [edge("s", "x"), edge("x", "y"), edge("y", "z"), edge("z", "t")],
  groups: [{ id: "g", padding: 16, label: { width: 40, height: 14 } }],
  rules: []
}

/** An engine's placement of a graph, under the graph's rules or the ones given. */
export const place = (engine: Layout.Engine, graph: Layout.Graph, rules: ReadonlyArray<Layout.Rule> = graph.rules) =>
  engine.run({ ...graph, rules }, SPACING)

/** A node's centre in a placement. */
export const at = (graph: Layout.Graph, placed: Layout.Placed, id: string): readonly [number, number] =>
  Option.match(Array.findFirstIndex(graph.nodes, (n) => n.id === id), {
    onNone: () => [NaN, NaN],
    onSome: (i) => [placed.x[i] ?? NaN, placed.y[i] ?? NaN]
  })

/** A route's first or last point. */
export const end = (
  placed: Layout.Placed,
  graph: Layout.Graph,
  id: string,
  last = false
): readonly [number, number] => {
  const r = Array.findFirstIndex(graph.edges, (e) => e.id === id).pipe(
    Option.flatMap((i) => Array.get(placed.routes, i)),
    Option.getOrElse(() => new Float64Array(0))
  )
  return last ? [r[r.length - 2] ?? NaN, r[r.length - 1] ?? NaN] : [r[0] ?? NaN, r[1] ?? NaN]
}

/** A node's box, or a group's, in a placement. */
export const box = (graph: Layout.Graph, placed: Layout.Placed, id: string) => {
  const i = Array.findFirstIndex(graph.nodes, (n) => n.id === id).pipe(Option.getOrElse(() => -1))
  const n = graph.nodes[i]
  if (n !== undefined) {
    const { height, width } = n
    return { x: (placed.x[i] ?? NaN) - width / 2, y: (placed.y[i] ?? NaN) - height / 2, width, height }
  }
  const g = Array.findFirstIndex(graph.groups, (g) => g.id === id).pipe(Option.getOrElse(() => -1))
  const [x = NaN, y = NaN, width = NaN, height = NaN] = placed.groups.subarray(g * 4, g * 4 + 4)
  return { x, y, width, height }
}

/** A mark's guards: a test never reads a `_tag`. */
export const { $is: markIs, $match: matchMark } = /*#__PURE__*/ Data.taggedEnum<Scene.Mark>()

/** A box, its corners maybe round. */
export const isRect = /*#__PURE__*/ markIs("Rect")

/** Words. */
export const isText = /*#__PURE__*/ markIs("Text")

/** A line or any shape written as an outline. */
export const isPath = /*#__PURE__*/ markIs("Path")
