/** What the engines' own tests share: a small graph written in words, and where an engine puts its parts and lines. */
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"

/** Round numbers to add up: 20 px between parts, 40 between ranks, 10 for a line. */
export const ROUND: Layout.Spacing = { node: 20, rank: 40, edge: 10 }

export type Pair = readonly [number, number]
type By<A> = Record.ReadonlyRecord<string, A>

/** What a graph may have besides its parts and lines; each by the name of its part or line. */
export interface More extends Partial<Pick<Layout.Graph, "groups" | "rules">> {
  readonly sizes?: By<Pair>
  readonly inside?: By<string>
  readonly labels?: By<Pair>
  readonly minlen?: By<number>
  readonly previous?: By<Pair>
}

const words = (text: string): ReadonlyArray<string> => Array.filter(String.split(text, " "), String.isNonEmpty)

/** Parts by name, each 60 by 20 unless `sizes` says so, and lines as `a>b`, each with that for its id. */
export const graph = (direction: Layout.Direction, parts: string, lines = "", more: More = {}): Layout.Graph => ({
  direction,
  nodes: Array.map(words(parts), (id) => {
    const [width, height] = more.sizes?.[id] ?? [60, 20]
    return { id, width, height, group: more.inside?.[id] }
  }),
  edges: Array.map(words(lines), (id) => {
    const [from, to = ""] = String.split(id, ">")
    const label = more.labels?.[id]
    return { id, from, to, minlen: more.minlen?.[id], label: label && { width: label[0], height: label[1] } }
  }),
  groups: more.groups ?? [],
  rules: more.rules ?? [],
  previous: more.previous && new Map(Array.map(Record.toEntries(more.previous), ([id, [x, y]]) => [id, { x, y }]))
})

/** A number without what adding thirds and square roots leaves past its sixth decimal. */
const plain = (n: number): number => Number.round(n, 6) + 0

/** An engine's placement of a graph at round spacing. */
export const run = (engine: Layout.Engine, graph: Layout.Graph, spacing = ROUND) => engine.run(graph, spacing)

/** Each part's middle, by name. */
export const middles = (graph: Layout.Graph, placed: Layout.Placed): By<Pair> =>
  Record.fromEntries(
    Array.map(graph.nodes, ({ id }, i): [string, Pair] => [id, [plain(placed.x[i] ?? NaN), plain(placed.y[i] ?? NaN)]])
  )

/** Where an engine puts the middle of each part of a graph, by name. */
export const places = (engine: Layout.Engine, graph: Layout.Graph) =>
  Effect.map(run(engine, graph), (placed) => middles(graph, placed))

/** Where an engine puts each part of a graph, seen from one of them: a curve past the top moves the whole drawing down. */
export const placesFrom = (engine: Layout.Engine, graph: Layout.Graph, id: string) =>
  Effect.map(places(engine, graph), (at) => {
    const [x0, y0] = at[id] ?? [NaN, NaN]
    return Record.map(at, ([x, y]): Pair => [plain(x - x0), plain(y - y0)])
  })

/** A line's points as they are placed: its start, then each cubic's two handles and end. */
export const points = (graph: Layout.Graph, placed: Layout.Placed, id: string): ReadonlyArray<Pair> => {
  const route = Array.findFirstIndex(graph.edges, (e) => e.id === id).pipe(
    Option.flatMap((k) => Array.get(placed.routes, k)),
    Option.getOrElse(() => new Float64Array(0))
  )
  return Array.map(Array.chunksOf(Array.fromIterable(route), 2), ([x, y = NaN]): Pair => [plain(x), plain(y)])
}

/** The points a line passes through: where it starts and where each cubic ends. */
export const stops = (graph: Layout.Graph, placed: Layout.Placed, id: string): ReadonlyArray<Pair> =>
  Array.filter(points(graph, placed, id), (_, i) => i % 3 === 0)

/** Where a line that runs along x and y turns, however widely its corners are rounded. */
export const corners = (graph: Layout.Graph, placed: Layout.Placed, id: string): ReadonlyArray<Pair> => {
  const way = points(graph, placed, id)
  return Array.flatMap(Array.chunksOf(Array.drop(way, 1), 3), ([a, b, to], k): ReadonlyArray<Pair> => {
    const from = way[3 * k]
    if (from === undefined || a === undefined || b === undefined || to === undefined) return []
    if (from[1] === a[1] && b[0] === to[0]) return [[to[0], from[1]]]
    return from[0] === a[0] && b[1] === to[1] ? [[from[0], to[1]]] : []
  })
}

/** Points all along a line as it is drawn, so many to a cubic. */
export const drawn = (graph: Layout.Graph, placed: Layout.Placed, id: string, per = 8): ReadonlyArray<Pair> =>
  Array.map(
    Array.chunksOf(Geometry.flatten(Array.flatten(points(graph, placed, id)), per), 2),
    ([x, y = NaN]): Pair => [x, y]
  )

/** A label's middle as an engine placed it; not a number for a line without one. */
export const labelAt = (graph: Layout.Graph, placed: Layout.Placed, id: string): Pair => {
  const k = Array.findFirstIndex(graph.edges, (e) => e.id === id).pipe(Option.getOrElse(() => -1))
  return [plain(placed.labels?.[2 * k] ?? NaN), plain(placed.labels?.[2 * k + 1] ?? NaN)]
}

/** The parts that lie over one another, two by two, by name. */
export const overlapping = (graph: Layout.Graph, placed: Layout.Placed): ReadonlyArray<string> => {
  const at = middles(graph, placed)
  return Array.flatMap(graph.nodes, (a, i) =>
    Array.flatMap(Array.drop(graph.nodes, i + 1), (b) => {
      const [ax, ay] = at[a.id] ?? [NaN, NaN]
      const [bx, by] = at[b.id] ?? [NaN, NaN]
      const clear = Math.abs(ax - bx) >= (a.width + b.width) / 2 || Math.abs(ay - by) >= (a.height + b.height) / 2
      return clear ? [] : [`${a.id} and ${b.id}`]
    }))
}

/** The parts a line is drawn through, by name: those with a point of it a pixel or more inside, but for its own two. */
export const crossed = (graph: Layout.Graph, placed: Layout.Placed, id: string): ReadonlyArray<string> => {
  const line = Array.findFirst(graph.edges, (e) => e.id === id)
  const own = Option.match(line, { onNone: () => [], onSome: ({ from, to }) => [from, to] })
  const at = middles(graph, placed)
  const way = drawn(graph, placed, id)
  return Array.map(
    Array.filter(graph.nodes, (n) => {
      const [cx, cy] = at[n.id] ?? [NaN, NaN]
      return !Array.contains(own, n.id) &&
        Array.some(way, ([x, y]) => Math.abs(x - cx) < n.width / 2 - 1 && Math.abs(y - cy) < n.height / 2 - 1)
    }),
    (n) => n.id
  )
}
