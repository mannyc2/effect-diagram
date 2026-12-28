/**
 * Solvers (`Solver.Solver`): the engines as one, what an engine honestly supports, and the combinators that pick a
 * solver by input or solve many requests at once.
 *
 * Under the sink in effect (`Observe.Current`, read once a solve): an engine reads it for its own
 * rounds and passes; `singlePass` says each lookup's hit or miss (`CacheOp`, cache
 * `layout/solver`); and `solveAll` says each batch it gathers (`WideEvent`, unit `layout/solver/batch`).
 *
 * A solve `singlePass` or `solveAll` hands on runs in a span of its own, linked to the span that asked (`handedOn`),
 * which `Observe.toPerfetto` draws as a flow arrow.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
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
import * as Solver from "../../Solver.ts"
import type { Engine, EngineInfo, Graph } from "./layoutTypes.ts"

type Shape = Context.Service.Shape<typeof Solver.Solver>

/** A failure of a solver run, as the contract's typed error. */
export const failure = (
  node: string,
  detail: string,
  reason: Solver.LayoutError["reason"] = "SolverFailed",
  owners: ReadonlyArray<string> = []
) => new Solver.LayoutError({ reason, node, dimensions: [], owners, detail })

/** A graph's first group inside itself, as the contract's `Cycle`, which names the groups on the way up to it. */
export const cycleIn = ({ groups }: Graph): Solver.LayoutError | undefined => {
  const parentOf = new Map(Array.map(groups, (g) => [g.id, g.parent] as const))
  for (const { id, parent } of groups) {
    const line = [id]
    let up = parent
    for (; up !== undefined && !line.includes(up); up = parentOf.get(up)) line.push(up)
    if (up === id) return failure(id, Array.join([...line, id], " is inside "), "Cycle", line)
  }
  return undefined
}

/** What an engine supports: its own `capabilities` when it says them, else its `honors` and nothing more. */
export const capabilitiesOf = (engine: EngineInfo): Solver.Capabilities =>
  engine.capabilities ??
    { honours: new Set(engine.honors), interactive: false, incremental: false, deterministic: false }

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

/**
 * A solver over engines: a request goes to the engine its `kind` names, else to the first; one past its budget is the
 * contract's `NotConverged`. It says what all of them support together (`meet`), and each placement what its own engine
 * missed, a rule it keeps only in its own sense (`EngineMeta.rough`) with them. `builtin`: they are the built-in
 * engines, so a draw runs its own (`Solve.builtin`).
 */
export const solverOf = (engines: ReadonlyArray<Engine>, builtin?: true): Shape => {
  const solve = (request: Solver.Request): ReturnType<Solver.Solve> => {
    const engine = Option.getOrUndefined(Array.findFirst(engines, (e) => e.name === request.kind)) ?? engines[0]
    if (engine === undefined) return Effect.fail(failure(request.kind, "no engine to solve with", "Unresolved"))
    const cycle = cycleIn(request)
    if (cycle !== undefined) return Effect.fail(cycle)
    const rough = Array.filter(request.rules, (r) => engine.meta?.rough?.includes(r._tag) === true)
    return engine.run(request, request.spacing, { engines }).pipe(
      Effect.map((placed) => rough.length === 0 ? placed : { ...placed, unmet: [...placed.unmet, ...rough] }),
      Effect.catchTag("BudgetExceeded", ({ max, over }) =>
        Effect.fail(
          failure(engine.name, `${engine.name} ran past its budget (${over} of ${max} units)`, "NotConverged")
        ))
    )
  }
  return { capabilities: meet(Array.map(engines, capabilitiesOf)), solve: Object.assign(solve, { builtin }) }
}

/**
 * Whether a solver places as the built-in engines in process do: every request, or the one given. Its `solve` says so
 * (`Solve.builtin`), so a copy of the solver does too, and one with a `solve` of its own does not.
 */
export const isBuiltins = ({ solve: { builtin } }: Shape, request?: Solver.Request): boolean =>
  builtin === true || (request !== undefined && builtin !== undefined && builtin(request))

/** One route of `route`: requests `when` holds for go to the solver its `layer` builds. */
export interface Route<E, R> {
  readonly when: (request: Solver.Request) => boolean
  readonly layer: Layer.Layer<Solver.Solver, E, R>
}

/** The solver a layer builds, in the layer's scope. */
const built = <E, R>(layer: Layer.Layer<Solver.Solver, E, R>) =>
  Effect.map(Layer.build(layer), (context) => Context.get(context, Solver.Solver))

/**
 * Input routing: each route's layer built once, and every request sent to exactly one solver, the first route whose
 * `when` holds, else `otherwise`. Together they support what all of them do (`meet`); for a request, the rules honoured
 * are those of the solver it goes to (`Solve.honours`).
 */
export const route = <E1, R1, E2, R2>(
  routes: ReadonlyArray<Route<E1, R1>>,
  otherwise: Layer.Layer<Solver.Solver, E2, R2>
): Layer.Layer<Solver.Solver, E1 | E2, R1 | R2> =>
  Layer.effect(
    Solver.Solver,
    Effect.gen(function*() {
      const solvers = yield* Effect.forEach(
        routes,
        ({ layer, when }) => Effect.map(built(layer), (s) => ({ when, s })),
        {
          concurrency: 1
        }
      )
      const fallback = yield* built(otherwise)
      const to = (request: Solver.Request) =>
        Option.getOrUndefined(Array.findFirst(solvers, (r) => r.when(request)))?.s ?? fallback
      const all = [...Array.map(solvers, (r) => r.s), fallback]
      const builtin = Array.every(all, (s) => isBuiltins(s)) ||
        ((request: Solver.Request) => isBuiltins(to(request), request))
      const honours = (request: Solver.Request) => {
        const { capabilities, solve } = to(request)
        return solve.honours?.(request) ?? capabilities.honours
      }
      const solve = Object.assign((request: Solver.Request) => to(request).solve(request), { builtin, honours })
      return Solver.Solver.of({ capabilities: meet(Array.map(all, (s) => s.capabilities)), solve })
    })
  )

/** What an answer gives as lists, whatever it places. */
const LISTS = ["x", "y", "routes", "groups", "unmet"] as const

const isList = (u: unknown): boolean => Array.isArray(u) || ArrayBuffer.isView(u)

/**
 * What `solver` answers to `request`. The answer of a service, or of a solver in plain JavaScript, may be none
 * (`{ error: "busy" }`): one without its lists fails by the first it lacks, and one with a line that is no list by that
 * line, so that a plan goes on to its next solver.
 */
export const answerOf = (
  solver: Shape,
  request: Solver.Request
): Effect.Effect<Solver.Placed, Solver.LayoutError> =>
  Effect.flatMap(solver.solve(request), (placed) => {
    const lacks = Array.findFirst(LISTS, (name) => !Predicate.isObject(placed) || !isList(placed[name]))
    if (Option.isSome(lacks)) {
      return Effect.fail(failure(request.kind, `the solver's answer has no list \`${lacks.value}\``, "Unresolved"))
    }
    return Option.match(Array.findFirst(request.edges, (_, i) => i in placed.routes && !isList(placed.routes[i])), {
      onNone: () => Effect.succeed(placed),
      onSome: ({ id }) =>
        Effect.fail(failure(id, "the solver's answer has no list of numbers for its line", "Unresolved"))
    })
  })

/**
 * A solve the solver cache (`by` `"cache"`) or a batch's resolver (`"batch"`) hands to `solver`: in a span of its own,
 * linked to the span the request was asked in, so a trace shows which draw or layout a solve answers. Asked outside a
 * span, or in one the tracer made off (ids `"noop"`), it has none.
 */
const handedOn = (
  solver: Shape,
  request: Solver.Request,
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
 * The solver a layer builds, run at most once per distinct request: equal requests (`Equal.equals`, structural on
 * plain data), concurrent or later, share one solve (`Observe.cache`, of up to `capacity` placements), told by the
 * request's hash.
 */
export const singlePass = <E, R>(
  layer: Layer.Layer<Solver.Solver, E, R>,
  capacity = 256
): Layer.Layer<Solver.Solver, E, R> =>
  Layer.effect(
    Solver.Solver,
    Effect.gen(function*() {
      const inner = yield* built(layer)
      const cached = yield* Observe.cache("layout/solver", {
        capacity,
        lookup: (request: Solver.Request) => handedOn(inner, request, "cache"),
        told: (request) => `${Hash.hash(request)}`,
        failures: "kept"
      })
      const solve = Object.assign(cached, { builtin: inner.solve.builtin, honours: inner.solve.honours })
      return Solver.Solver.of({ capabilities: inner.capabilities, solve })
    })
  )

/** One solve as an `effect/Request`, so a resolver can gather solves into batches. */
class Solve extends Request.Class<
  { readonly request: Solver.Request },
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
  return RequestResolver.makeWith({
    ...inner,
    runAll: (entries, key) =>
      Observe.told(inner.runAll(entries, key), sink, (_, ms) => {
        const lost = Array.filter(entries, (entry) => failed.has(entry.request)).length
        const fields = { batch: count.batches++, size: entries.length, failed: lost, requests: of, max: batch ?? of }
        return { _tag: "WideEvent", unit: "layout/solver/batch", ms, ok: lost === 0, fields }
      })
  })
}

/** The distinct requests (`Equal.equals`), each where it is first met, and each request's place among them. */
const distinctOf = (requests: ReadonlyArray<Solver.Request>) => {
  const places = MutableHashMap.empty<Solver.Request, number>()
  const distinct: Array<Solver.Request> = []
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
  requests: ReadonlyArray<Solver.Request>,
  options?: SolveAllOptions
) => Effect.Effect<ReadonlyArray<Solver.Placed>, Solver.LayoutError, Solver.Solver> = /*#__PURE__*/ Effect.fn(
  "effect-diagram/Layout/solveAll"
)(function*(requests: ReadonlyArray<Solver.Request>, options?: SolveAllOptions) {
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
