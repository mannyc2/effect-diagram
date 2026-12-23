/** How a draw's drawing meets each engine it is offered: itself, or the solver in context by its name. */
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Solver from "@effect-diagram/scene/Solver"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Tracer from "effect/Tracer"

const BuiltinsId = /*#__PURE__*/ Symbol.for("~effect-diagram/layout/Builtins")

/** Whether a solver is a hybrid route that sends some requests to built-in engines and others to a foreign solver. */
const isHybridSolver = (solver: Context.Service.Shape<typeof Solver.Solver>): boolean =>
  Predicate.hasProperty(solver, BuiltinsId) && Predicate.hasProperty(solver[BuiltinsId], "for") &&
  typeof solver[BuiltinsId].for === "function"

/** The names a solver is asked by (`Layout.requestOf`'s `kind`): the built-in engines', as data, so none is loaded. */
const SOLVED: ReadonlySet<string> = /*#__PURE__*/ new Set([
  "layered",
  "tree",
  "grid",
  "radial",
  "stress",
  "rail",
  "manual"
])

/**
 * An engine as a draw's drawing meets it. Under a `solver`, one of a built-in's name has its graphs placed by that
 * solver, unless the solver would send the graph to the built-ins anyway: then the engine runs itself. An engine of any
 * other name runs itself always. Each graph the solver or such an engine places is told to `placed`, and timed as a
 * span; a built-in's own run is part of the layout's.
 */
export const engineIn = (
  solver: Context.Service.Shape<typeof Solver.Solver> | undefined,
  placed: (by: "engine" | "solver") => void
) =>
(engine: Layout.Engine): Layout.Engine => {
  if (!SOLVED.has(engine.name)) {
    return {
      ...engine,
      run: (graph, spacing, options) => timed(() => engine.run(graph, spacing, options), placed, "engine")
    }
  }
  if (solver === undefined) return engine
  const honors = isHybridSolver(solver) ? engine.honors : Layout.honoursOf(engine, solver.capabilities)
  return {
    name: engine.name,
    honors,
    run: (graph, spacing, options) => {
      const request = Layout.requestOf(engine.name, graph, spacing)
      return Layout.isBuiltins(solver, request)
        ? engine.run(graph, spacing, options)
        : timed(
          () => Effect.map(solver.solve(request), (answer) => Layout.placementOf(graph, answer, honors)),
          placed,
          "solver"
        )
    }
  }
}

/**
 * A placement as a span of its own, told to `placed` as it starts; a solver's linked to the layout that asked for it,
 * as a solve handed on is (`Layout.singlePass`), so a trace's flow arrows run from the draw to the solver.
 */
const timed = <A, E>(
  place: () => Effect.Effect<A, E>,
  placed: (by: "engine" | "solver") => void,
  by: "engine" | "solver"
): Effect.Effect<A, E> =>
  Effect.withFiber((fiber) => {
    const caller = by === "solver" ? Context.getOrUndefined(fiber.context, Tracer.ParentSpan) : undefined
    return Effect.withSpan(
      Effect.suspend(() => {
        placed(by)
        return place()
      }),
      "effect-diagram/engine",
      {
        links: caller === undefined ? [] : [{ span: caller, attributes: { "ed.link": "layout.solver" } }],
        captureStackTrace: false
      }
    )
  })
