/**
 * The solver contract (`Solver.Solver`, in the scene package) kept by this package's engines: an engine run in slices
 * on a request read as a graph (`contract.ts` reads both ways), what an engine honestly supports, the built-in
 * engines' mark, and the combinators that pick a solver by input or solve many requests at once.
 *
 * A request's node whose id another node names as its `parent` is a group, laid out round its members as the
 * composer lays groups out; an edge to or from a group has no route here (the built-in engines route node to node).
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Solver from "@effect-diagram/scene/Solver"
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Request from "effect/Request"
import * as RequestResolver from "effect/RequestResolver"
import { placedOf, type Read, read } from "./contract.ts"
import type { EffectEngine, Engine, EngineInfo } from "./layoutTypes.ts"

/** A failure of a solver run, as the contract's typed error. */
const failure = (node: string, detail: string, reason: Solver.LayoutError["reason"] = "SolverFailed") =>
  new Solver.LayoutError({ reason, node, dimensions: [], owners: [], detail })

/** A parent cycle as the contract's `Cycle`: a group nests its members, so a cycle has no place to start. */
export const cycleError = (cycle: ReadonlyArray<string>) =>
  new Solver.LayoutError({
    reason: "Cycle",
    node: cycle[0] ?? "",
    dimensions: [],
    owners: cycle,
    detail: cycle.length === 1
      ? `"${cycle[0]}" is its own parent`
      : `each of ${Array.join(Array.map(cycle, (id) => `"${id}"`), ", ")} is inside the next, and the last in the first`
  })

/** Each node's parent, where the request has a node of that id: a node whose parent is absent goes to the root. */
export const parentsOf = (request: Solver.LayoutRequest): ReadonlyMap<string, string> => {
  const ids = new Set(Array.map(request.nodes, (n) => n.id))
  return new Map(
    Array.flatMap(request.nodes, (n) => n.parent !== undefined && ids.has(n.parent) ? [[n.id, n.parent] as const] : [])
  )
}

/** `id` and its ancestors, nearest first, up to the first that repeats or has no parent. */
const lineage = (
  parents: ReadonlyMap<string, string>,
  id: string,
  seen: ReadonlyArray<string> = []
): ReadonlyArray<string> => {
  const up = parents.get(id)
  const at: ReadonlyArray<string> = [...seen, id]
  return up === undefined || Array.contains(at, up) ? at : lineage(parents, up, at)
}

/** The first node in request order that is its own ancestor, with the nodes of its cycle in parent order. */
export const parentCycle = (request: Solver.LayoutRequest): Option.Option<ReadonlyArray<string>> => {
  const parents = parentsOf(request)
  return Array.findFirst(request.nodes, (n) => {
    const line = lineage(parents, n.id)
    const last = line[line.length - 1]
    return last !== undefined && parents.get(last) === n.id ? Option.some(line) : Option.none()
  })
}

/** Whether an engine waits (`EffectEngine`, its placement from `effect`) rather than runs in slices (`Engine`). */
export const isEffectEngine = (engine: Engine | EffectEngine): engine is EffectEngine => "effect" in engine

/**
 * What an engine supports, in the contract's terms: its own `capabilities` when it says them, else its `honors` (a
 * `Port` as the contract's `PortConstraint` too), and no seeding, reuse or determinism claimed.
 */
export const capabilitiesOf = (engine: EngineInfo): Solver.Capabilities =>
  engine.capabilities ?? {
    // An engine that honours `Port` sides keeps a port's side: the contract's `PortConstraint`.
    honours: new Set([...engine.honors, ...(Array.contains(engine.honors, "Port") ? ["PortConstraint"] : [])]),
    interactive: false,
    incremental: false,
    deterministic: false
  }

/**
 * What several solvers support together, honestly for whichever of them answers: the rules all honour, seeding,
 * reuse and determinism only when all have them, and a node ceiling when any has one (the smallest).
 */
export const meet = (all: ReadonlyArray<Solver.Capabilities>): Solver.Capabilities => {
  const [first, ...rest] = all
  if (first === undefined) return { honours: new Set(), interactive: false, incremental: false, deterministic: true }
  const ceilings = Array.getSomes(Array.map(all, (c) => Option.fromNullishOr(c.maxNodes)))
  return {
    honours: new Set(Array.filter([...first.honours], (tag) => Array.every(rest, (c) => c.honours.has(tag)))),
    interactive: Array.every(all, (c) => c.interactive),
    incremental: Array.every(all, (c) => c.incremental),
    deterministic: Array.every(all, (c) => c.deterministic),
    ...Option.match(Array.head(ceilings), {
      onNone: () => ({}),
      onSome: (head) => ({ maxNodes: Array.reduce(ceilings, head, (a, b) => Math.min(a, b)) })
    })
  }
}

/** Runs an engine on a graph: in slices within the fiber's budget, or by waiting for it. */
const place = (engine: Engine | EffectEngine, request: Read, pool: ReadonlyArray<Engine>) =>
  isEffectEngine(engine)
    ? engine.effect(request.graph, request.spacing)
    : Effect.flatMap(
      Kernel.Budget,
      (budget) =>
        Kernel.sliced(engine.run(request.graph, request.spacing, { engines: pool }), Kernel.limits(budget)).pipe(
          Effect.mapError((over) =>
            failure(
              engine.name,
              `${engine.name} ran past its budget (${over.over} of ${over.max} units)`,
              "NotConverged"
            )
          )
        )
    )

/**
 * A solver over engines: a request goes to the engine its `kind` names, else to the first. It says what all of them
 * support together (`meet`); each placement says which of its own rules its engine missed.
 */
export const solverOf = (
  engines: ReadonlyArray<Engine | EffectEngine>
): Context.Service.Shape<typeof Solver.Solver> => {
  const pool = Array.filter(engines, (e): e is Engine => !isEffectEngine(e))
  return {
    capabilities: meet(Array.map(engines, capabilitiesOf)),
    solve: (request) => {
      const engine = Option.getOrUndefined(
        Option.orElse(Array.findFirst(engines, (e) => e.name === request.kind), () => Array.head(engines))
      )
      if (engine === undefined) return Effect.fail(failure(request.kind, "no engine to solve with", "Unresolved"))
      const cycle = parentCycle(request)
      if (Option.isSome(cycle)) return Effect.fail(cycleError(cycle.value))
      const asked = read(request)
      const honours = capabilitiesOf(engine).honours
      return Effect.map(place(engine, asked, pool), (placed) => placedOf(request, asked.graph, placed, honours))
    }
  }
}

type Shape = Context.Service.Shape<typeof Solver.Solver>

/**
 * The mark of a solver that places as the built-in engines in process do, as data on the solver itself: `true` when
 * every request goes to built-ins (`Layout.layerBuiltins`, or `singlePass`/`route` over built-ins alone), or a
 * per-request predicate for a hybrid `route` (or `singlePass` around one) so built-in branches keep the native path.
 */
const BuiltinsId: unique symbol = /*#__PURE__*/ Symbol.for("~effect-diagram/layout/Builtins")

type BuiltinsMark = true | ((request: Solver.LayoutRequest) => boolean)

const isBuiltinsMark = (u: unknown): u is BuiltinsMark => u === true || typeof u === "function"

const builtinsMark = (solver: Shape): BuiltinsMark | undefined =>
  Predicate.hasProperty(solver, BuiltinsId) && isBuiltinsMark(solver[BuiltinsId]) ? solver[BuiltinsId] : undefined

/**
 * A solver with the built-ins' mark when `builtins` is set, else as it is. The mark is not enumerable: a solver of
 * one's own spread from a marked one (`{ ...solver, solve }`) places by its own `solve`, so it does not inherit it.
 */
const marked = (solver: Shape, builtins: BuiltinsMark | undefined): Shape =>
  builtins === undefined
    ? solver
    : Object.defineProperty({ ...solver }, BuiltinsId, { value: builtins, enumerable: false })

/** Marks a solver as the built-in engines in process. */
export const markBuiltins = (solver: Shape): Shape => marked(solver, true)

/**
 * Whether a solver places as the built-in engines in process do (`markBuiltins`, kept by `singlePass` and `route`).
 * Without `request`, true only when every request goes to built-ins; with `request`, true whenever that request does.
 */
export const isBuiltins = (solver: Shape, request?: Solver.LayoutRequest): boolean => {
  const mark = builtinsMark(solver)
  if (mark === true) return true
  return request !== undefined && mark !== undefined && mark(request)
}

/** One route of `route`: requests `when` holds for go to the solver its `layer` builds. */
export interface Route<E, R> {
  readonly when: (request: Solver.LayoutRequest) => boolean
  readonly layer: Layer.Layer<Solver.Solver, E, R>
}

/** The solver a layer builds, in the layer's scope. */
const built = <E, R>(layer: Layer.Layer<Solver.Solver, E, R>) =>
  Effect.map(Layer.build(layer), (context) => Context.get(context, Solver.Solver))

/**
 * Input routing: each route's layer built once, and every request sent to exactly one solver, the first route whose
 * `when` holds, else `otherwise`. Together they support what all of them do (`meet`).
 */
export const route = <E1, R1, E2, R2>(
  routes: ReadonlyArray<Route<E1, R1>>,
  otherwise: Layer.Layer<Solver.Solver, E2, R2>
): Layer.Layer<Solver.Solver, E1 | E2, R1 | R2> =>
  Layer.effect(
    Solver.Solver,
    Effect.gen(function*() {
      const solvers = yield* Effect.forEach(routes, (r) => Effect.map(built(r.layer), (s) => ({ when: r.when, s })), {
        concurrency: 1
      })
      const fallback = yield* built(otherwise)
      const routed: Shape = {
        capabilities: meet([...Array.map(solvers, (r) => r.s.capabilities), fallback.capabilities]),
        solve: (request) =>
          Option.match(Array.findFirst(solvers, (r) => r.when(request)), {
            onNone: () => fallback.solve(request),
            onSome: (r) => r.s.solve(request)
          })
      }
      const targets = [...Array.map(solvers, (r) => r.s), fallback]
      const mark: BuiltinsMark | undefined = Array.every(targets, (s) => builtinsMark(s) === true)
        ? true
        : Array.some(targets, (s) => builtinsMark(s) !== undefined)
        ? (request) =>
          Option.match(Array.findFirst(solvers, (r) => r.when(request)), {
            onNone: () => isBuiltins(fallback, request),
            onSome: (r) => isBuiltins(r.s, request)
          })
        : undefined
      return Solver.Solver.of(marked(routed, mark))
    })
  )

/**
 * The solver a layer builds, run at most once per distinct request: equal requests (`Equal.equals`, structural on
 * plain data), concurrent or later, share one solve (an `effect/Cache` of up to `capacity` placements).
 */
export const singlePass = <E, R>(
  layer: Layer.Layer<Solver.Solver, E, R>,
  capacity = 256
): Layer.Layer<Solver.Solver, E, R> =>
  Layer.effect(
    Solver.Solver,
    Effect.gen(function*() {
      const inner = yield* built(layer)
      const cache = yield* Cache.make({ capacity, lookup: (request: Solver.LayoutRequest) => inner.solve(request) })
      const cached: Shape = { capabilities: inner.capabilities, solve: (request) => Cache.get(cache, request) }
      return Solver.Solver.of(marked(cached, builtinsMark(inner)))
    })
  )

/** One solve as an `effect/Request`, so a resolver can gather solves into batches. */
class Solve extends Request.Class<
  { readonly request: Solver.LayoutRequest },
  Solver.Placed,
  Solver.LayoutError
> {}

/** How `solveAll` runs: how many distinct requests at once, and how many a batch gathers. */
export interface SolveAllOptions {
  /** Distinct requests in flight at once (default `"unbounded"`). */
  readonly concurrency?: number | "unbounded" | undefined
  /** At most this many solves to a batch (`RequestResolver.batchN`); absent, one batch of all in flight. */
  readonly batch?: number | undefined
}

/**
 * Solves many requests with the solver in context: the distinct ones (`Equal.equals`) concurrently, each once, gathered by a request
 * resolver into batches of at most `batch` whose solves run side by side, every request answered in order.
 */
export const solveAll: (
  requests: ReadonlyArray<Solver.LayoutRequest>,
  options?: SolveAllOptions
) => Effect.Effect<ReadonlyArray<Solver.Placed>, Solver.LayoutError, Solver.Solver> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Layout/solveAll"
)(function*(requests: ReadonlyArray<Solver.LayoutRequest>, options?: SolveAllOptions) {
  const solver = yield* Solver.Solver
  const each = RequestResolver.fromEffect((entry: Request.Entry<Solve>) => solver.solve(entry.request.request))
  const resolver = options?.batch === undefined ? each : RequestResolver.batchN(each, options.batch)
  const distinct = Array.dedupeWith(requests, Equal.equals)
  const solved = yield* Effect.forEach(distinct, (request) => Effect.request(new Solve({ request }), resolver), {
    concurrency: options?.concurrency ?? "unbounded"
  })
  return Array.getSomes(
    Array.map(
      requests,
      (request) =>
        Option.flatMap(Array.findFirstIndex(distinct, (d) => Equal.equals(d, request)), (i) => Array.get(solved, i))
    )
  )
})
