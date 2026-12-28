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
 * - a pinned at 500, 0 and d at 0, 400, their boxes past the frame's top and left edges: b and c where the grid puts
 *   them. The engine keeps its frame, a pin's: what passes its edge moves nothing (the drawing's frame takes it).
 *
 * Then on one to nine nodes, each a size of its own, the first joined to the rest: each node pinned on x, on y and
 * on both, past the frame's edges and away from the grid, and onto the first node's place (where the line between
 * the two loops past the frame's top), moves no other node, and keeps the grid's place on an axis it is not pinned on.
 *
 * Shown failing on an engine that grids the nodes no pin holds among themselves, as the engine did before M2 (which
 * put that grid right of the pinned nodes besides); on one that sizes the cells by those nodes alone; and on one that
 * moves the drawing to start at zero when anything passes the top or left edge, as the composer does an engine's that
 * honours no `Pin`.
 *
 * Last, the smallest graphs, in this engine and the others: no part, one, a loop with odd lines, parts of no size.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import { at, fan, node, place } from "./fixtures.ts"
import { graph, middles as byName, overlapping, run } from "./smallGraphs.ts"

type Middle = readonly [number, number]
type ById = Record.ReadonlyRecord<string, Middle>

/** A pin among a graph's rules. */
const isPin = /*#__PURE__*/ Data.taggedEnum<Layout.Rule>().$is("Pin")

/** Each node's middle once placed, by id. */
type Middles = (graph: Layout.Graph) => Effect.Effect<ById, Effect.Error<ReturnType<Layout.Engine["run"]>>>

const middlesOf = (engine: Layout.Engine): Middles => (graph) =>
  Effect.map(
    place(engine, graph),
    (placed) => Record.fromEntries(Array.map(graph.nodes, (n) => [n.id, at(graph, placed, n.id)] as const))
  )

const real = middlesOf(Layout.manual)

/** The nodes a pin holds on both axes, and where. */
const held = (graph: Layout.Graph): ReadonlyMap<string, Middle> =>
  new Map(
    Array.flatMap(graph.rules, (r) =>
      isPin(r) && r.x !== undefined && r.y !== undefined ? [[r.part, [r.x, r.y] as const] as const] : [])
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

/** Broken: the manual engine as one that honours no `Pin`, whose drawing the composer moves to start at zero. */
const shifted = middlesOf(Layout.engine({
  ...(Layout.manual.level ?? Layout.manual),
  honors: Array.filter(Layout.manual.honors, (tag) => tag !== "Pin"),
  capabilities: undefined
}))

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
  ["a and d pinned", pinned({ _tag: "Pin", part: "a", x: 500, y: 0 }, { _tag: "Pin", part: "d", x: 0, y: 400 }), {
    a: [500, 0],
    b: [174, 15],
    c: [30, 93],
    d: [0, 400]
  }]
]

const WANT = Array.map(ANSWERS, ([name, , want]) => [name, want] as const)

/** Each graph's name and middles. */
const table = (middles: Middles) =>
  Effect.forEach(ANSWERS, ([name, graph]) => Effect.map(middles(graph), (got) => [name, got] as const), {
    concurrency: 1
  })

/** `n` nodes, each a size of its own, the first joined to the rest. */
const sized = (n: number): Layout.Graph => ({
  direction: "TB",
  nodes: Array.makeBy(n, (i) => ({ ...node(`n${i}`), width: 20 + ((i * 37) % 90), height: 10 + ((i * 23) % 50) })),
  edges: Array.makeBy(n - 1, (i) => ({ id: `e${i}`, from: "n0", to: `n${i + 1}` })),
  groups: [],
  rules: []
})

/** Each pin on each node: x alone past the left edge, y alone, both past the top, and onto the first node's place. */
const pinsFor = (grid: ById): ReadonlyArray<{ readonly x?: number; readonly y?: number }> => {
  const [x, y] = grid["n0"] ?? [NaN, NaN]
  return [{ x: -70 }, { y: 999 }, { x: 640, y: -15 }, { x, y }]
}

/** The nodes `got` places off where `grid` did, but for the axes `pin` holds `target` to. */
const movedFrom = (
  graph: Layout.Graph,
  grid: ById,
  got: ById,
  target: string,
  pin: { readonly x?: number; readonly y?: number }
): ReadonlyArray<string> =>
  Array.filterMap(graph.nodes, (other) => {
    const was = grid[other.id] ?? [NaN, NaN]
    const now = got[other.id] ?? [NaN, NaN]
    const mine = other.id === target
    const kept = [mine ? pin.x ?? was[0] : was[0], mine ? pin.y ?? was[1] : was[1]]
    return now[0] !== kept[0] || now[1] !== kept[1] ? Result.succeed(other.id) : Result.failVoid
  })

/**
 * Over one to nine nodes, each node pinned each way: the moves of other nodes, and of the pinned node's free axis,
 * from the grid's places, and how many pins were tried.
 */
const pinsMoveNothing = (middles: Middles) =>
  Effect.gen(function*() {
    const moved: Array<string> = []
    let tried = 0
    for (const n of Array.range(1, 9)) {
      const graph = sized(n)
      const grid = yield* middles(graph)
      for (const target of graph.nodes) {
        for (const pin of pinsFor(grid)) {
          const got = yield* middles({ ...graph, rules: [{ _tag: "Pin", part: target.id, ...pin }] })
          tried += 1
          for (const id of movedFrom(graph, grid, got, target.id, pin)) {
            moved.push(`${n} nodes, ${target.id} pinned: ${id}`)
          }
        }
      }
    }
    return { moved, tried }
  })

describe("two pins on one part, one for each axis", () => {
  it.effect("are one pin on both, for every engine that keeps pins", () =>
    Effect.gen(function*() {
      const x = { _tag: "Pin", part: "b", x: 300 } as const
      const y = { _tag: "Pin", part: "b", y: 260 } as const
      expect((yield* real(pinned(x, y)))["b"]).toEqual([300, 260])
      for (const engine of [Layout.manual, Layout.layered, Layout.stress]) {
        const middles = middlesOf(engine)
        const one = yield* middles(pinned({ _tag: "Pin", part: "b", x: 300, y: 260 }))
        expect(yield* middles(pinned(x, y))).toEqual(one)
        expect(yield* middles(pinned(y, x))).toEqual(one)
      }
      // Of two for one axis the later holds.
      expect((yield* real(pinned({ _tag: "Pin", part: "b", x: 10, y: 260 }, x)))["b"]).toEqual([300, 260])
    }))
})

describe("the manual engine: pinning one node moves no other", () => {
  it.effect("the fan, nothing pinned, b pinned, c pinned on x, a and d pinned: each middle worked by hand", () =>
    Effect.gen(function*() {
      expect(yield* table(real)).toEqual(WANT)
      for (const broken of [regridded, unsized, shifted]) expect(yield* table(broken)).not.toEqual(WANT)
    }))

  it.effect("one to nine nodes of their own sizes, each node pinned on x, on y, on both and onto the first", () =>
    Effect.gen(function*() {
      // 45 nodes, four pins each.
      expect(yield* pinsMoveNothing(real)).toEqual({ moved: [], tried: 180 })
      for (const broken of [regridded, unsized, shifted]) {
        expect((yield* pinsMoveNothing(broken)).moved).not.toEqual([])
      }
    }))
})

describe("the smallest graphs, in every engine", () => {
  const engines = [Layout.layered, Layout.grid, Layout.tree, Layout.radial, Layout.stress, Layout.rail, Layout.manual]
  for (const engine of engines) {
    it.effect(`${engine.name} places nothing as nothing, and a part alone at the start, with a size or without`, () =>
      Effect.gen(function*() {
        const seen = (parts: string, size: Middle) => {
          const small = graph("TB", parts, "", { sizes: { a: size } })
          return Effect.map(run(engine, small), (placed) => [byName(small, placed), placed.width, placed.height])
        }
        expect(yield* seen("", [0, 0])).toEqual([{}, 0, 0])
        expect(yield* seen("a", [60, 20])).toEqual([{ a: [30, 10] }, 60, 20])
        expect(yield* seen("a", [0, 0])).toEqual([{ a: [0, 0] }, 0, 0])
      }))

    it.effect(`${engine.name} lays a loop with odd lines out the same twice, no part over another, every line drawn`, () =>
      Effect.gen(function*() {
        // A line each way between a and b, one from c to itself, and d with no size and no line.
        for (const direction of ["TB", "BT", "LR", "RL"] as const) {
          const odd = graph(direction, "a b c d", "a>b b>a b>c c>a c>c", { sizes: { c: [40, 50], d: [0, 0] } })
          const placed = yield* run(engine, odd)
          expect(yield* run(engine, odd)).toEqual(placed)
          expect(overlapping(odd, placed)).toEqual([])
          expect(Array.map(placed.routes, (route) => route.length >= 8)).toEqual([true, true, true, true, true])
        }
      }))
  }

  for (const engine of [Layout.layered, Layout.grid, Layout.tree, Layout.stress, Layout.rail, Layout.manual]) {
    it.effect(`${engine.name} gives parts of no size a place, though no room is asked for between them`, () =>
      Effect.gen(function*() {
        const bare = graph("TB", "a b c", "a>b b>c c>a", { sizes: { a: [0, 0], b: [0, 0], c: [0, 0] } })
        const { height, routes, width, x, y } = yield* run(engine, bare, { node: 0, rank: 0, edge: 0 })
        const numbers = Array.flatMap([[width, height], x, y, ...routes], (some) => Array.fromIterable(some))
        // Not a number is not under a hundred either.
        expect(Array.filter(numbers, (n) => !(Math.abs(n) < 100))).toEqual([])
      }))
  }
})
