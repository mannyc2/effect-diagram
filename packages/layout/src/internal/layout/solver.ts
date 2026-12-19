/**
 * The solver contract (`Solver.Solver`, in the scene package) kept by this package's engines: an engine run
 * on a request read as a graph (`contract.ts` reads both ways), what an engine honestly supports, the built-in
 * engines' mark, and the combinators that pick a solver by input or solve many requests at once.
 *
 * A request's node whose id another node names as its `parent` is a group, laid out round its members as the
 * composer lays groups out; an edge to or from a group has no route here (the built-in engines route node to node).
 *
 * Under the sink in effect (`Observe.Current`, read once a solve): an engine reads it for its own
 * rounds and passes; `singlePass` says each lookup's hit or miss (`CacheOp`, cache
 * `layout/solver`); and `solveAll` says each batch it gathers (`WideEvent`, unit `layout/solver/batch`).
 *
 * A solve `singlePass` or `solveAll` hands on runs in a span of its own, linked to the span that asked (`handedOn`),
 * which `Observe.toPerfetto` draws as a flow arrow.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Solver from "@effect-diagram/scene/Solver"
import * as Array from "effect/Array"
import * as Cache from "effect/Cache"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import { memoize } from "effect/Function"
import * as Hash from "effect/Hash"
import * as Layer from "effect/Layer"
import * as MutableHashMap from "effect/MutableHashMap"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Request from "effect/Request"
import * as RequestResolver from "effect/RequestResolver"
import * as Tracer from "effect/Tracer"
import { placedOf, type Read, read } from "./contract.ts"
import type { Engine, EngineInfo } from "./layoutTypes.ts"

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

/** Runs an engine on a graph within the fiber's budget: past it, the contract's `NotConverged`. */
const place = (engine: Engine, request: Read, pool: ReadonlyArray<Engine>) =>
  Effect.catchTag(
    engine.run(request.graph, request.spacing, { engines: pool }),
    "BudgetExceeded",
    (over) =>
      Effect.fail(
        failure(
          engine.name,
          `${engine.name} ran past its budget (${over.over} of ${over.max} units)`,
          "NotConverged"
        )
      )
  )

/**
 * A solver over engines: a request goes to the engine its `kind` names, else to the first. It says what all of them
 * support together (`meet`); each placement says which of its own rules its engine missed.
 */
export const solverOf = (engines: ReadonlyArray<Engine>): Context.Service.Shape<typeof Solver.Solver> => ({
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
    return Effect.map(place(engine, asked, engines), (placed) => placedOf(request, asked.graph, placed, honours))
  }
})

type Shape = Context.Service.Shape<typeof Solver.Solver>

/**
 * The mark of a solver that places as the built-in engines in process do, as data on the solver itself: the `solve` it
 * vouches for, and `for`: `true` when every request goes to built-ins (`Layout.layerBuiltins`, or `singlePass`/`route`
 * over built-ins alone), or a per-request predicate for a hybrid `route` (or `singlePass` around one) so built-in
 * branches keep the native path.
 */
const BuiltinsId: unique symbol = /*#__PURE__*/ Symbol.for("~effect-diagram/layout/Builtins")

type BuiltinsMark = true | ((request: Solver.LayoutRequest) => boolean)

const isBuiltinsMark = (u: unknown): u is BuiltinsMark => u === true || typeof u === "function"

/**
 * What a solver's mark says, while the solver still solves by the `solve` it was marked with: a copy of it is the
 * built-ins too, and a solver of one's own made from it (`{ ...solver, solve }`) is not.
 */
const builtinsMark = (solver: Shape): BuiltinsMark | undefined => {
  const mark = Predicate.hasProperty(solver, BuiltinsId) ? solver[BuiltinsId] : undefined
  return Predicate.hasProperty(mark, "solve") && mark.solve === solver.solve &&
      Predicate.hasProperty(mark, "for") && isBuiltinsMark(mark.for)
    ? mark.for
    : undefined
}

/** A solver with the built-ins' mark when `builtins` is set, else as it is. */
const marked = (
  solver: Shape,
  builtins: BuiltinsMark | undefined
): Shape & { readonly [BuiltinsId]?: { readonly solve: Shape["solve"]; readonly for: BuiltinsMark } } =>
  builtins === undefined ? solver : { ...solver, [BuiltinsId]: { solve: solver.solve, for: builtins } }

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
 * A solve the solver cache (`by` `"cache"`) or a batch's resolver (`"batch"`) hands to `solver`: in a span of its own,
 * linked to the span the request was asked in, so a trace shows which draw or layout a solve answers. Asked outside a
 * span, or in one the tracer made off (ids `"noop"`), it has none.
 */
const handedOn = (
  solver: Shape,
  request: Solver.LayoutRequest,
  by: "cache" | "batch"
): Effect.Effect<Solver.Placed, Solver.LayoutError> =>
  Effect.withFiber((fiber) => {
    const caller = Context.getOrUndefined(fiber.context, Tracer.ParentSpan)
    if (caller === undefined || caller.spanId === "noop") return solver.solve(request)
    return Effect.withSpan(solver.solve(request), "effect-diagram/Layout/solve", {
      links: [{ span: caller, attributes: { "ed.link": "layout.solver" } }],
      attributes: { "solver.by": by, "solver.kind": request.kind, "solver.nodes": request.nodes.length },
      captureStackTrace: false
    })
  })

/**
 * A lookup asked under a sink that takes `CACHE`: the sink, bound to the asker's span, and whether the solve it waits
 * for is the one its own lookup started (`missed`), not one the cache held or had in flight.
 */
interface Asking {
  readonly sink: Observe.Sink
  missed: boolean
}

/** The lookup asking, as the solve its miss starts sees it: none outside one, or under no sink that takes `CACHE`. */
class Asked extends /*#__PURE__*/ Context.Reference<Asking | undefined>(
  "effect-diagram/Layout/solver/Asked",
  { defaultValue: () => undefined }
) {}

/** A request's cache key as the sink is told it: its hash. */
const keyOf = (request: Solver.LayoutRequest): string => `${Hash.hash(request)}`

/**
 * The solve a cache miss starts, run once for every lookup that asks for the request while it runs: said a miss to
 * the sink of the lookup that started it, which is no hit then. What it solves with sees no asker of its own.
 */
const solveMissed = (inner: Shape, request: Solver.LayoutRequest): Effect.Effect<Solver.Placed, Solver.LayoutError> =>
  Effect.withFiber((fiber) => {
    const asking = fiber.getRef(Asked)
    if (asking === undefined) return handedOn(inner, request, "cache")
    asking.missed = true
    asking.sink.emit({ _tag: "CacheOp", cache: "layout/solver", op: "miss", key: keyOf(request) })
    return Effect.provideService(handedOn(inner, request, "cache"), Asked, undefined)
  })

/**
 * A lookup in a solver's cache, said to the sink in effect when it takes `CACHE`: a miss when it started the solve
 * (said by the solve, `solveMissed`), else a hit (the cache held the request, solved or being solved), said once the
 * lookup ends, keyed by the request's hash. The cache decides which in one step, so lookups at once are told as the
 * cache answered them: one miss, the rest hits.
 */
const lookup = (
  cache: Cache.Cache<Solver.LayoutRequest, Solver.Placed, Solver.LayoutError>,
  request: Solver.LayoutRequest
) =>
  Effect.flatMap(Observe.bound(Observe.CACHE), (sink) => {
    if (sink === undefined) return Cache.get(cache, request)
    const asking: Asking = { sink, missed: false }
    return Effect.onExitPrimitive(Effect.provideService(Cache.get(cache, request), Asked, asking), () => {
      if (!asking.missed) sink.emit({ _tag: "CacheOp", cache: "layout/solver", op: "hit", key: keyOf(request) })
      return undefined
    })
  })

/**
 * The solver a layer builds, run at most once per distinct request: equal requests (`Equal.equals`, structural on
 * plain data), concurrent or later, share one solve (an `effect/Cache` of up to `capacity` placements). Each lookup
 * says its hit or miss to a sink that takes `CACHE`.
 */
export const singlePass = <E, R>(
  layer: Layer.Layer<Solver.Solver, E, R>,
  capacity = 256
): Layer.Layer<Solver.Solver, E, R> =>
  Layer.effect(
    Solver.Solver,
    Effect.gen(function*() {
      const inner = yield* built(layer)
      const cache = yield* Cache.make({
        capacity,
        lookup: (request: Solver.LayoutRequest) => solveMissed(inner, request)
      })
      const cached: Shape = { capabilities: inner.capabilities, solve: (request) => lookup(cache, request) }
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
  /** Distinct requests in flight at once (default 8, or `batch` when that is more, so that a batch can fill). */
  readonly concurrency?: number | "unbounded" | undefined
  /** At most this many solves to a batch (`RequestResolver.batchN`); absent, one batch of all in flight. */
  readonly batch?: number | undefined
}

/** How many distinct requests `solveAll` has in flight at once when it is not told: solves are compute, not waiting. */
const IN_FLIGHT = 8

/** The fiber's clock's time, in ms by its monotonic reading (a `TestClock` sets it). */
export const millis = /*#__PURE__*/ Effect.clockWith((clock) =>
  Effect.sync(() => Number(clock.monotonicTimeNanosUnsafe()) / 1_000_000)
)

/** A resolver gathering at most `batch` solves to a batch, else all in flight. */
const batched = (
  each: RequestResolver.RequestResolver<Solve>,
  batch: number | undefined
): RequestResolver.RequestResolver<Solve> => (batch === undefined ? each : RequestResolver.batchN(each, batch))

/**
 * The resolver that solves by a solver, made once for each: every entry solves in its own asker's context, so calls
 * share it. A call that tells a sink of its batches has one of its own (`toldResolver`), which counts them.
 */
const resolverOf: (solver: Shape) => RequestResolver.RequestResolver<Solve> = /*#__PURE__*/ memoize((solver: Shape) =>
  RequestResolver.fromEffect((entry: Request.Entry<Solve>) => handedOn(solver, entry.request.request, "batch"))
)

/**
 * A solver's resolver telling `sink` of each batch it runs (`WideEvent`, unit `layout/solver/batch`): its number, its size
 * and the solves in it that failed, among `of` distinct requests at most `max` to a batch; ok when none failed, in ms
 * by the fiber's clock.
 */
const toldResolver = (
  solver: Shape,
  sink: Observe.Sink,
  batch: number | undefined,
  of: number
): RequestResolver.RequestResolver<Solve> => {
  const failed = new Set<Solve>()
  const count = { batches: 0 }
  const inner = batched(
    RequestResolver.fromEffect((entry) =>
      Effect.onError(
        handedOn(solver, entry.request.request, "batch"),
        () => Effect.sync(() => failed.add(entry.request))
      )
    ),
    batch
  )
  return RequestResolver.around(inner, () => millis, (entries, start) =>
    Effect.map(millis, (end) => {
      const lost = Array.filter(entries, (entry) => failed.has(entry.request)).length
      const fields = { batch: count.batches++, size: entries.length, failed: lost, requests: of, max: batch ?? of }
      sink.emit({ _tag: "WideEvent", unit: "layout/solver/batch", ms: end - start, ok: lost === 0, fields })
    }))
}

/** The distinct requests (`Equal.equals`), each where it is first met, and each request's place among them. */
const distinctOf = (requests: ReadonlyArray<Solver.LayoutRequest>) => {
  const places = MutableHashMap.empty<Solver.LayoutRequest, number>()
  const distinct: Array<Solver.LayoutRequest> = []
  const at = Array.map(requests, (request) =>
    Option.getOrElse(MutableHashMap.get(places, request), () => {
      const place = distinct.push(request) - 1
      MutableHashMap.set(places, request, place)
      return place
    }))
  return { distinct, at }
}

/**
 * Solves many requests with the solver in context: the distinct ones (`Equal.equals`) up to `concurrency` at once, each
 * once, gathered by a request resolver into batches of at most `batch` whose solves run side by side, every request
 * answered in order. Each batch is said to a sink that takes `WIDE`, read once where the solves start.
 */
export const solveAll: (
  requests: ReadonlyArray<Solver.LayoutRequest>,
  options?: SolveAllOptions
) => Effect.Effect<ReadonlyArray<Solver.Placed>, Solver.LayoutError, Solver.Solver> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Layout/solveAll"
)(function*(requests: ReadonlyArray<Solver.LayoutRequest>, options?: SolveAllOptions) {
  const solver = yield* Solver.Solver
  const sink = yield* Observe.bound(Observe.WIDE)
  const { at, distinct } = distinctOf(requests)
  const batch = options?.batch
  const resolver = sink === undefined
    ? batched(resolverOf(solver), batch)
    : toldResolver(solver, sink, batch, distinct.length)
  const solved = yield* Effect.forEach(distinct, (request) => Effect.request(new Solve({ request }), resolver), {
    concurrency: options?.concurrency ?? (batch !== undefined && batch > IN_FLIGHT ? batch : IN_FLIGHT)
  })
  return Array.getSomes(Array.map(at, (place) => Array.get(solved, place)))
})
