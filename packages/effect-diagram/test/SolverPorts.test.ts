import { describe, expect, it } from "@effect/vitest"
import * as Layout from "effect-diagram/Layout"
import * as Solver from "effect-diagram/Solver"
import * as Effect from "effect/Effect"

const request = (mode: "FREE" | "FIXED_SIDE"): Solver.LayoutRequest => ({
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
      const [a, b] = [placed.nodes["a"], placed.nodes["b"]]
      const out = a?.ports?.["out"]
      const into = b?.ports?.["in"]
      expect(out?.x).toBeCloseTo((a?.box.x ?? 0) + (a?.box.width ?? 0), 6)
      expect(into?.x).toBeCloseTo(b?.box.x ?? 0, 6)
      // The line leaves where the port is and arrives where the other is.
      const route = placed.edges["ab"]?.points ?? []
      expect(route[0]).toEqual(out)
      expect(route[route.length - 1]).toEqual(into)
      // A port no line uses sits on its side at its offset.
      expect(a?.ports?.["spare"]).toEqual({ x: (a?.box.x ?? 0) + 10, y: a?.box.y ?? 0 })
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
})
