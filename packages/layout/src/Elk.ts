/**
 * ELK (the Eclipse Layout Kernel, as elkjs) as a layout solver: an isolated subpath, so nothing else in the library
 * loads it. elkjs is an optional peer dependency, licensed EPL-2.0 OR GPL-3.0-or-later; install it to use this module.
 *
 * - `layerElk`: ELK in process (elkjs's bundled build, loaded when the layer is built, ended with the layer's scope).
 * - `layerElkWorker`: ELK behind a worker the host makes and hands over as `ElkWorker` (a browser's `Worker`, a
 *   thread, a fake in tests): this package holds no platform code.
 * - `layerElkOrBuiltin`: ELK if it loads, else the built-in engines (`Layer.catchCause`).
 * - `planElkThenBuiltin`: an `effect/ExecutionPlan` that tries ELK twice per run, then the built-in engines.
 *
 * ELK honours `PortConstraint` (and ports' sides and offsets) and seeds from `previous`; it reports `Pin`, `Order`
 * and `Rank` as unhonoured. A request's `kind` names ELK's algorithm (`layered`, `tree` as `mrtree`, `radial`,
 * `stress`, `force`, `grid` as `rectpacking`, …), else layered.
 *
 * @since 1.0.0
 */
import type * as Solver from "@effect-diagram/scene/Solver"
import * as SolverModule from "@effect-diagram/scene/Solver"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as ExecutionPlan from "effect/ExecutionPlan"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import * as Impl from "./internal/layout/elk.ts"
import * as Layout from "./Layout.ts"

/** What a solve needs of ELK: elkjs's `layout`, in process or behind a worker (an `ELK` instance is one). */
export type Api = Impl.Api

/** The ELK a solver lays out with. */
export class Elk extends /*#__PURE__*/ Context.Service<Elk, Api>()("effect-diagram/Elk/Elk") {}

/**
 * A worker-backed ELK the host makes: `connect` returns an `Api` (say `new ELK({ workerUrl })` from
 * `elkjs/lib/elk-api.js`) and ends it when its scope closes.
 */
export class ElkWorker extends /*#__PURE__*/ Context.Service<ElkWorker, {
  readonly connect: Effect.Effect<Api, Solver.LayoutError, Scope.Scope>
}>()("effect-diagram/Elk/ElkWorker") {}

/** What ELK supports in the solver contract's terms: `PortConstraint` exactly, and seeding from `previous`. */
export const capabilities: Solver.Capabilities = Impl.capabilities

/**
 * elkjs's bundled build, in process: loaded when the layer is built, its failure a `LayoutError`, and ended with the
 * layer's scope.
 */
export const layerBundled: Layer.Layer<Elk, Solver.LayoutError> = /*#__PURE__*/ Layer.effect(
  Elk,
  /*#__PURE__*/ Effect.tryPromise({
    try: () => import("elkjs/lib/elk.bundled.js"),
    catch: (e) =>
      new SolverModule.LayoutError({
        reason: "SolverFailed",
        node: "elk",
        dimensions: [],
        owners: [],
        detail: `elkjs did not load: ${String(e)}`
      })
  }).pipe(/*#__PURE__*/ Effect.flatMap((module) =>
    Effect.acquireRelease(
      Effect.sync(() => new module.default()),
      // In process elkjs runs a stand-in for a worker that has no `terminate`, so `terminateWorker` throws with nothing
      // to end: closing the scope must not fail for it.
      (elk) => Effect.ignoreCause(Effect.sync(() => elk.terminateWorker()))
    )
  ))
)

/** The worker-backed ELK the host's `ElkWorker` connects, ended with the layer's scope. */
export const layerWorker: Layer.Layer<Elk, Solver.LayoutError, ElkWorker> = /*#__PURE__*/ Layer.effect(
  Elk,
  /*#__PURE__*/ Effect.flatMap(ElkWorker, (worker) => worker.connect)
)

/** The solver contract kept by the ELK in context: every request laid out by ELK, its failure a `LayoutError`. */
export const layerSolver: Layer.Layer<Solver.Solver, never, Elk> = /*#__PURE__*/ Layer.effect(
  SolverModule.Solver,
  /*#__PURE__*/ Effect.map(Elk, (api) => SolverModule.Solver.of(Impl.solverOf(api)))
)

/** ELK in process as the solver. */
export const layerElk: Layer.Layer<Solver.Solver, Solver.LayoutError> = /*#__PURE__*/ Layer.provide(
  layerSolver,
  layerBundled
)

/** ELK behind the host's worker as the solver. */
export const layerElkWorker: Layer.Layer<Solver.Solver, Solver.LayoutError, ElkWorker> = /*#__PURE__*/ Layer.provide(
  layerSolver,
  layerWorker
)

/** ELK in process if it loads, else the built-in engines: never fails to build. */
export const layerElkOrBuiltin: Layer.Layer<Solver.Solver> = /*#__PURE__*/ layerElk.pipe(
  /*#__PURE__*/ Layer.catchCause(() => Layout.layerBuiltins)
)

/**
 * Per run (`Effect.withExecutionPlan`): ELK in process, tried twice, then the built-in engines. Each attempt builds
 * its step's layer and ends it; elkjs's module loads once and stays cached, so a retry costs a new `ELK` (microseconds),
 * not a new load. Attempts and runs share one ELK when `layerElk` is provided around them, as layers are memoized:
 *
 * ```ts
 * program.pipe(Effect.withExecutionPlan(Elk.planElkThenBuiltin), Effect.provide(Elk.layerElk))
 * ```
 *
 * Unstable as `effect/ExecutionPlan` is.
 *
 * @stability unstable
 */
export const planElkThenBuiltin: ExecutionPlan.ExecutionPlan<{
  provides: Solver.Solver
  input: unknown
  error: Solver.LayoutError
  requirements: never
}> = /*#__PURE__*/ ExecutionPlan.make({ provide: layerElk, attempts: 2 }, { provide: Layout.layerBuiltins })
