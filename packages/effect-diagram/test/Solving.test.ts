/**
 * A drawing's graphs as the solver contract's requests (`Layout.requestOf`): what a request can carry travels (a `Port` rule
 * as ports fixed to their sides, the nodes' previous places as a seed), and an engine a solver stands in for keeps
 * its name's meaning (the layered engine's needs before layout).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Layers from "effect-diagram/Layers"
import * as Layout from "effect-diagram/Layout"
import * as Solver from "effect-diagram/Solver"
import { ClassDiagram } from "effect-diagram/types/class"
import * as Flowchart from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"

const graph: Layout.Graph = {
  direction: "TB",
  nodes: [{ id: "a", width: 40, height: 20 }, { id: "b", width: 60, height: 30 }],
  edges: [{ id: "e", from: "a", to: "b" }],
  groups: [],
  rules: [
    { _tag: "Port", lines: ["e"], end: "from", side: "after" },
    { _tag: "Port", lines: ["e"], end: "to", side: "start", order: 0 }
  ],
  previous: new Map([["a", { x: 20, y: 10 }], ["b", { x: 100, y: 50 }]])
}

/** A solver that answers as the built-in engines do, and keeps each request it is asked. */
const spying = (seen: Array<Solver.LayoutRequest>) =>
  Layer.effect(
    Solver.Solver,
    Effect.map(Effect.service(Solver.Solver), (inner) =>
      Solver.Solver.of({
        capabilities: inner.capabilities,
        solve: (request) => Effect.andThen(Effect.sync(() => seen.push(request)), inner.solve(request))
      }))
  ).pipe(Layer.provide(Layout.layerBuiltins))

describe("Solving", () => {
  it("carries a Port rule as ports fixed to their sides, and the previous places as boxes", () => {
    const request = Layout.requestOf("layered", graph, { node: 32, rank: 48, edge: 16 })
    // TB: `after` is the bottom, `start` the left. b's port has an order, so its ports keep the order listed.
    expect(request.nodes).toEqual([
      { id: "a", width: 40, height: 20, parent: undefined, ports: [{ id: "e:from", side: "bottom" }] },
      { id: "b", width: 60, height: 30, parent: undefined, ports: [{ id: "e:to", side: "left" }] }
    ])
    expect(request.edges).toEqual([
      { id: "e", from: "a", to: "b", labelSize: undefined, fromPort: "e:from", toPort: "e:to" }
    ])
    expect(request.rules).toEqual([
      { _tag: "PortConstraint", node: "a", mode: "FIXED_SIDE" },
      { _tag: "PortConstraint", node: "b", mode: "FIXED_ORDER" }
    ])
    // a's centre (20, 10) less half of 40 × 20; b's (100, 50) less half of 60 × 30; the far edges 130 and 65.
    expect(request.previous).toEqual(Option.some({
      nodes: {
        a: { id: "a", box: { x: 0, y: 0, width: 40, height: 20 } },
        b: { id: "b", box: { x: 70, y: 35, width: 60, height: 30 } }
      },
      edges: {},
      size: { width: 130, height: 65 },
      unhonored: []
    }))
  })

  it("an engine honours Port under a solver that honours PortConstraint, and its unmet Port is the solver's", () => {
    const caps = { honours: new Set(["PortConstraint"]), interactive: false, incremental: false, deterministic: true }
    expect(Layout.honoursOf(Layout.layered, caps)).toEqual(["Port"])
    const placed: Solver.Placed = { nodes: {}, edges: {}, size: { width: 0, height: 0 }, unhonored: ["PortConstraint"] }
    expect(Array.map(Layout.placementOf(graph, placed, ["Port"]).unmet, (r) => r._tag)).toEqual(["Port", "Port"])
    const kept = Layout.placementOf(graph, { ...placed, unhonored: [] }, ["Port"])
    expect(kept.unmet).toEqual([])
  })

  it.effect("under a solver, a form that cannot fit is still left out before layout, as the layered engine's", () =>
    Effect.gen(function*() {
      // Eight boxes in a row, side by side, are wider than 320 px: at least 8 × 40 + 7 × 32 = 544 px of boxes and gaps.
      const model: Flowchart.Model_ = {
        nodes: Array.makeBy(8, (i) => ({ id: `n${i}`, label: `n${i}` })),
        edges: Array.makeBy(7, (i) => ({ from: `n${i}`, to: `n${i + 1}` }))
      }
      const seen: Array<Solver.LayoutRequest> = []
      yield* Diagram.draw(Flowchart.Flowchart, model, { width: 320 }).pipe(
        Effect.provide([Layers.headless, spying(seen)])
      )
      // The wide form (LR) needs more than the room, so the solver is never asked for it; the tall one (TB) is.
      expect(Array.dedupe(Array.map(seen, (r) => r.direction))).toEqual(["TB"])
    }))

  it.effect("a built-in solver wrapped by singlePass or route keeps the native path, not the lossy round trip", () =>
    Effect.gen(function*() {
      const built = (layer: Layer.Layer<Solver.Solver>) => Effect.provide(Effect.service(Solver.Solver), layer)
      const native = (layer: Layer.Layer<Solver.Solver>) => Effect.map(built(layer), Layout.isBuiltins)
      const never = () => false
      expect(yield* native(Layout.layerBuiltins)).toBe(true)
      expect(yield* native(Layout.singlePass(Layout.layerBuiltins))).toBe(true)
      expect(
        yield* native(
          Layout.route([{ when: never, layer: Layout.layerBuiltins }], Layout.singlePass(Layout.layerBuiltins))
        )
      )
        .toBe(true)
      // A route that can reach another solver, and a solver over one engine, are not the built-in engines.
      expect(
        yield* native(Layout.route([{ when: never, layer: Layout.layerEngine(Layout.stress) }], Layout.layerBuiltins))
      )
        .toBe(false)
      expect(yield* native(Layout.layerEngine(Layout.layered))).toBe(false)
      // Drawn under a wrapped built-in solver, a flowchart is the one drawn with none: its own engines, curved routes.
      const { example } = Flowchart.Flowchart.guide
      const draw = (layer: Layer.Layer<Solver.Solver>) =>
        Effect.map(
          Diagram.draw(Flowchart.Flowchart, example).pipe(Effect.provide([Layers.headless, layer])),
          (d) => d.scene
        )
      const own = yield* Effect.map(
        Diagram.draw(Flowchart.Flowchart, example).pipe(Effect.provide(Layers.headless)),
        (d) => d.scene
      )
      expect(yield* draw(Layout.singlePass(Layout.layerBuiltins))).toEqual(own)
      expect(yield* draw(Layout.route([{ when: never, layer: Layout.layerBuiltins }], Layout.layerBuiltins))).toEqual(
        own
      )
      // A copy of it is the built-in engines too. One of one's own spread from it, with its own `solve`, does not inherit
      // the mark: it takes the round trip, its routes straight.
      const made = (of: (s: Solver.Solver["Service"]) => Solver.Solver["Service"]) =>
        Layer.effect(Solver.Solver, Effect.map(built(Layout.layerBuiltins), (s) => Solver.Solver.of(of(s))))
      const copied = made((s) => ({ ...s }))
      expect(Layout.isBuiltins(yield* built(copied))).toBe(true)
      expect(yield* draw(copied)).toEqual(own)
      const mine = made((s) => ({ ...s, solve: (request) => s.solve(request) }))
      expect(Layout.isBuiltins(yield* built(mine))).toBe(false)
      expect(yield* draw(mine)).not.toEqual(own)
    }))

  it.effect("hybrid Layout.route keeps small graphs on the native built-in path while routing large graphs to the foreign solver", () =>
    Effect.gen(function*() {
      const seen: Array<Solver.LayoutRequest> = []
      const foreign = spying(seen)
      const hybrid = Layout.route([{ when: (r) => r.nodes.length > 40, layer: foreign }], Layout.layerBuiltins)
      const cachedHybrid = Layout.singlePass(hybrid)
      const built = (layer: Layer.Layer<Solver.Solver>) => Effect.provide(Effect.service(Solver.Solver), layer)
      const makeReq = (n: number): Solver.LayoutRequest => ({
        kind: "layered",
        direction: "TB",
        nodes: Array.makeBy(n, (i) => ({ id: `n${i}`, width: 40, height: 20 })),
        edges: []
      })
      for (const layer of [hybrid, cachedHybrid]) {
        const s = yield* built(layer)
        expect(Layout.isBuiltins(s)).toBe(false)
        expect(Layout.isBuiltins(s, makeReq(5))).toBe(true)
        expect(Layout.isBuiltins(s, makeReq(41))).toBe(false)
      }
      // Small flowchart (with rules foreign might drop): stays on native built-in path, never hits foreign.
      const smallModel: Flowchart.Model_ = {
        ...Flowchart.Flowchart.guide.example,
        layout: { rules: [{ _tag: "Align", targets: ["nodes/start", "nodes/end"], axis: "x" }] }
      }
      const own = yield* Diagram.draw(Flowchart.Flowchart, smallModel).pipe(Effect.provide(Layers.headless))
      const viaHybrid = yield* Diagram.draw(Flowchart.Flowchart, smallModel).pipe(
        Effect.provide([Layers.headless, cachedHybrid])
      )
      expect(seen).toEqual([])
      expect(viaHybrid.scene).toEqual(own.scene)
      expect(viaHybrid.problems).toEqual(own.problems)
      // Large flowchart (> 40 nodes): routes through the foreign solver.
      const largeModel: Flowchart.Model_ = {
        nodes: Array.makeBy(45, (i) => ({ id: `n${i}`, label: `N${i}` })),
        edges: Array.makeBy(44, (i) => ({ from: `n${i}`, to: `n${i + 1}` }))
      }
      yield* Diagram.draw(Flowchart.Flowchart, largeModel).pipe(Effect.provide([Layers.headless, hybrid]))
      expect(seen.length).toBeGreaterThan(0)
      expect(Array.every(seen, (r) => r.nodes.length > 40)).toBe(true)
    }))

  it.effect("says a rule of the author's that a solver could not meet, and none the library asks for itself", () =>
    Effect.gen(function*() {
      // A stacked form asks for an Order along the flow and an Align of its own. A request carries neither, nor the
      // author's Align, so the solver behind the route meets none of the three.
      const seen: Array<Solver.LayoutRequest> = []
      const hybrid = Layout.route([{ when: (r) => r.kind === "layered", layer: spying(seen) }], Layout.layerBuiltins)
      const said = (rules: ReadonlyArray<Layout.Rule>) =>
        Effect.gen(function*() {
          const { scene } = yield* Diagram.draw(ClassDiagram, {
            classes: [{ id: "a" }, { id: "b" }, { id: "c" }],
            relations: [{ from: "a", to: "b" }, { from: "a", to: "c" }],
            layout: { forms: ["stacked"], rules }
          })
          expect(scene.fit.form).toBe("stacked")
          return Array.map(scene.layout, (p) => [p.code, p.at])
        }).pipe(Effect.provide([Layers.headless, hybrid]))
      expect(yield* said([])).toEqual([])
      expect(yield* said([{ _tag: "Align", targets: ["b", "c"], axis: "y" }])).toEqual([["unmet", "/layout/rules/0"]])
      expect(seen.length).toBeGreaterThan(0)
    }))
})
