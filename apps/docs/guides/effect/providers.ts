// Every capability is a service, so each is swapped by providing another layer: a rasterizer, a layout solver.
import * as Diagram from "effect-diagram/Diagram"
import * as Elk from "effect-diagram/Elk"
import * as Layers from "effect-diagram/Layers"
import * as Layout from "effect-diagram/Layout"
import * as Png from "effect-diagram/Png"
import * as Solver from "effect-diagram/Solver"
import { Flowchart, type Model_ } from "effect-diagram/types/flowchart"
import * as Effect from "effect/Effect"
import * as ExecutionPlan from "effect/ExecutionPlan"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"

// 1. A rasterizer of your own: any function from an SVG and a scale to PNG bytes. What it rejects with is kept as the
// `PngError`'s cause.
export const layerRasterizer = (
  engine: (svg: string, scale: number) => Promise<Uint8Array>
): Layer.Layer<Png.Rasterizer> =>
  Layer.succeed(
    Png.Rasterizer,
    Png.Rasterizer.of({
      rasterize: (svg, { scale }) =>
        Effect.tryPromise({
          try: () => engine(svg, scale),
          catch: (cause) => new Png.PngError({ reason: "ExternalFailed", cause })
        })
    })
  )

// 2. A solver of your own. This one hands every request to the built-in engines and tells `seen` how many nodes it
// held; a remote layout service has the same shape.
export const layerWatched = (seen: (nodes: number) => void): Layer.Layer<Solver.Solver> =>
  Layer.effect(
    Solver.Solver,
    Effect.map(Solver.Solver, (builtin) =>
      Solver.Solver.of({
        capabilities: builtin.capabilities,
        solve: (request) => {
          seen(request.nodes.length)
          return builtin.solve(request)
        }
      }))
  ).pipe(Layer.provide(Layout.layerBuiltins))

// 3. A solver chosen by the input: graphs of more than 40 nodes go to `big`, the rest to the built-in engines.
export const layerRouted = <E, R>(big: Layer.Layer<Solver.Solver, E, R>) =>
  Layout.route([{ when: (request) => request.nodes.length > 40, layer: big }], Layout.layerBuiltins)

// 4. A solver tried again when it fails, then given up for the built-in engines: a plan, read as the draw runs. Its
// first step takes any solver's layer, a route's too: `planOf(layerRouted(big))` routes, and falls back.
export const planOf = <E, R>(first: Layer.Layer<Solver.Solver, E, R>) =>
  ExecutionPlan.make({ provide: first, attempts: 2 }, { provide: Layout.layerBuiltins })

// 5. ELK behind a worker. `Elk.layerElkWorker` leaves `Elk.ElkWorker` in what the program needs: the host's side,
// whose `connect` gives an ELK (anything with elkjs's `layout`) and ends it when its scope closes. A page passes
// `Effect.acquireRelease(Effect.sync(() => new ELK({ workerUrl })), (elk) => Effect.sync(() => elk.terminateWorker()))`
// with `ELK` from `elkjs/lib/elk-api.js`. Provided here, the solver's layer asks for nothing more.
export const layerElkBehind = (
  connect: Effect.Effect<Elk.Api, Solver.LayoutError, Scope.Scope>
): Layer.Layer<Solver.Solver, Solver.LayoutError> =>
  Layer.provide(Elk.layerElkWorker, Layer.succeed(Elk.ElkWorker, Elk.ElkWorker.of({ connect })))

// The program names no provider. `Layers.headless` gives it the measure, the fonts and a solver; the plan's solver
// stands in front of that one, and the rasterizer is the caller's.
export const drawPng = <E, R>(
  model: Model_,
  solver: Layer.Layer<Solver.Solver, E, R>,
  rasterizer: Layer.Layer<Png.Rasterizer>
) =>
  Diagram.draw(Flowchart, model).pipe(
    Effect.withExecutionPlan(planOf(solver)),
    Effect.flatMap((drawn) => Png.write(drawn.scene, { scale: 2 })),
    Effect.provide([Layers.headless, rasterizer])
  )
