/**
 * Solver: what places a drawing's graphs in the engines' stead, when a host provides one. It is handed an engine's run
 * as one value (`Request`: the graph, the engine the drawing named, its spacing) and answers as an engine does
 * (`Layout.Placed`, a rule it could not keep in `unmet` or `problems`), or fails with a typed `LayoutError`; so ELK, a
 * remote service and this library's own engines are all asked and read alike. It says honestly what it does
 * (`Capabilities`).
 *
 * The service is swappable in a few lines of `Layer` (PAT-20): a router picks one by input (`Layout.route`),
 * `Layer.catchCause` falls back at build time, and an `ExecutionPlan` retries at call time.
 *
 * @since 1.0.0
 */
import type { LayoutError } from "@effect-diagram/scene/Visual"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type { Capabilities, Placed, Request, Solve } from "./internal/layout/layoutTypes.ts"

export type { Size } from "@effect-diagram/scene/Scene"
export { isLayoutError, LayoutError } from "@effect-diagram/scene/Visual"
export type { Capabilities, Placed, Request, Solve } from "./internal/layout/layoutTypes.ts"

/** Swappable layout solver contract (PAT-20). */
export class Solver extends /*#__PURE__*/ Context.Service<Solver, {
  /** What this solver honestly supports. */
  readonly capabilities: Capabilities
  /** Places a graph. */
  readonly solve: Solve
}>()("~effect-diagram/layout/Solver") {}

/** Invokes the `Solver` in context (API-06). */
export const solve: (request: Request) => Effect.Effect<Placed, LayoutError, Solver> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Solver/solve"
)(function*(request: Request) {
  const solver = yield* Solver
  return yield* solver.solve(request)
})
