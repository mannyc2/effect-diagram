import { describe, expect, it } from "@effect/vitest"
import * as Layout from "effect-diagram/Layout"
import * as Solver from "effect-diagram/Solver"
import * as Effect from "effect/Effect"

const request = (mode: "FREE" | "FIXED_SIDE" | "FIXED_POS"): Solver.LayoutRequest => ({
  kind: "layered",
  direction: "TB",
  nodes: [
    { id: "a", width: 80, height: 40, ports: [{ id: "out", side: "right" }, { id: "spare", side: "top", offset: 10 }] },
    { id: "b", width: 80, height: 40, ports: [{ id: "in", side: "left" }] }
  ],
  edges: [{ id: "ab", from: "a", to: "b", fromPort: "out", toPort: "in" }],
  rules: [{ _tag: "PortConstraint", node: "a", mode }, { _tag: "PortConstraint", node: "b", mode }]
})

describe("ports as anchors in a solver's placement", () => {
  it.effect("an engine that keeps Port sides honours PortConstraint, and each port sits on its side", () =>
    Effect.gen(function*() {
      const { honours } = (yield* Solver.Solver).capabilities
      expect(honours.has("PortConstraint")).toBe(true)
      const placed = yield* Solver.solve(request("FIXED_SIDE"))
      expect(placed.unhonored).toEqual([])
      const a = placed.nodes["a"]
      const b = placed.nodes["b"]
      expect(a?.ports?.["out"]?.x).toBeCloseTo((a?.box.x ?? 0) + (a?.box.width ?? 0), 6)
      expect(b?.ports?.["in"]?.x).toBeCloseTo(b?.box.x ?? 0, 6)
      // A port no line uses sits on its side at its offset.
      expect(a?.ports?.["spare"]).toEqual({ x: (a?.box.x ?? 0) + 10, y: a?.box.y ?? 0 })
    }).pipe(Effect.provide(Layout.layerEngine(Layout.layered))))

  it.effect("a line leaves where its port is and arrives where the other is", () =>
    Effect.gen(function*() {
      const placed = yield* Solver.solve(request("FIXED_SIDE"))
      const route = placed.edges["ab"]?.points ?? []
      expect(route[0]).toEqual(placed.nodes["a"]?.ports?.["out"])
      expect(route[route.length - 1]).toEqual(placed.nodes["b"]?.ports?.["in"])
    }).pipe(Effect.provide(Layout.layerEngine(Layout.layered))))

  it.effect("FREE ports are placed where the line meets the node, whatever side the engine chose", () =>
    Effect.gen(function*() {
      const placed = yield* Solver.solve(request("FREE"))
      const route = placed.edges["ab"]?.points ?? []
      expect(placed.nodes["a"]?.ports?.["out"]).toBeDefined()
      expect(placed.unhonored).toEqual([])
      expect(route.length).toBeGreaterThan(1)
    }).pipe(Effect.provide(Layout.layerEngine(Layout.layered))))

  it.effect("an engine that keeps no Port side reports PortConstraint unhonored", () =>
    Effect.gen(function*() {
      const placed = yield* Solver.solve({ ...request("FIXED_SIDE"), kind: "stress" })
      expect(placed.unhonored).toContain("PortConstraint")
    }).pipe(Effect.provide(Layout.layerEngine(Layout.stress))))

  it.effect("the engines keep a port's side, not its offset: a FIXED_POS end off its offset is PortConstraint unhonored", () =>
    Effect.gen(function*() {
      // Without offsets FIXED_POS asks only for sides, which the engine keeps.
      expect((yield* Solver.solve(request("FIXED_POS"))).unhonored).toEqual([])
      // `out` at 10 px down a's right side: the engine brings the line in where it routes it, not there.
      const base = request("FIXED_POS")
      const nodes = [{ ...base.nodes[0]!, ports: [{ id: "out", side: "right" as const, offset: 10 }] }, base.nodes[1]!]
      const placed = yield* Solver.solve({ ...base, nodes })
      const a = placed.nodes["a"]?.box
      const out = placed.nodes["a"]?.ports?.["out"]
      expect(out?.y).not.toBeCloseTo((a?.y ?? 0) + 10, 6)
      expect(placed.unhonored).toEqual(["PortConstraint"])
    }).pipe(Effect.provide(Layout.layerEngine(Layout.layered))))

  it.effect("a parent cycle fails as a Cycle naming its nodes, where it was drawn as nested groups", () =>
    Effect.gen(function*() {
      const box = (id: string, parent?: string) => ({ id, width: 80, height: 40, parent })
      const cycle = yield* Effect.flip(Solver.solve({
        kind: "layered",
        nodes: [box("a"), box("b", "c"), box("c", "b"), box("d", "b")],
        edges: []
      }))
      // b's parent is c and c's is b: b is the first node in request order inside its own lineage.
      expect([cycle.reason, cycle.node, cycle.owners]).toEqual(["Cycle", "b", ["b", "c"]])
      const own = yield* Effect.flip(Solver.solve({ kind: "layered", nodes: [box("a", "a")], edges: [] }))
      expect([own.reason, own.node, own.owners]).toEqual(["Cycle", "a", ["a"]])
    }).pipe(Effect.provide(Layout.layerEngine(Layout.layered))))
})
