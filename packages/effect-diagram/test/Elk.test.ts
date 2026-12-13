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
      const [a, g] = [placed.nodes["a"], placed.nodes["g"]]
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
