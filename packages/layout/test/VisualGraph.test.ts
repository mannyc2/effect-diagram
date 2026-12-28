/**
 * A graph inside a visual (`Layout.visualGraph`), held on a stand-in for the solver: what it is asked, and where the
 * nodes, the lines, the labels and the ports are put by its answer. And items on tracks (`Layout.visualTrack`).
 */
import * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Visual from "@effect-diagram/scene/Visual"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { isPath, isRect } from "./fixtures.ts"
import { NONE, tidy } from "./placing.ts"
import { box, compile, prepare } from "./visuals.ts"

type Options = Parameters<typeof Layout.visualGraph>[0]

/** The middles of a, 60 by 30 at 0, 0, and of b, 100 by 60 at 200, 0. */
const PLACES = { x: Float64Array.of(30, 250), y: Float64Array.of(15, 30) }

/** A solver that answers with a placement in a frame of 300 by 60, each request kept in `asked`. */
const answering = (answer: Partial<Layout.Placed> = {}, asked: Array<Solver.Request> = []) =>
  Layer.succeed(
    Solver.Solver,
    Solver.Solver.of({
      capabilities: { honours: new Set(["Port", "Rank"]), interactive: false, incremental: false, deterministic: true },
      solve: (request) => {
        asked.push(request)
        return Effect.succeed({ width: 300, height: 60, ...PLACES, routes: [], groups: NONE, unmet: [], ...answer })
      }
    })
  )

const a = { id: "a", visual: box("a", 60, 30) }
const b = { id: "b", visual: box("b", 100, 60) }
const ab = { id: "ab", from: "a", to: "b" }

/** a, b and the line between them, but for what `more` says. */
const graph = (more: Partial<Options> = {}): Visual.Visual =>
  Layout.visualGraph({ key: "graph", version: 1, nodes: [a, b], edges: [ab], ...more })

/** From a's right side to b's left, straight, 30 px up on the way. */
const LINE = Float64Array.of(60, 30, 100, 20, 160, 10, 200, 0)

describe("what a graph in a visual asks of its solver", () => {
  const asked = (more: Partial<Options>) =>
    Effect.gen(function*() {
      const requests: Array<Solver.Request> = []
      yield* compile(graph(more)).pipe(Effect.provide(answering({ routes: Array.replicate(LINE, 3) }, requests)))
      return requests
    })

  it.effect("is one graph of its nodes as they measure, downwards, in the spacing of a visual", () =>
    Effect.gen(function*() {
      expect(yield* asked({})).toEqual([{
        kind: "layered",
        spacing: { node: 32, rank: 48, edge: 16 },
        direction: "TB",
        nodes: [{ id: "a", width: 60, height: 30 }, { id: "b", width: 100, height: 60 }],
        edges: [{ id: "ab", from: "a", to: "b" }],
        groups: [],
        rules: []
      }])
    }))

  it.effect("has the direction asked for, and each label as it measures", () =>
    Effect.gen(function*() {
      // Four letters of 8 px, 16 px high; and a visual of its own.
      const edges = [{ ...ab, label: "next" }, { id: "ba", from: "b", to: "a", label: box("word", 20, 10) }]
      const [request] = yield* asked({ direction: "RL", edges })
      expect(request?.direction).toBe("RL")
      expect(Array.map(request?.edges ?? [], (e) => [e.id, e.label])).toEqual([
        ["ab", { width: 32, height: 16 }],
        ["ba", { width: 20, height: 10 }]
      ])
    }))

  it.effect("has a rule for each end of a line at a port, the graph's own rules after them", () =>
    Effect.gen(function*() {
      const rank: Layout.Rule = { _tag: "Rank", targets: ["a"], rank: "first" }
      const [request] = yield* asked({
        nodes: [
          { ...a, ports: [{ id: "out", side: "right", order: 2, offset: 10 }, { id: "spare", side: "top" }] },
          // With no side the solver may bring its lines to any.
          { ...b, ports: [{ id: "any", order: 1 }] }
        ],
        edges: [
          { ...ab, fromPort: "out", toPort: "any" },
          { id: "ba", from: "b", to: "a", fromPort: "any" },
          // A port that its node doesn't have asks for nothing.
          { id: "aa", from: "a", to: "a", fromPort: "any", toPort: "in" }
        ],
        rules: [rank]
      })
      const out = { _tag: "Port", port: "a.out", free: false, side: "right", order: 2, offset: 10 }
      const any = { _tag: "Port", port: "b.any", free: true, side: "right", order: 1 }
      expect(request?.rules).toEqual([
        { ...out, lines: ["ab"], end: "from" },
        { ...any, lines: ["ab"], end: "to" },
        { ...any, lines: ["ba"], end: "from" },
        rank
      ])
    }))

  it.effect("is asked of the engine it names, and not of the solver in context", () =>
    Effect.gen(function*() {
      const got: Array<Layout.Spacing> = []
      const engine: Layout.Engine = {
        name: "mine",
        honors: [],
        run: (given, spacing) => {
          got.push(spacing)
          return Layout.grid.run(given, spacing)
        }
      }
      expect(yield* asked({ engine })).toEqual([])
      expect(got).toEqual([{ node: 32, rank: 48, edge: 16 }])
    }))
})

describe("a graph in a visual as its solver places it", () => {
  /** The boxes that are drawn, by their ids. */
  const boxes = (scene: Scene.Scene) => Array.map(Array.filter(scene.marks, isRect), ({ id, x, y }) => [id, x, y])

  it.effect("draws a line through the ends of its curves, and none for a line with no way", () =>
    Effect.gen(function*() {
      const bent = Float64Array.of(
        60,
        15,
        70,
        15,
        90,
        15,
        100,
        15,
        110,
        25,
        120,
        35,
        130,
        45,
        150,
        45,
        180,
        45,
        200,
        45
      )
      const edges = [ab, { ...ab, id: "none" }, { ...ab, id: "straight" }]
      const scene = yield* compile(graph({ edges })).pipe(Effect.provide(answering({ routes: [bent, NONE, LINE] })))
      const drawn = Array.filter(scene.marks, isPath)
      expect(Array.map(drawn, (m) => String.split(m.id, "/").at(-1))).toEqual(["ab", "straight"])
      expect(Array.map(drawn, (m) => m.outline)).toEqual([
        Scene.polyline([{ x: 60, y: 15 }, { x: 100, y: 15 }, { x: 130, y: 45 }, { x: 200, y: 45 }]),
        Scene.polyline([{ x: 60, y: 30 }, { x: 200, y: 0 }])
      ])
    }))

  it.effect("puts the middle of each label where the solver does, else in the middle of its line", () =>
    Effect.gen(function*() {
      const edges = [{ ...ab, label: box("on", 20, 10) }, { id: "ba", from: "b", to: "a", label: box("own", 20, 10) }]
      const labels = Float64Array.of(NaN, NaN, 120, 50)
      const scene = yield* compile(graph({ edges })).pipe(Effect.provide(answering({ routes: [LINE, LINE], labels })))
      // Half way along the line is 130, 15.
      expect(boxes(scene)).toEqual([["a", 0, 0], ["b", 200, 0], ["on", 120, 10], ["own", 110, 45]])
    }))

  it.effect("moves everything by what the solver keeps past the top and the left", () =>
    Effect.gen(function*() {
      const nodes = [a, { ...b, ports: [{ id: "in" }, { id: "spare", side: "left" as const, offset: 50 }] }]
      const edges = [
        { ...ab, toPort: "in", label: box("own", 20, 10) },
        { id: "ba", from: "b", to: "a", label: box("on", 20, 10) }
      ]
      const solver = answering({
        routes: [LINE, LINE],
        labels: Float64Array.of(120, 50, NaN, NaN),
        origin: { x: -40, y: -10 }
      })
      const scene = yield* compile(graph({ nodes, edges })).pipe(Effect.provide(solver))
      expect([scene.width, scene.height]).toEqual([340, 70])
      expect(boxes(scene)).toEqual([["a", 40, 10], ["b", 240, 10], ["own", 150, 55], ["on", 160, 20]])
      expect(Array.map(Array.filter(scene.marks, isPath), (m) => m.outline)).toEqual(
        Array.replicate(Scene.polyline([{ x: 100, y: 40 }, { x: 240, y: 10 }]), 2)
      )
      const prepared = yield* prepare(graph({ nodes, edges })).pipe(Effect.provide(solver))
      expect(Array.map(["b.in", "b.spare"], (port) => Option.getOrUndefined(prepared.boxOf(port)))).toEqual([
        { x: 240, y: 10, width: 0, height: 0 },
        { x: 240, y: 60, width: 0, height: 0 }
      ])
    }))

  it.effect("draws a graph of nothing as nothing", () =>
    Effect.gen(function*() {
      const scene = yield* compile(graph({ nodes: [], edges: [], engine: Layout.layered }))
      expect([scene.marks.length, scene.width, scene.height]).toEqual([0, 0, 0])
    }))
})

describe("a port of a node in a visual", () => {
  type Port = NonNullable<Options["nodes"][number]["ports"]>[number]

  /** Where b's ports are, when these lines are drawn so. b is from 200, 0 to 300, 60. */
  const portsOf = (ports: ReadonlyArray<Port>, more: Partial<Options> = {}, routes: ReadonlyArray<Float64Array> = []) =>
    Effect.gen(function*() {
      const prepared = yield* prepare(graph({ nodes: [a, { ...b, ports }], ...more })).pipe(
        Effect.provide(answering({ routes }))
      )
      return Array.map(ports, ({ id }) => {
        const { x, y } = Option.getOrThrow(prepared.boxOf(`b.${id}`))
        return [tidy(x), tidy(y)]
      })
    })

  it.effect("is where its first line meets the node, at the end that is there", () =>
    Effect.gen(function*() {
      const lines = {
        edges: [
          { ...ab, toPort: "in" },
          { id: "ba", from: "b", to: "a", fromPort: "out" },
          { ...ab, id: "more", toPort: "in" }
        ]
      }
      const way = (x1: number, y1: number, x2: number, y2: number) => Float64Array.of(x1, y1, x1, y1, x2, y2, x2, y2)
      const routes = [way(60, 15, 200, 20), way(220, 60, 30, 30), way(60, 15, 200, 50)]
      expect(yield* portsOf([{ id: "in", side: "left" }, { id: "out", side: "bottom" }], lines, routes)).toEqual([
        [200, 20],
        [220, 60]
      ])
    }))

  it.effect("is where a line that returns to its node leaves it", () =>
    Effect.gen(function*() {
      const edges = [{ id: "bb", from: "b", to: "b", fromPort: "p", toPort: "p" }]
      const loop = Float64Array.of(300, 20, 340, 20, 340, 40, 300, 40)
      expect(yield* portsOf([{ id: "p", side: "right" }], { edges }, [loop])).toEqual([[300, 20]])
    }))

  it.effect("is on its side when its line has no way", () =>
    Effect.gen(function*() {
      const edges = [{ ...ab, toPort: "in" }]
      expect(yield* portsOf([{ id: "in", side: "left" }], { edges })).toEqual([[200, 30]])
    }))

  const alone: ReadonlyArray<readonly [Port["side"], Layout.Direction, x: number, y: number]> = [
    ["top", "LR", 250, 0],
    ["right", "TB", 300, 30],
    ["bottom", "LR", 250, 60],
    ["left", "TB", 200, 30],
    ["before", "TB", 250, 0],
    ["after", "TB", 250, 60],
    ["start", "TB", 200, 30],
    ["end", "TB", 300, 30],
    ["after", "BT", 250, 0],
    ["after", "LR", 300, 30],
    ["start", "LR", 250, 0],
    ["end", "LR", 250, 60],
    ["after", "RL", 200, 30],
    [undefined, "TB", 300, 30]
  ]
  for (const [side, direction, x, y] of alone) {
    it.effect(`that no line uses is in the middle of its side: ${side ?? "none asked for"} in ${direction}`, () =>
      Effect.gen(function*() {
        const port = side === undefined ? { id: "p" } : { id: "p", side }
        expect(yield* portsOf([port], { direction })).toEqual([[x, y]])
      }))
  }

  it.effect("that no line uses is at its offset, from the top or the left", () =>
    Effect.gen(function*() {
      const ports = Array.map(["top", "right", "bottom", "left"] as const, (side) => ({ id: side, side, offset: 10 }))
      expect(yield* portsOf(ports)).toEqual([[210, 0], [300, 10], [210, 60], [200, 10]])
    }))

  it.effect("that no line uses shares its side with those on it by any name, and with no other node's", () =>
    Effect.gen(function*() {
      // Downwards, `after` is the bottom: two there, at thirds of its 100 px.
      const nodes = [{ ...a, ports: [{ id: "low", side: "bottom" as const }] }, b]
      const ports = [{ id: "p", side: "after" as const }, { id: "q", side: "bottom" as const }, {
        id: "r",
        side: "top" as const
      }]
      const prepared = yield* prepare(graph({ nodes: [nodes[0] ?? a, { ...b, ports }] })).pipe(
        Effect.provide(answering())
      )
      const at = (name: string) => {
        const { x, y } = Option.getOrThrow(prepared.boxOf(name))
        return [Math.round(x), Math.round(y)]
      }
      expect(Array.map(["b.p", "b.q", "b.r", "a.low"], at)).toEqual([[233, 60], [267, 60], [250, 0], [30, 30]])
    }))

  // b's left side is 60 px long, and a line meets it at 20, so 40 px are left under it.
  const met = (y: number, x = 200) => Float64Array.of(60, 15, 60, 15, x, y, x, y)
  const shared: ReadonlyArray<
    readonly [name: string, ports: ReadonlyArray<Port>, line: Float64Array, at: ReadonlyArray<ReadonlyArray<number>>]
  > = [
    ["after one that a line uses", [{ id: "in", side: "left" }, { id: "p", side: "left" }], met(20), [
      [200, 20],
      [200, 40]
    ]],
    ["before it", [{ id: "p", side: "left" }, { id: "in", side: "left" }], met(20), [[200, 10], [200, 20]]],
    ["beside one with no side of its own", [{ id: "in" }, { id: "p", side: "left" }], met(20), [[200, 20], [200, 40]]],
    [
      "not beside one whose line goes to another side",
      [{ id: "in", side: "left" }, { id: "p", side: "left" }],
      met(
        40,
        300
      ),
      [[300, 40], [200, 30]]
    ],
    [
      "by their orders, those with none last",
      [{ id: "p", side: "left" }, { id: "in", side: "left", order: 1 }, { id: "q", side: "left", order: 0 }],
      met(20),
      [[200, 40], [200, 20], [200, 10]]
    ],
    [
      "between one that a line uses and one with an offset",
      [{ id: "in", side: "left" }, { id: "p", side: "left" }, { id: "q", side: "left" }, {
        id: "r",
        side: "left",
        offset: 50
      }],
      met(20),
      [[200, 20], [200, 30], [200, 40], [200, 50]]
    ]
  ]
  for (const [name, ports, line, at] of shared) {
    it.effect(`that no line uses is spread along what is left of its side, ${name}`, () =>
      Effect.gen(function*() {
        expect(yield* portsOf(ports, { edges: [{ ...ab, toPort: "in" }] }, [line])).toEqual(at)
      }))
  }
})

describe("Layout.visualTrack", () => {
  const items = [
    { id: "p", visual: box("p", 40, 20), x: { on: "one" }, y: { on: "row" } },
    { id: "q", visual: box("q", 30, 50), x: { on: "two" }, y: { on: "row" } }
  ]
  const track = (rules?: ReadonlyArray<Layout.Rule>) =>
    Layout.visualTrack({
      key: "graph",
      version: 1,
      tracks: { x: ["one", "two"], y: ["row"], gap: { x: 20, y: 0 } },
      items,
      rules
    })
  const drawn = (visual: Visual.Visual) =>
    Effect.map(compile(visual), (scene) => ({
      size: [scene.width, scene.height],
      at: Array.map(Array.filter(scene.marks, isRect), ({ id, x, y }) => [id, x, y])
    }))

  it.effect("puts each item on its lines, by its measured size", () =>
    Effect.gen(function*() {
      // Both in the middle of a row 50 px high: p from 0 to 40, and q 20 px on.
      expect(yield* drawn(track())).toEqual({ size: [90, 50], at: [["p", 0, 15], ["q", 60, 0]] })
    }))

  it.effect("keeps the rules given", () =>
    Effect.gen(function*() {
      // q's line first, then p's: q from 0 to 30, and p from 50 to 90.
      const turned = track([{ _tag: "Order", targets: ["two", "one"] }])
      expect(yield* drawn(turned)).toEqual({ size: [90, 50], at: [["p", 50, 15], ["q", 0, 0]] })
    }))

  it("is another visual by another key or version, and no graph of the same key", () => {
    const nodes = Array.map(items, ({ id, visual }) => ({ id, visual }))
    const same = graph({ nodes, edges: [] })
    expect(Equal.equals(same, graph({ nodes, edges: [] }))).toBe(true)
    expect(Equal.equals(track(), track())).toBe(true)
    expect(Equal.equals(same, graph({ nodes, edges: [], version: 2 }))).toBe(false)
    expect(Equal.equals(same, graph({ nodes, edges: [], key: "other" }))).toBe(false)
    expect(Equal.equals(same, track())).toBe(false)
  })
})
