/**
 * The manual engine, a free chart's (`Layout.manual`): a node a pin holds stands where it is pinned, on each axis
 * pinned, and every other node, and a pinned node's free axis, keep the place the grid gives it with nothing pinned.
 * So pinning one node moves no other: a node a drag drops on a free chart is pinned there, and the rest stay where
 * the reader saw them.
 *
 * The grid, worked by hand on the fan a→b, b→c, a→d with b 100 px wide and the rest 60, each 30 tall, 24 px between
 * nodes and 48 between rows: four nodes, so two columns (the least whole number at or above four's root); each cell is
 * the widest node and 24 px across, 124, and the tallest and 48 px down, 78; a node's middle is half its own size in
 * from its cell's corner, the cells filled in the graph's order:
 *
 * | node | cell        | middle  |
 * |------|-------------|---------|
 * | a    | first row   | 30, 15  |
 * | b    | first row   | 174, 15 |
 * | c    | second row  | 30, 93  |
 * | d    | second row  | 154, 93 |
 *
 * - b pinned at 300, 260: b there, and a, c and d where the grid puts them.
 * - c pinned at x 300 alone: c at 300, 93, still on its row, and the rest where the grid puts them.
 * - a pinned at 500, 15 and d at 30, 400: b and c where the grid puts them.
 *
 * Then on one to nine nodes, each a size of its own: each node pinned on x, on y and on both, away from the grid,
 * moves no other node, and keeps the grid's place on an axis it is not pinned on. Every pin keeps its box inside the
 * engine's frame, as a free chart's moves do, and these nodes have no lines: whatever passes the frame's top or left
 * edge, a box or a line's detour, moves the whole drawing to start at zero, every engine's alike (the composer's).
 *
 * Shown failing on an engine that grids the nodes no pin holds among themselves, as the engine did before M2 (which
 * put that grid right of the pinned nodes besides), and on one that sizes the cells by those nodes alone.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Layout from "effect-diagram/Layout"
import type * as Problem from "effect-diagram/Problem"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import { at, fan, node, place } from "./layout-graphs.ts"

type Middle = readonly [number, number]
type ById = Record.ReadonlyRecord<string, Middle>

/** Each node's middle once placed, by id. */
type Middles = (graph: Layout.Graph) => Effect.Effect<ById, Problem.DiagramError>

const real: Middles = (graph) =>
  Effect.map(
    place(Layout.manual, graph),
    (placed) => Record.fromEntries(Array.map(graph.nodes, (n) => [n.id, at(graph, placed, n.id)] as const))
  )

/** The nodes a pin holds on both axes, and where. */
const held = (graph: Layout.Graph): ReadonlyMap<string, Middle> =>
  new Map(
    Array.flatMap(graph.rules, (r) =>
      r._tag === "Pin" && r.x !== undefined && r.y !== undefined ? [[r.part, [r.x, r.y] as const] as const] : [])
  )

/** Broken: the nodes no pin holds gridded among themselves, the others where they are pinned. */
const regridded: Middles = (graph) => {
  const pins = held(graph)
  const loose: Layout.Graph = {
    ...graph,
    nodes: Array.filter(graph.nodes, (n) => !pins.has(n.id)),
    edges: Array.filter(graph.edges, (e) => !pins.has(e.from) && !pins.has(e.to))
  }
  return Effect.map(real(loose), (middles) => ({ ...middles, ...Record.fromEntries([...pins]) }))
}

/** Broken: a node a pin holds counted as no size, so the cells are sized by the others alone. */
const unsized: Middles = (graph) => {
  const pins = held(graph)
  return real({ ...graph, nodes: Array.map(graph.nodes, (n) => (pins.has(n.id) ? { ...n, width: 0, height: 0 } : n)) })
}

/** The fan with b 100 px wide. */
const FAN: Layout.Graph = { ...fan, nodes: Array.map(fan.nodes, (n) => (n.id === "b" ? { ...n, width: 100 } : n)) }

const pinned = (...rules: ReadonlyArray<Layout.Rule>): Layout.Graph => ({ ...FAN, rules })

/** The answers, by hand: each graph's middles. */
const ANSWERS: ReadonlyArray<readonly [string, Layout.Graph, ById]> = [
  ["nothing pinned", FAN, { a: [30, 15], b: [174, 15], c: [30, 93], d: [154, 93] }],
  ["b pinned at 300, 260", pinned({ _tag: "Pin", part: "b", x: 300, y: 260 }), {
    a: [30, 15],
    b: [300, 260],
    c: [30, 93],
    d: [154, 93]
  }],
  ["c pinned at x 300", pinned({ _tag: "Pin", part: "c", x: 300 }), {
    a: [30, 15],
    b: [174, 15],
    c: [300, 93],
    d: [154, 93]
  }],
  ["a and d pinned", pinned({ _tag: "Pin", part: "a", x: 500, y: 15 }, { _tag: "Pin", part: "d", x: 30, y: 400 }), {
    a: [500, 15],
    b: [174, 15],
    c: [30, 93],
    d: [30, 400]
  }]
]

const WANT = Array.map(ANSWERS, ([name, , want]) => [name, want] as const)

/** Each graph's name and middles. */
const table = (middles: Middles) =>
  Effect.forEach(ANSWERS, ([name, graph]) => Effect.map(middles(graph), (got) => [name, got] as const), {
    concurrency: 1
  })

/** `n` nodes, each a size of its own, and no lines. */
const sized = (n: number): Layout.Graph => ({
  direction: "TB",
  nodes: Array.makeBy(n, (i) => ({ ...node(`n${i}`), width: 20 + ((i * 37) % 90), height: 10 + ((i * 23) % 50) })),
  edges: [],
  groups: [],
  rules: []
})

/** Each pin on each node, away from the grid and inside the frame: x alone, y alone, both. */
const PINS = [{ x: 700 }, { y: 999 }, { x: 640, y: 515 }] as const

/**
 * Over one to nine nodes, each node pinned each way: the moves of other nodes, and of the pinned node's free
 * axis, from the grid's places, and how many pins were tried.
 */
const pinsMoveNothing = (middles: Middles) =>
  Effect.gen(function*() {
    const moved: Array<string> = []
    let tried = 0
    for (const n of Array.range(1, 9)) {
      const graph = sized(n)
      const grid = yield* middles(graph)
      for (const target of graph.nodes) {
        for (const pin of PINS) {
          const got = yield* middles({ ...graph, rules: [{ _tag: "Pin", part: target.id, ...pin }] })
          tried += 1
          for (const other of graph.nodes) {
            const [was, now] = [grid[other.id] ?? [NaN, NaN], got[other.id] ?? [NaN, NaN]]
            const mine = other.id === target.id
            const kept = [mine && "x" in pin ? pin.x : was[0], mine && "y" in pin ? pin.y : was[1]]
            if (now[0] !== kept[0] || now[1] !== kept[1]) moved.push(`${n} nodes, ${target.id} pinned: ${other.id}`)
          }
        }
      }
    }
    return { moved, tried }
  })

describe("the manual engine: pinning one node moves no other", () => {
  it.effect("the fan, nothing pinned, b pinned, c pinned on x, a and d pinned: each middle worked by hand", () =>
    Effect.gen(function*() {
      expect(yield* table(real)).toEqual(WANT)
      for (const broken of [regridded, unsized]) expect(yield* table(broken)).not.toEqual(WANT)
    }))

  it.effect("one to nine nodes of their own sizes, each node pinned on x, on y and on both", () =>
    Effect.gen(function*() {
      // 45 nodes, three pins each.
      expect(yield* pinsMoveNothing(real)).toEqual({ moved: [], tried: 135 })
      for (const broken of [regridded, unsized]) expect((yield* pinsMoveNothing(broken)).moved).not.toEqual([])
    }))
})
