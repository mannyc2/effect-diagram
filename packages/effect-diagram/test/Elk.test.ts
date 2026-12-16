import { describe, expect, it } from "@effect/vitest"
import * as Elk from "effect-diagram/Elk"
import * as Layout from "effect-diagram/Layout"
import * as Solver from "effect-diagram/Solver"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"

const request: Solver.LayoutRequest = {
  kind: "layered",
  direction: "TB",
  nodes: [
    { id: "a", width: 100, height: 50, ports: [{ id: "out", side: "bottom" }] },
    { id: "g", width: 0, height: 0 },
    { id: "b", width: 60, height: 30, parent: "g", ports: [{ id: "in", side: "top" }] },
    { id: "c", width: 60, height: 30, parent: "g" }
  ],
  edges: [
    { id: "ab", from: "a", to: "b", fromPort: "out", toPort: "in", labelSize: { width: 20, height: 10 } },
    { id: "bc", from: "b", to: "c" }
  ],
  rules: [
    { _tag: "PortConstraint", node: "a", mode: "FIXED_SIDE" },
    { _tag: "Rank", nodes: ["b", "c"], relation: "same" }
  ]
}

const inside = (inner: Solver.PlacedNode | undefined, outer: Solver.PlacedNode | undefined): boolean =>
  inner !== undefined && outer !== undefined && inner.box.x >= outer.box.x - 0.5 &&
  inner.box.y >= outer.box.y - 0.5 &&
  inner.box.x + inner.box.width <= outer.box.x + outer.box.width + 0.5 &&
  inner.box.y + inner.box.height <= outer.box.y + outer.box.height + 0.5

const ids = (placed: Solver.Placed): ReadonlyArray<string> => Array.sort(Record.keys(placed.nodes), Order.String)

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
  it.effect("lays a compound graph out in the root's frame, ports on their sides", () =>
    Effect.gen(function*() {
      const placed = yield* Solver.solve(request)
      const a = placed.nodes["a"]
      const g = placed.nodes["g"]
      expect(inside(placed.nodes["b"], g)).toBe(true)
      expect(inside(placed.nodes["c"], g)).toBe(true)
      const out = a?.ports?.["out"]
      expect(out).toBeDefined()
      expect(Math.abs((out?.y ?? 0) - ((a?.box.y ?? 0) + (a?.box.height ?? 0)))).toBeLessThan(1)
      expect(placed.edges["ab"]?.points.length ?? 0).toBeGreaterThanOrEqual(2)
      expect(placed.edges["ab"]?.labelAt).toBeDefined()
      expect(placed.unhonored).toEqual(["Rank"])
      expect(placed.size.width).toBeGreaterThan(0)
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("behind a worker the host hands over", () =>
    Effect.gen(function*() {
      expect(ids(yield* Solver.solve(request))).toEqual(["a", "b", "c", "g"])
    }).pipe(Effect.provide(Layer.provide(Elk.layerElkWorker, Layer.succeed(Elk.ElkWorker, worker)))))

  it.effect("falls back to the built-in engines when ELK does not load", () =>
    Effect.gen(function*() {
      const solver = yield* Solver.Solver
      expect(solver.capabilities.honours.has("PortConstraint")).toBe(false)
      expect(ids(yield* Solver.solve({ ...request, rules: [] }))).toEqual(["a", "b", "c", "g"])
    }).pipe(
      Effect.provide(Layer.provide(Elk.layerSolver, missing).pipe(Layer.catchCause(() => Layout.layerBuiltins)))
    ))

  it.effect("the plan tries ELK, then the built-in engines", () =>
    Effect.gen(function*() {
      const placed = yield* Solver.solve(request).pipe(Effect.withExecutionPlan(Elk.planElkThenBuiltin))
      expect(placed.nodes["b"]).toBeDefined()
    }))

  it.effect("seeds from a previous placement, flat and compound", () =>
    Effect.gen(function*() {
      const flat: Solver.LayoutRequest = {
        ...request,
        nodes: Array.map(Array.filter(request.nodes, (n) => n.id !== "g"), ({ parent: _, ...n }) => n)
      }
      for (const r of [flat, request]) {
        const first = yield* Solver.solve(r)
        expect(ids(yield* Solver.solve({ ...r, previous: Option.some(first) }))).toEqual(ids(first))
      }
      expect((yield* Solver.Solver).capabilities.interactive).toBe(true)
    }).pipe(Effect.provide(Elk.layerElkOrBuiltin)))
})

/** A port's place from its node's top-left corner. */
const local = (placed: Solver.Placed, node: string, port: string) => {
  const n = placed.nodes[node]
  const p = n?.ports?.[port]
  return [(p?.x ?? NaN) - (n?.box.x ?? NaN), (p?.y ?? NaN) - (n?.box.y ?? NaN)]
}

const box = (id: string, extra: Partial<Solver.LayoutNode> = {}): Solver.LayoutNode => ({
  id,
  width: 80,
  height: 80,
  ...extra
})

describe("Elk's ports and parents", () => {
  it.effect("FIXED_ORDER keeps a side's ports in the order listed, left to right and top to bottom", () =>
    Effect.gen(function*() {
      for (const direction of ["TB", "LR"] as const) {
        const placed = yield* Solver.solve({
          kind: "layered",
          direction,
          nodes: [
            box("a", {
              ports: [{ id: "p1", side: "bottom" }, { id: "p2", side: "bottom" }, { id: "p3", side: "right" }, {
                id: "p4",
                side: "right"
              }]
            }),
            box("b", {
              ports: [{ id: "q1", side: "top" }, { id: "q2", side: "top" }, { id: "q3", side: "left" }, {
                id: "q4",
                side: "left"
              }]
            })
          ],
          edges: Array.map(["1", "2", "3", "4"], (k) => ({
            id: `e${k}`,
            from: "a",
            to: "b",
            fromPort: `p${k}`,
            toPort: `q${k}`
          })),
          rules: [{ _tag: "PortConstraint", node: "a", mode: "FIXED_ORDER" }, {
            _tag: "PortConstraint",
            node: "b",
            mode: "FIXED_ORDER"
          }]
        })
        // Two ports split an 80 px side in thirds: 80 / 3 and 160 / 3 along it, the first listed first.
        const third = 80 / 3
        const twoThirds = 160 / 3
        const near = (got: ReadonlyArray<number>, want: ReadonlyArray<number>) => {
          expect(got[0]).toBeCloseTo(want[0] ?? NaN, 6)
          expect(got[1]).toBeCloseTo(want[1] ?? NaN, 6)
        }
        near(local(placed, "a", "p1"), [third, 80])
        near(local(placed, "a", "p2"), [twoThirds, 80])
        near(local(placed, "a", "p3"), [80, third])
        near(local(placed, "a", "p4"), [80, twoThirds])
        near(local(placed, "b", "q1"), [third, 0])
        near(local(placed, "b", "q2"), [twoThirds, 0])
        near(local(placed, "b", "q3"), [0, third])
        near(local(placed, "b", "q4"), [0, twoThirds])
      }
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("FIXED_POS puts a port at its offset, and one without an offset at its side's middle", () =>
    Effect.gen(function*() {
      for (const mode of ["FIXED_POS", "FIXED_RATIO"] as const) {
        const placed = yield* Solver.solve({
          kind: "layered",
          nodes: [
            box("a", { height: 40, ports: [{ id: "s", side: "bottom", offset: 10 }, { id: "m", side: "left" }] }),
            box("b", { ports: [{ id: "t", side: "top" }, { id: "free" }] })
          ],
          edges: [{ id: "ab", from: "a", to: "b", fromPort: "s", toPort: "t" }],
          rules: [{ _tag: "PortConstraint", node: "a", mode }, { _tag: "PortConstraint", node: "b", mode }]
        })
        // a is 80 × 40: 10 along the bottom; the left side's middle at 40 / 2. b is 80 × 80: the top's middle at 40,
        // and a port with no side at the right side's middle, as the built-in solver places one.
        expect(local(placed, "a", "s")).toEqual([10, 40])
        expect(local(placed, "a", "m")).toEqual([0, 20])
        expect(local(placed, "b", "t")).toEqual([40, 0])
        expect(local(placed, "b", "free")).toEqual([80, 40])
      }
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("a node whose parent is absent is laid out at the root", () =>
    Effect.gen(function*() {
      const placed = yield* Solver.solve({
        kind: "layered",
        nodes: [box("a"), box("b", { parent: "gone" }), box("c", { parent: "gone" })],
        edges: [{ id: "ab", from: "a", to: "b" }]
      })
      expect(ids(placed)).toEqual(["a", "b", "c"])
      expect(placed.edges["ab"]?.points.length ?? 0).toBeGreaterThanOrEqual(2)
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("a parent cycle fails as a Cycle naming its nodes, a node inside it or not", () =>
    Effect.gen(function*() {
      const cycle = yield* Effect.flip(Solver.solve({
        kind: "layered",
        nodes: [box("a"), box("b", { parent: "c" }), box("c", { parent: "b" }), box("d", { parent: "b" })],
        edges: []
      }))
      expect([cycle.reason, cycle.node, cycle.owners]).toEqual(["Cycle", "b", ["b", "c"]])
      const own = yield* Effect.flip(Solver.solve({ kind: "layered", nodes: [box("a", { parent: "a" })], edges: [] }))
      expect([own.reason, own.node, own.owners]).toEqual(["Cycle", "a", ["a"]])
    }).pipe(Effect.provide(Elk.layerElk)))
})
