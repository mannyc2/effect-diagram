/** How a draw's drawing meets each engine it is offered: itself, or the solver in context by its name. */
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Solver from "@effect-diagram/layout/Solver"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Tracer from "effect/Tracer"

/** The names a solver is asked by (a request's `kind`): the built-in engines', as data, so none is loaded. */
const SOLVED: ReadonlySet<string> = /*#__PURE__*/ new Set([
  "layered",
  "tree",
  "grid",
  "radial",
  "stress",
  "rail",
  "manual"
])

type Shape = Context.Service.Shape<typeof Solver.Solver>

/**
 * Whether a solver keeps no pins and a graph is drawn by them: its engine meets each exactly (a free layout's, where a
 * part is where it is pinned), or its type writes them (a grid's cells).
 */
const losesPins = ({ capabilities }: Shape, engine: Layout.Engine, { rules }: Layout.Graph): boolean =>
  !capabilities.honours.has("Pin") && (engine.capabilities?.honours.has("Pin") === true ||
    Array.some(rules, (r) => Layout.isPin(r) && r.pointer === Layout.RULES))

/**
 * An engine as a draw's drawing meets it. Under a `solver`, one of a built-in's name has its graphs placed by that
 * solver, unless the solver would send the graph to the built-ins anyway or lose its pins (`losesPins`): then the
 * engine runs itself. An engine of any other name runs itself always. Each graph the solver or such an engine places is
 * told to `placed`, and timed as a span; a built-in's own run is part of the layout's.
 */
export const engineIn = (
  solver: Shape | undefined,
  placed: (by: "engine" | "solver") => void
) => {
  const meet = (engine: Layout.Engine): Layout.Engine => {
    if (!SOLVED.has(engine.name)) {
      return {
        ...engine,
        run: (graph, spacing, options) => timed(() => engine.run(graph, spacing, options), placed, "engine")
      }
    }
    if (solver === undefined) return engine
    if (engine.meta?.over !== undefined) return engine.meta.over(meet)
    return {
      name: engine.name,
      honors: engine.honors,
      run: (graph, spacing, options) => {
        const request = { ...graph, kind: engine.name, spacing }
        return Layout.isBuiltins(solver, request) || losesPins(solver, engine, graph)
          ? engine.run(graph, spacing, options)
          : timed(() => solver.solve(request), placed, "solver")
      }
    }
  }
  return meet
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
