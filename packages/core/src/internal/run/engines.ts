/** How a draw's drawing meets each engine it is offered: itself, or the solver in context by its name. */
import * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import * as Option from "effect/Option"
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

/** Whether the author wrote a rule: not the type, from the model (`RULES`), nor the library for itself (`OWN`). */
const isAuthors = ({ pointer = Layout.RULES }: Layout.Asked): boolean =>
  pointer !== Layout.RULES && pointer !== Layout.OWN

/**
 * A solver's answer as the author is to read it. A rule of theirs that the solver neither says it honours nor says
 * anything of is `unhonored`; a rule they did not write is `unmet` only where the type wrote it and the solver says it
 * honours it. There is nothing to honour in a size, which is in the boxes already, a nudge, which comes after, and a
 * free port, which asks for no side: none is said. A route that sends some requests to the built-in engines says what
 * all its solvers honour, which is not what the one that answered does: that one's word is taken for it.
 */
const answered = ({ capabilities, solve }: Shape, { rules }: Layout.Graph, placed: Layout.Placed): Layout.Placed => {
  const { problems = [], unmet } = placed
  const honours = (r: Layout.Asked) => solve.builtin !== undefined || capabilities.honours.has(r._tag)
  const asks = (r: Layout.Asked) => !Layout.isSize(r) && !Layout.isNudge(r) && r.free !== true
  const heard = new Set([...Array.map(unmet, (r) => r.pointer), ...Array.map(problems, (p) => p.at)])
  const silent = Array.filter(rules, (r) => asks(r) && isAuthors(r) && !honours(r) && !heard.has(r.pointer))
  return {
    ...placed,
    unmet: Array.filter(unmet, (r) => asks(r) && (isAuthors(r) || (r.pointer !== Layout.OWN && honours(r)))),
    problems: [
      ...problems,
      ...Array.map(
        silent,
        ({ _tag, pointer = Layout.RULES }) => Layout.refused("unhonored", pointer, `the solver does not honour ${_tag}`)
      )
    ]
  }
}

/**
 * The first part or line of a graph that an answer gives no place, or one that is no number: it would be drawn at the
 * drawing's corner, or not at all, without a word. An empty route is a line left out, which the drawing says.
 */
const unplaced = ({ edges, groups, nodes }: Layout.Graph, placed: Layout.Placed) => {
  const at = (numbers: ArrayLike<number>, i: number) => globalThis.Number.isFinite(numbers[i])
  return pipe(
    Array.findFirst(nodes, (_, i) => !at(placed.x, i) || !at(placed.y, i)),
    Option.orElse(() =>
      Array.findFirst(groups, (_, i) => !Array.every([0, 1, 2, 3], (k) => at(placed.groups, 4 * i + k)))
    ),
    Option.orElse(() =>
      Array.findFirst(edges, (_, i) => {
        const route = placed.routes[i] ?? []
        return Array.some(Array.fromIterable<number>(route), (_, k) => !at(route, k))
      })
    )
  )
}

/**
 * An engine as a draw's drawing meets it. Under a `solver`, one of a built-in's name has its graphs placed by that
 * solver and the answer read as `answered` says, unless the solver would send the graph to the built-ins anyway or lose
 * its pins (`losesPins`): then the engine runs itself. An answer with a part it gives no place (`unplaced`) fails by that
 * part's name. An engine of any other name runs itself always. Each graph the solver or such an engine places is told to
 * `placed`, and timed as a span; a built-in's own run is part of the layout's.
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
          : Effect.flatMap(
            timed(() => solver.solve(request), placed, "solver"),
            (it) =>
              Option.match(unplaced(graph, it), {
                onNone: () => Effect.succeed(answered(solver, graph, it)),
                onSome: ({ id }) =>
                  Effect.fail(
                    new Solver.LayoutError({
                      reason: "Unresolved",
                      node: id,
                      dimensions: [],
                      owners: [],
                      detail: "the solver gave it no place, or one that is no number"
                    })
                  )
              })
          )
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
