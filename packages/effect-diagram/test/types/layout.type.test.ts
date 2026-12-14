/**
 * Layout's rows of the bad-usage matrix (specs/curation/03 §4, D5) and the solver layers' types: `Layout.route`
 * takes layers that build a `Solver.Solver`, never a bare solver or a layer of another service, and its error and
 * requirements are its layers'. Each `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import * as Elk from "effect-diagram/Elk"
import * as Layout from "effect-diagram/Layout"
import * as Solver from "effect-diagram/Solver"
import * as Text from "effect-diagram/Text"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

const rawShape: Context.Service.Shape<typeof Solver.Solver> = {
  capabilities: Layout.capabilitiesOf(Layout.layered),
  solve: () =>
    Effect.fail(new Solver.LayoutError({ reason: "Unresolved", node: "x", dimensions: [], owners: [], detail: "x" }))
}

class Host extends Context.Service<Host, { readonly name: string }>()("test/layout.type/Host") {}
const needsHost: Layer.Layer<Solver.Solver, never, Host> = Layer.effect(
  Solver.Solver,
  Effect.map(Host, () => Solver.Solver.of(rawShape))
)

describe("Layout's solver layers", () => {
  it("route takes layers that build a solver", () => {
    // @ts-expect-error TS2353 a route names its solver `layer`, not `solver` (the next line holds D5)
    Layout.route([{ when: () => true, solver: rawShape }], Layout.layerBuiltins)
    // @ts-expect-error TS2739 a bare solver is not a route's layer either
    Layout.route([{ when: () => true, layer: rawShape }], Layout.layerBuiltins)
    // @ts-expect-error TS2379 a layer of another service is not a solver
    Layout.route([], Text.layerBuiltin)
    expect(Layout.route([], Layout.layerBuiltins)).toBeDefined()
  })

  it("route's error and requirements are its layers'", () => {
    const routed = Layout.route([{ when: (r) => r.nodes.length > 500, layer: Elk.layerElk }], Layout.layerBuiltins)
    expectTypeOf(routed).toEqualTypeOf<Layer.Layer<Solver.Solver, Solver.LayoutError, never>>()
    const hosted = Layout.route([{ when: () => true, layer: needsHost }], Elk.layerElkWorker)
    expectTypeOf(hosted).toEqualTypeOf<Layer.Layer<Solver.Solver, Solver.LayoutError, Host | Elk.ElkWorker>>()
    expectTypeOf(Elk.layerElkOrBuiltin).toEqualTypeOf<Layer.Layer<Solver.Solver>>()
    expectTypeOf(Layout.singlePass(Elk.layerElk)).toEqualTypeOf<Layer.Layer<Solver.Solver, Solver.LayoutError>>()
    expectTypeOf(Layout.solveAll([])).toEqualTypeOf<
      Effect.Effect<ReadonlyArray<Solver.Placed>, Solver.LayoutError, Solver.Solver>
    >()
    expect(routed).toBeDefined()
  })
})
