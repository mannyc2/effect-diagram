import { describe, expect, it } from "@effect/vitest"
import * as Elk from "effect-diagram/Elk"
import * as Layout from "effect-diagram/Layout"
import * as Solver from "effect-diagram/Solver"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { box, end } from "./layout-graphs.ts"

const request: Solver.Request = {
  kind: "layered",
  spacing: { node: 32, rank: 48, edge: 16 },
  direction: "TB",
  nodes: [
    { id: "a", width: 100, height: 50 },
    { id: "b", width: 60, height: 30, group: "g" },
    { id: "c", width: 60, height: 30, group: "g" }
  ],
  edges: [
    { id: "ab", from: "a", to: "b", label: { width: 20, height: 10 } },
    { id: "bc", from: "b", to: "c" }
  ],
  groups: [{ id: "g", padding: 16, label: { width: 150, height: 14 } }],
  rules: [
    { _tag: "Port", lines: ["ab"], end: "from", side: "after" },
    { _tag: "Rank", targets: ["b", "c"], rank: "same" }
  ]
}

type Box = ReturnType<typeof box>
const inside = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5 &&
  inner.x + inner.width <= outer.x + outer.width + 0.5 &&
  inner.y + inner.height <= outer.y + outer.height + 0.5

const placedAll = (placed: Solver.Placed): boolean =>
  Array.every([...placed.x, ...placed.y, ...placed.groups], Number.isFinite)

/** elkjs's API over its in-thread worker, as a host would hand over a real one (the fake has no `terminate`). */
const worker = Elk.ElkWorker.of({
  connect: Effect.acquireRelease(
    Effect.map(
      Effect.promise(() => Promise.all([import("elkjs/lib/elk-api.js"), import("elkjs/lib/elk-worker.min.js")])),
      ([api, fake]) =>
        new api.default({ workerFactory: (url) => Object.assign(new fake.Worker(url), { terminate: () => undefined }) })
    ),
    (elk) => Effect.sync(() => elk.terminateWorker())
  )
})

const missing = Layer.effect(
  Elk.Elk,
  Effect.fail(new Solver.LayoutError({ reason: "SolverFailed", node: "elk", dimensions: [], owners: [], detail: "x" }))
)

describe("Elk", () => {
  it.effect("lays a compound graph out in the root's frame, ports on their sides, a caption's room in its group", () =>
    Effect.gen(function*() {
      const placed = yield* Solver.solve(request)
      const a = box(request, placed, "a")
      const g = box(request, placed, "g")
      const b = box(request, placed, "b")
      expect(inside(b, g)).toBe(true)
      expect(inside(box(request, placed, "c"), g)).toBe(true)
      // The caption, 150 by 14 with 4 px under it, is inside the padding of 16 on every side, above what the group holds.
      expect(g.width).toBeGreaterThanOrEqual(150 + 2 * 16)
      expect(b.y - g.y).toBeGreaterThanOrEqual(16 + 14 + 4)
      expect(Math.abs(end(placed, request, "ab")[1] - (a.y + a.height))).toBeLessThan(1)
      expect(placed.routes[0]?.length ?? 0).toBeGreaterThanOrEqual(8)
      expect(placed.labels?.[0]).toBeGreaterThan(0)
      expect(Array.map(placed.problems ?? [], (p) => [p.code, p.at])).toEqual([["unhonored", "/layout/rules/1"]])
      expect(placed.width).toBeGreaterThan(0)
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("says a rule of the author's that it does not keep, and none that a type or the library wrote", () =>
    Effect.gen(function*() {
      const ranked = (pointer?: string): Layout.Asked => ({ _tag: "Rank", targets: ["b", "c"], rank: "same", pointer })
      const rules = [ranked(Layout.RULES), ranked(Layout.OWN), ranked()]
      const { problems = [] } = yield* Solver.solve({ ...request, rules })
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["unhonored", "/layout/rules/2"]])
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("says a line it cannot draw as long as it is asked", () =>
    Effect.gen(function*() {
      const long = { ...request, rules: [], edges: [{ id: "lines/ab", from: "a", to: "b", minlen: 3 }] }
      const { problems = [] } = yield* Solver.solve(long)
      expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["unhonored", "/lines/ab"]])
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("behind a worker the host hands over", () =>
    Effect.gen(function*() {
      expect(placedAll(yield* Solver.solve(request))).toBe(true)
    }).pipe(Effect.provide(Layer.provide(Elk.layerElkWorker, Layer.succeed(Elk.ElkWorker, worker)))))

  it.effect("falls back to the built-in engines when ELK does not load", () =>
    Effect.gen(function*() {
      const solver = yield* Solver.Solver
      expect(solver.capabilities.honours.has("Port")).toBe(false)
      expect(placedAll(yield* Solver.solve({ ...request, rules: [] }))).toBe(true)
    }).pipe(
      Effect.provide(Layer.provide(Elk.layerSolver, missing).pipe(Layer.catchCause(() => Layout.layerBuiltins)))
    ))

  it.effect("the plan tries ELK, then the built-in engines", () =>
    Effect.gen(function*() {
      const placed = yield* Solver.solve(request).pipe(Effect.withExecutionPlan(Elk.planElkThenBuiltin))
      expect(placedAll(placed)).toBe(true)
    }))

  it.effect("seeds from a previous placement, flat and compound", () =>
    Effect.gen(function*() {
      const flat: Solver.Request = {
        ...request,
        nodes: Array.map(request.nodes, ({ group: _, ...n }) => n),
        groups: []
      }
      for (const r of [flat, request]) {
        const first = yield* Solver.solve(r)
        const previous = new Map(Array.map(r.nodes, (n, i) => [n.id, { x: first.x[i] ?? 0, y: first.y[i] ?? 0 }]))
        expect(placedAll(yield* Solver.solve({ ...r, previous }))).toBe(true)
      }
      expect((yield* Solver.Solver).capabilities.interactive).toBe(true)
    }).pipe(Effect.provide(Elk.layerElkOrBuiltin)))
})

const square = (id: string, group?: string) => ({
  id,
  width: 80,
  height: 80,
  ...(group === undefined ? {} : { group })
})

/** A request of squares and lines, with rules. */
const asking = (
  direction: Layout.Direction,
  nodes: Solver.Request["nodes"],
  edges: Solver.Request["edges"],
  rules: ReadonlyArray<Layout.Asked>
): Solver.Request => ({
  kind: "layered",
  spacing: { node: 32, rank: 48, edge: 16 },
  direction,
  nodes,
  edges,
  groups: [],
  rules
})

/** Where a line meets one of its nodes, from the node's top-left corner. */
const local = (request: Solver.Request, placed: Solver.Placed, line: string, node: string, last = false) => {
  const [x, y] = end(placed, request, line, last)
  const at = box(request, placed, node)
  return [x - at.x, y - at.y]
}

describe("Elk's ports and groups", () => {
  it.effect("brings the lines that share a port to one place, on the side it likes when the port is free", () =>
    Effect.gen(function*() {
      const nodes = [square("a"), square("b"), square("c")]
      const edges = [{ id: "ab", from: "a", to: "b" }, { id: "ac", from: "a", to: "c" }]
      const starts = (rules: ReadonlyArray<Layout.Asked>) => {
        const asked = asking("TB", nodes, edges, rules)
        return Effect.map(Solver.solve(asked), (placed) => {
          expect([placed.unmet, placed.problems]).toEqual([[], []])
          return [local(asked, placed, "ab", "a"), local(asked, placed, "ac", "a")] as const
        })
      }
      const port = { _tag: "Port", lines: ["ab", "ac"], end: "from", side: "left", port: "out" } as const
      // Free, below, where both lines go; not free, on the left; and with no port, each line in a place of its own.
      const [free, too] = yield* starts([{ ...port, free: true }])
      expect(free).toEqual(too)
      expect(free[1]).toBeCloseTo(80, 6)
      const [left, same] = yield* starts([port])
      expect(left).toEqual(same)
      expect(left[0]).toBeCloseTo(0, 6)
      const [own, other] = yield* starts([])
      expect(own).not.toEqual(other)
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("keeps a side's lines in the order asked, left to right and top to bottom", () =>
    Effect.gen(function*() {
      const port = (line: string, end: "from" | "to", side: Layout.Side, order: number): Layout.Asked => ({
        _tag: "Port",
        lines: [line],
        end,
        side,
        order
      })
      for (const direction of ["TB", "LR"] as const) {
        const request = asking(
          direction,
          [square("a"), square("b")],
          Array.map(["e1", "e2", "e3", "e4"], (id) => ({ id, from: "a", to: "b" })),
          [
            port("e1", "from", "bottom", 0),
            port("e2", "from", "bottom", 1),
            port("e3", "from", "right", 0),
            port("e4", "from", "right", 1),
            port("e1", "to", "top", 0),
            port("e2", "to", "top", 1),
            port("e3", "to", "left", 0),
            port("e4", "to", "left", 1)
          ]
        )
        const placed = yield* Solver.solve(request)
        // Two ports split an 80 px side in thirds: 80 / 3 and 160 / 3 along it, the first in order first.
        const third = 80 / 3
        const twoThirds = 160 / 3
        const near = (got: ReadonlyArray<number>, want: ReadonlyArray<number>) => {
          expect(got[0]).toBeCloseTo(want[0] ?? NaN, 6)
          expect(got[1]).toBeCloseTo(want[1] ?? NaN, 6)
        }
        near(local(request, placed, "e1", "a"), [third, 80])
        near(local(request, placed, "e2", "a"), [twoThirds, 80])
        near(local(request, placed, "e3", "a"), [80, third])
        near(local(request, placed, "e4", "a"), [80, twoThirds])
        near(local(request, placed, "e1", "b", true), [third, 0])
        near(local(request, placed, "e2", "b", true), [twoThirds, 0])
        near(local(request, placed, "e3", "b", true), [0, third])
        near(local(request, placed, "e4", "b", true), [0, twoThirds])
      }
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("puts a line's end at its offset, and one with none on that node at its side's middle", () =>
    Effect.gen(function*() {
      const request = asking(
        "TB",
        [{ id: "a", width: 80, height: 40 }, square("b"), square("c")],
        [{ id: "ab", from: "a", to: "b" }, { id: "ac", from: "a", to: "c" }],
        [
          { _tag: "Port", lines: ["ab"], end: "from", side: "bottom", offset: 10 },
          { _tag: "Port", lines: ["ac"], end: "from", side: "left" }
        ]
      )
      const placed = yield* Solver.solve(request)
      // a is 80 × 40: 10 along the bottom; the left side's middle at 40 / 2.
      expect(local(request, placed, "ab", "a")).toEqual([10, 40])
      expect(local(request, placed, "ac", "a")).toEqual([0, 20])
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("brings lines that name one port to one point, and lines that name none to points of their own", () =>
    Effect.gen(function*() {
      const lines = [{ id: "ab", from: "a", to: "b" }, { id: "ac", from: "a", to: "c" }]
      const meet = (port?: string) =>
        Effect.gen(function*() {
          const request = asking("TB", [square("a"), square("b"), square("c")], lines, [
            { _tag: "Port", lines: ["ab", "ac"], end: "from", side: "bottom", ...(port === undefined ? {} : { port }) }
          ])
          const placed = yield* Solver.solve(request)
          return [local(request, placed, "ab", "a"), local(request, placed, "ac", "a")] as const
        })
      const [ab, ac] = yield* meet("out")
      expect(ab).toEqual(ac)
      const [own, other] = yield* meet()
      expect(own).not.toEqual(other)
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("a node whose group is absent is laid out at the root", () =>
    Effect.gen(function*() {
      const edges = [{ id: "ab", from: "a", to: "b" }]
      const placed = yield* Solver.solve(
        asking("TB", [square("a"), square("b", "gone"), square("c", "gone")], edges, [])
      )
      expect(placedAll(placed)).toBe(true)
      expect(placed.routes[0]?.length ?? 0).toBeGreaterThanOrEqual(8)
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("groups inside one another fail as a Cycle naming them", () =>
    Effect.gen(function*() {
      const grouped = (groups: Solver.Request["groups"]) => ({ ...asking("TB", [square("a", "b")], [], []), groups })
      const cycle = yield* Effect.flip(Solver.solve(grouped([
        { id: "b", parent: "c", padding: 16 },
        { id: "c", parent: "b", padding: 16 },
        { id: "d", parent: "b", padding: 16 }
      ])))
      expect([cycle.reason, cycle.node, cycle.owners]).toEqual(["Cycle", "b", ["b", "c"]])
      const own = yield* Effect.flip(Solver.solve(grouped([{ id: "b", parent: "b", padding: 16 }])))
      expect([own.reason, own.node, own.owners]).toEqual(["Cycle", "b", ["b"]])
    }).pipe(Effect.provide(Elk.layerElk)))
})

/** ELK as a solver over an answer written by hand, each graph it is handed kept in `told`. */
const answering = (answer: unknown, told: Array<unknown> = []): Layer.Layer<Solver.Solver> =>
  Layer.provide(
    Elk.layerSolver,
    Layer.succeed(
      Elk.Elk,
      Elk.Elk.of({
        layout: (graph) => {
          told.push(graph)
          return Promise.resolve(answer)
        }
      })
    )
  )

describe("Elk's labels, room between lines, and lines to a group", () => {
  it.effect("gives a line's label room between its parts, and no place where the algorithm finds it none", () =>
    Effect.gen(function*() {
      const label = { width: 40, height: 14 }
      const flow = asking(
        "TB",
        [square("r"), square("a"), square("b")],
        [{ id: "ra", from: "r", to: "a", label }, { id: "rb", from: "r", to: "b", label }],
        []
      )
      const placed = yield* Solver.solve(flow)
      const r = box(flow, placed, "r")
      for (const [middle, to] of [[placed.labels?.[1], "a"], [placed.labels?.[3], "b"]] as const) {
        // 14 px high, so 7 over its middle and 7 under: past r, and before the part its line goes to.
        expect((middle ?? NaN) - 7).toBeGreaterThanOrEqual(r.y + r.height)
        expect((middle ?? NaN) + 7).toBeLessThanOrEqual(box(flow, placed, to).y)
      }
      // ELK's tree, radial and packing algorithms place no label: a label given no place is drawn on its line.
      for (const kind of ["tree", "radial", "grid"]) {
        const { labels = [] } = yield* Solver.solve({ ...flow, kind })
        expect([...labels]).toEqual([NaN, NaN, NaN, NaN])
      }
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("gives an empty group the size its caption and padding ask, whichever way the drawing runs", () =>
    Effect.gen(function*() {
      for (const direction of ["TB", "LR"] as const) {
        const { groups } = yield* Solver.solve({
          ...asking(direction, [square("a")], [], []),
          groups: [{ id: "g", padding: 16, label: { width: 150, height: 14 } }]
        })
        // 150 and 16 on either side; 16, the caption's 14 with 4 under it, 24 for what it would hold, and 16.
        expect([groups[2], groups[3]]).toEqual([182, 74])
      }
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("is asked to keep the lines apart as the spacing says, side by side and between two ranks", () => {
    const told: Array<unknown> = []
    return Effect.gen(function*() {
      yield* Solver.solve(asking("TB", [square("a")], [], []))
      expect(told).toMatchObject([{
        layoutOptions: {
          "elk.spacing.nodeNode": "32",
          "elk.layered.spacing.nodeNodeBetweenLayers": "48",
          "elk.spacing.edgeEdge": "16",
          "elk.layered.spacing.edgeEdgeBetweenLayers": "16"
        }
      }])
    }).pipe(Effect.provide(answering({ id: "~root" }, told)))
  })

  it.effect("draws a line to a group that ELK gave no way, between the two boxes", () =>
    Effect.gen(function*() {
      const request: Solver.Request = {
        ...asking("LR", [square("a"), square("b", "g")], [{ id: "ag", from: "a", to: "g" }], []),
        kind: "grid",
        groups: [{ id: "g", padding: 16 }]
      }
      const placed = yield* Solver.solve(request)
      // a, 80 by 80 at 0, 16, and g, 112 by 112 at 200, 0: from a's right middle to g's left middle.
      expect([end(placed, request, "ag"), end(placed, request, "ag", true)]).toEqual([[80, 56], [200, 56]])
    }).pipe(Effect.provide(answering({
      id: "~root",
      width: 312,
      height: 112,
      children: [
        { id: "a", x: 0, y: 16, width: 80, height: 80 },
        {
          id: "g",
          x: 200,
          y: 0,
          width: 112,
          height: 112,
          children: [{ id: "b", x: 216, y: 16, width: 80, height: 80 }]
        }
      ]
    }))))

  it.effect("keeps the side a line is to leave by, or says that it does not, as in a tree, which takes no sides", () =>
    Effect.gen(function*() {
      const port: Layout.Asked = { _tag: "Port", lines: ["ab"], end: "from", side: "left" }
      const flat = asking("TB", [square("a"), square("b")], [{ id: "ab", from: "a", to: "b" }], [port])
      for (const kind of ["layered", "grid", "radial"]) {
        const placed = yield* Solver.solve({ ...flat, kind })
        expect(local(flat, placed, "ab", "a")).toEqual([0, 40])
        expect(placed.problems).toEqual([])
      }
      // b is under a in a tree, and the line leaves a by its foot.
      const tree = yield* Solver.solve({ ...flat, kind: "tree" })
      expect(local(flat, tree, "ab", "a")).toEqual([40, 80])
      expect(Array.map(tree.problems ?? [], (p) => [p.code, p.at])).toEqual([["unhonored", "/layout/rules/0"]])
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("draws a line between a part and a group round it under an algorithm that takes none, to the near border", () =>
    Effect.gen(function*() {
      // a, 80 by 80, is alone in h, 8 px from each border of it, and h alone in g, 16 px from each: all four ways are as
      // long, and the one down is taken.
      const lines = [{ id: "ag", from: "a", to: "g" }, { id: "ha", from: "h", to: "a" }]
      const port: Layout.Asked = { _tag: "Port", lines: ["ag"], end: "to", side: "left" }
      const groups = [{ id: "g", padding: 16 }, { id: "h", parent: "g", padding: 8 }]
      for (const kind of ["tree", "grid", "radial", "stress"]) {
        const request: Solver.Request = { ...asking("TB", [square("a", "h")], lines, [port]), kind, groups }
        const placed = yield* Solver.solve(request)
        expect([local(request, placed, "ag", "a"), local(request, placed, "ag", "g", true)]).toEqual([[40, 80], [
          64,
          128
        ]])
        expect([local(request, placed, "ha", "h"), local(request, placed, "ha", "a", true)]).toEqual([[48, 96], [
          40,
          80
        ]])
        expect(Array.map(placed.problems ?? [], (p) => [p.code, p.at])).toEqual([["unhonored", "/layout/rules/0"]])
      }
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("makes the drawing as large as its groups reach, where ELK's tree gives it a smaller size", () =>
    Effect.gen(function*() {
      const nodes = [square("a"), square("b"), square("c", "g"), square("d", "g")]
      const edges = [{ id: "ab", from: "a", to: "b" }, { id: "ag", from: "a", to: "g" }]
      const placed = yield* Solver.solve({
        ...asking("TB", nodes, edges, []),
        kind: "tree",
        groups: [{ id: "g", padding: 16 }]
      })
      const [x = NaN, y = NaN, width = NaN, height = NaN] = placed.groups
      // The group holds two squares of 80 px one below the other, and its padding.
      expect(height).toBeGreaterThan(80 + 80 + 16 + 16)
      expect(placed.height).toBeGreaterThanOrEqual(y + height)
      expect(placed.width).toBeGreaterThanOrEqual(x + width)
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("brings a line with a port rule to a group all the same, and says the rule is not kept", () =>
    Effect.gen(function*() {
      const request: Solver.Request = {
        ...asking("TB", [square("a"), square("b", "g")], [{ id: "ag", from: "a", to: "g" }], [
          { _tag: "Port", lines: ["ag"], end: "to", side: "left" }
        ]),
        groups: [{ id: "g", padding: 16 }]
      }
      const placed = yield* Solver.solve(request)
      // Down from a into g, so through g's top, not its left side.
      expect(end(placed, request, "ag", true)[1]).toBeCloseTo(box(request, placed, "g").y, 6)
      expect(Array.map(placed.problems ?? [], (p) => [p.code, p.at])).toEqual([["unhonored", "/layout/rules/0"]])
    }).pipe(Effect.provide(Elk.layerElk)))
})
