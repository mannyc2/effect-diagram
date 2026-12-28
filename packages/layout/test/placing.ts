/**
 * What the tests of the composer share: engines that put each part where a table says, so that what the library does
 * before and after an engine can be worked out by hand, and a placement read back in round numbers.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"

/** The middle of each part, by its id: a node's, or a group's in the level around it. */
export type Places = Readonly<Record<string, readonly [x: number, y: number]>>

/** No numbers. */
export const NONE = new Float64Array(0)

/** A graph placed by a table, at 0, 0 what it does not name, with no line of its own: those the composer draws. */
export const placedBy =
  (places: Places, more: Partial<Layout.Placed> = {}) => (graph: Layout.Graph): Layout.Placed => ({
    width: 0,
    height: 0,
    x: Float64Array.from(graph.nodes, ({ id }) => places[id]?.[0] ?? 0),
    y: Float64Array.from(graph.nodes, ({ id }) => places[id]?.[1] ?? 0),
    routes: [],
    groups: NONE,
    unmet: [],
    ...more
  })

/** An engine of one's own that places by a table. It honours Group alone, so that each group is a level of its own. */
export const placing = (places: Places, options: Partial<Layout.Engine> = {}): Layout.Engine =>
  Layout.engine({
    name: "table",
    honors: ["Group"],
    run: (graph) => Effect.succeed(placedBy(places)(graph)),
    ...options
  })

/** The manual engine's rules that put the middle of each part where a table says. */
export const pins = (places: Places): ReadonlyArray<Layout.Rule> =>
  Array.map(Record.toEntries(places), ([part, [x, y]]) => ({ _tag: "Pin", part, x, y }))

/** A number without the noise of its last digits, and no minus zero. */
export const tidy = (n: number): number => Number.round(n, 6) + 0

/** Numbers two by two, tidied. */
export const pairs = (numbers: ArrayLike<number>): ReadonlyArray<ReadonlyArray<number>> =>
  Array.chunksOf(Array.map(Array.fromIterable(Float64Array.from(numbers)), tidy), 2)

/** A line's place among a graph's, by its id. */
const placeOf = (graph: Layout.Graph, line: string): number =>
  Option.getOrElse(Array.findFirstIndex(graph.edges, (e) => e.id === line), () => -1)

/** Every point a line is written with: its start, then two handles and an end for each of its curves. */
export const handles = (
  graph: Layout.Graph,
  placed: Layout.Placed,
  line: string
): ReadonlyArray<ReadonlyArray<number>> => pairs(placed.routes[placeOf(graph, line)] ?? NONE)

/** A line's start, and where each of its curves ends. */
export const bends = (graph: Layout.Graph, placed: Layout.Placed, line: string): ReadonlyArray<ReadonlyArray<number>> =>
  Array.filter(handles(graph, placed, line), (_, i) => i % 3 === 0)

/** The middle of a line's label. */
export const labelOf = (graph: Layout.Graph, placed: Layout.Placed, line: string): ReadonlyArray<number> =>
  pairs(placed.labels ?? NONE)[placeOf(graph, line)] ?? []

/** Each part's middle, by its id. */
export const middles = (graph: Layout.Graph, placed: Layout.Placed): Record<string, ReadonlyArray<number>> =>
  Record.fromEntries(
    Array.map(graph.nodes, ({ id }, i) => [id, Array.map([placed.x[i] ?? NaN, placed.y[i] ?? NaN], tidy)] as const)
  )

/** Each group's box, by its id: its left, its top, its width and its height. */
export const frames = (graph: Layout.Graph, placed: Layout.Placed): Record<string, ReadonlyArray<number>> =>
  Record.fromEntries(
    Array.map(
      graph.groups,
      ({ id }, i) => [id, Array.map([...placed.groups.subarray(i * 4, i * 4 + 4)], tidy)] as const
    )
  )

/** What a placement says of rules: where each one it did not meet was written, and each problem's code and place. */
export const said = (placed: Layout.Placed) => ({
  unmet: Array.map(placed.unmet, (r) => r._tag),
  problems: Array.map(placed.problems ?? [], (p) => `${p.code} ${p.at}`)
})
