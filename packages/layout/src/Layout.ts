/**
 * Layout freedom, as data beside the model: a ladder whose rungs compose per group.
 *
 * 1. Automatic: the type's engine and defaults, re-formed for the width (see `Fit`).
 * 2. Hints: `engine`, `direction`, `spacing`, `routes`, `edgeLabels`.
 * 3. Partial constraints on some parts: `Pin` (one axis or both, per form), `Align`, `Distribute`, `Order` (by
 *    hand or by a model field), `Rank`, `Gap`, `Near`, `Size`.
 * 4. Ports: where a line leaves and enters, by flow-relative side (`before`, `after`, `start`, `end`, which turn
 *    when a form turns the drawing) or fixed side, and its order among the lines on that side.
 * 5. Per group: a group laid out on its own, in its own direction, by its own engine, so layouts mix.
 * 6. A custom engine: any `Engine` value; it lists the rules it honours, and `run` is an Effect, so it may place at
 *    once, in slices, or by waiting for a Promise or a worker. ELK is a solver (`Elk.layerElk`).
 * 7. Manual: pins on every part, or `Nudge` offsets after placement, which every type honours but those whose
 *    places are their meaning (packet's bit grid, railroad's track, treemap's tiling), which say it is unhonored.
 *
 * Rules address parts by id or by `Part.Select`, so one vocabulary works on all 33 types. Each engine lists the
 * rules it honours; any other comes back as `unhonored` with a fix naming an engine that honours it, a rule it
 * could not meet as `unmet`. Nothing is dropped silently. What the engines do is plain
 * code (internal/layout/), each run one Effect round it.
 *
 * @since 1.0.0
 */
import * as Solver from "@effect-diagram/scene/Solver"
import * as Array from "effect/Array"
import type * as Combiner from "effect/Combiner"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as Reducer from "effect/Reducer"
import * as Struct from "effect/Struct"
import * as Compose from "./internal/layout/compose.ts"
import type { Engine, Settings } from "./internal/layout/layoutTypes.ts"
import * as SolverImpl from "./internal/layout/solver.ts"
import type * as Visuals from "./internal/layout/visual.ts"

/** A line through points as cubics, its corners rounded by up to `radius`: what lines and arrows are drawn as. */
export { builtins, grid, layered, leastWidth, manual, radial, rail, stress, tree } from "./internal/layout/compose.ts"
export { honoursOf, placementOf, requestOf } from "./internal/layout/contract.ts"
export { rounded } from "./internal/layout/geom.ts"
export { flowOrder } from "./internal/layout/graphOps.ts"
export { Axis, Direction, Rule, Settings, Side, Targets } from "./internal/layout/layoutTypes.ts"
export type {
  Asked,
  Engine,
  EngineInfo,
  EngineMeta,
  Graph,
  Placed,
  RunOptions,
  Spacing,
  Tag
} from "./internal/layout/layoutTypes.ts"
export { best, pick, quality } from "./internal/layout/pick.ts"
export {
  indexOf as nodeIndex,
  isAlign,
  isGap,
  isGroup,
  isNudge,
  isPin,
  isPort,
  isSize,
  sizes,
  targetIds
} from "./internal/layout/place.ts"
export { asked, namesOf, OWN, pointerOf, refused, renamed, ruleAt, RULES } from "./internal/layout/rules.ts"
export { capabilitiesOf, isBuiltins, singlePass, solveAll } from "./internal/layout/solver.ts"
export { visualGraph, visualTrack } from "./internal/layout/visual.ts"

/** `base` with each field `patch` sets, to anything but `undefined`, put over it. */
const defined = <T extends object>(base: T, patch: T): T => {
  const out = { ...base }
  for (const k of Struct.keys(patch)) {
    const v = patch[k]
    if (v !== undefined) out[k] = v
  }
  return out
}

/** Later settings win per key (skipping explicit `undefined`); spacing merges, rules concatenate. */
const combineSettings = (a: Settings, b: Settings): Settings => {
  const spacing = a.spacing && b.spacing ? defined(a.spacing, b.spacing) : b.spacing ?? a.spacing
  const rules = a.rules && b.rules ? [...a.rules, ...b.rules] : b.rules ?? a.rules
  return defined(defined(a, b), { spacing, rules })
}

/** Later settings win per key; rules concatenate, and a later rule wins for the dimensions it places. */
export const ReducerSettings: Reducer.Reducer<Settings> = /*#__PURE__*/ Reducer.make<Settings>(combineSettings, {})

/** Alias for `ReducerSettings` as a `Combiner`. */
export const combiner: Combiner.Combiner<Settings> = ReducerSettings

/**
 * A custom engine, whose placement the composer finishes: groups laid out on their own when it honours Group (else
 * boxed round their members), lines it leaves unrouted routed, and the rules it says it honours checked, a miss coming
 * back as `unmet`. `run` places a graph as it likes: plain code in an `Effect.sync`, a long iteration in
 * `Kernel.cooperative`, a worker or a Promise awaited.
 */
export const engine = (options: Engine): Engine =>
  Compose.withGroups({ ...options, capabilities: options.capabilities ?? SolverImpl.capabilitiesOf(options) })

/** Engines a host offers by name, for models and files that name one the type does not ship. */
export interface Registry {
  readonly engines: Readonly<Record<string, Engine>>
}

/** Empty by default: each type brings the engines it uses, so a pie never loads a graph layout. */
export class Engines extends /*#__PURE__*/ Context.Reference<Registry>("effect-diagram/Layout/Engines", {
  defaultValue: () => ({ engines: {} })
}) {}

/**
 * Offers engines by name to everything drawn inside, merged over the outer `Engines`: an inner engine wins over an
 * outer one of the same name, and leaving the layer's scope takes the offer back. Offering never chooses; a model or a
 * group names the engine it wants.
 */
export const register = (engines: ReadonlyArray<Engine>): Layer.Layer<never> =>
  Layer.effect(
    Engines,
    Effect.map(Engines, (outer) =>
      Engines.of({
        engines: { ...outer.engines, ...Record.fromIterableBy(engines, (e) => e.name) }
      }))
  )

/** `register` by its first name. */
export const provide: (engines: ReadonlyArray<Engine>) => Layer.Layer<never> = register

/**
 * The solver contract kept by one engine: a request read as a graph (a node another names as its `parent` is a
 * group), the engine run within the fiber's budget, and its placement read back as boxes and polylines.
 * Rule tags the engine does not honour, or honours but missed, come back in `Placed.unhonored`.
 */
export const layerEngine = (engine: Engine): Layer.Layer<Solver.Solver> =>
  Layer.succeed(Solver.Solver, Solver.Solver.of(SolverImpl.solverOf([engine])))

/**
 * The built-in engines as a solver, with any engine offered by name (`register`) in place of a built-in of its name
 * or after them: a request's `kind` names its engine, else it is laid out by `layered`. Pure: no host, no worker.
 */
export const layerBuiltins: Layer.Layer<Solver.Solver> = /*#__PURE__*/ Layer.effect(
  Solver.Solver,
  /*#__PURE__*/ Effect.map(Engines, (registry) =>
    Solver.Solver.of(SolverImpl.markBuiltins(SolverImpl.solverOf([
      ...Array.map(Compose.builtins, (e) => registry.engines[e.name] ?? e),
      ...Array.filter(Record.values(registry.engines), (e) => !Array.some(Compose.builtins, (b) => b.name === e.name))
    ]))))
)

/** One route of `route`: requests `when` holds for go to the solver its `layer` builds. */
export type Route<E = never, R = never> = SolverImpl.Route<E, R>

/**
 * Input routing over solvers: each route's layer built once, and every request sent to exactly one solver, the first
 * route whose `when` holds, else `otherwise`. Together they support what all of them do.
 *
 * @example
 * Layout.route([{ when: (r) => r.nodes.length > 500, layer: Elk.layerElk }], Layout.layerBuiltins)
 */
export const route: <E1 = never, R1 = never, E2 = never, R2 = never>(
  routes: ReadonlyArray<Route<E1, R1>>,
  otherwise: Layer.Layer<Solver.Solver, E2, R2>
) => Layer.Layer<Solver.Solver, E1 | E2, R1 | R2> = SolverImpl.route

/** How `solveAll` runs: how many distinct requests at once, and how many a batch gathers. */
export type SolveAllOptions = SolverImpl.SolveAllOptions

/** Options of `visualGraph`. */
export type VisualGraphOptions = Visuals.GraphOptions

/** Options of `visualTrack`. */
export type VisualTrackOptions = Visuals.TrackOptions
