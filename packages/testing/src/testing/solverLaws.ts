/**
 * The layout solver laws (specs/05 §2.1, laws 3): the solver in context, and the combinators over it, keep the
 * contract's promises on requests drawn at random. Each runs under any provider of `Solver.Solver`, so
 * `LayerTransparencyLaws.providerSubstitutionLaw` checks every provider with them.
 *
 * - `effectEngineSinglePassLaw`: the solver in context made to wait (an async mock over it, counting), behind
 *   `Layout.singlePass` and asked by `Layout.solveAll` for sibling requests with repeats, then again: it runs once
 *   per distinct request, several at a time, in batches too, and every request gets its own answer.
 * - `capabilitiesHonestLaw`: every rule in `capabilities.honours` asked here (`Pin`, `Order`, `Rank`, `Port`) holds of
 *   the placement, unreported; every one outside it is kept, or reported in `unmet` or `problems` (a solver over
 *   several engines says what all of them honour, and a placement what its own engine missed). An `Order` is asked of
 *   the first rank and of a rank alone, as well as of one below another.
 * - `routeTotalLaw`: `Layout.route` over counting copies of the solver sends every request to exactly one of them,
 *   the first route whose `when` holds, else the fallback, and supports no more than the fallback does.
 *
 * Each law checks a guide request first and then `runs` (50 unless given) drawn with `effect/Arbitrary`; a failure
 * carries the shrunk counterexample and the token that replays it (`LawResult`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import { broken, check } from "../internal/testing/run.ts"
import { int } from "../internal/testing/schemas.ts"
import type { CheckOptions, LawError } from "./models.ts"

/** How a solver law runs: how many requests it draws, from which seed, and a replay token. */
export type SolverLawOptions = CheckOptions

/** How far a placed coordinate may be from where a rule puts it. */
const EPSILON = 0.5

const BoxSchema = /*#__PURE__*/ Schema.Struct({ w: /*#__PURE__*/ int(10, 80), h: /*#__PURE__*/ int(10, 60) })

const ShapeSchema = /*#__PURE__*/ Schema.Struct({
  boxes: /*#__PURE__*/ Schema.Array(BoxSchema).check(
    /*#__PURE__*/ Schema.isMinLength(3),
    /*#__PURE__*/ Schema.isMaxLength(6)
  ),
  across: /*#__PURE__*/ Schema.Boolean,
  pin: /*#__PURE__*/ Schema.Struct({ x: /*#__PURE__*/ int(0, 240), y: /*#__PURE__*/ int(0, 240) }),
  side: /*#__PURE__*/ Schema.Literals(["top", "right", "bottom", "left"])
})
type Shape = typeof ShapeSchema.Type

const GUIDE: Shape = {
  boxes: [{ w: 40, h: 20 }, { w: 30, h: 50 }, { w: 20, h: 20 }, { w: 50, h: 30 }],
  across: false,
  pin: { x: 120, y: 80 },
  side: "bottom"
}

type Tag = "Pin" | "Order" | "Rank" | "Port"
const TAGS: ReadonlyArray<Tag> = ["Pin", "Order", "Rank", "Port"]

/** A request's nodes `n0`, `n1`, … with the drawn sizes, and the flow (`TB`, or `LR` when `across`). */
const base = (s: Shape, kind = "layered"): Solver.Request => ({
  kind,
  spacing: { node: 32, rank: 48, edge: 16 },
  direction: s.across ? "LR" : "TB",
  nodes: Array.map(s.boxes, (b, i) => ({ id: idOf(i), width: b.w, height: b.h })),
  edges: [],
  groups: [],
  rules: []
})

type Edges = Solver.Request["edges"]
const idOf = (i: number): string => `n${i}`
/** An edge into each node after `n0`, up to `count` nodes, from the one `from` says. */
const into = (count: number, from: (i: number) => number): Edges =>
  count < 2 ? [] : Array.map(Array.range(1, count - 1), (i) => ({ id: `e${i}`, from: idOf(from(i)), to: idOf(i) }))
const chain = (count: number): Edges => into(count, Number.decrement)

/** A request that asks one rule, which an engine that honours it can keep, and how a placement misses it, if it does. */
interface Ask {
  readonly request: Solver.Request
  readonly miss: (placed: Solver.Placed) => string | undefined
}

const near = (a: number | undefined, b: number | undefined): boolean => Math.abs((a ?? NaN) - (b ?? NaN)) <= EPSILON

const OUT = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] } as const

/** What is asked of each tag, over the drawn shape. */
const asks = (s: Shape): Readonly<Record<Tag, ReadonlyArray<Ask>>> => {
  const count = s.boxes.length
  const last = count - 1
  const ask = (edges: Edges, rule: Layout.Rule, miss: Ask["miss"]): Ask => ({
    request: { ...base(s), edges, rules: [rule] },
    miss
  })
  /** Each node's middle along the flow, and along its rank. */
  const flow = (placed: Solver.Placed) => (s.across ? placed.x : placed.y)
  const rank = (placed: Solver.Placed) => (s.across ? placed.y : placed.x)
  // The nodes after `n0`, last first, in the rank below it, in the first rank (each a line into it), and in one alone.
  const order = Array.reverse(Array.range(1, last))
  const below = into(count, () => 0)
  const above = Array.map(below, (e) => ({ ...e, from: e.to, to: e.from }))
  const [vx, vy] = OUT[s.side]
  /** Whether the point at `j` of a route is on the side of the node `i` the rule names. */
  const onSide = (placed: Solver.Placed, i: number, route: Float64Array | undefined, j: number) => {
    const box = s.boxes[i] ?? { w: NaN, h: NaN }
    const dx = (route?.at(j) ?? NaN) - (placed.x[i] ?? NaN)
    const dy = (route?.at(j + 1) ?? NaN) - (placed.y[i] ?? NaN)
    return vx === 0
      ? near(dy, (vy * box.h) / 2) && Math.abs(dx) <= box.w / 2 + EPSILON
      : near(dx, (vx * box.w) / 2) && Math.abs(dy) <= box.h / 2 + EPSILON
  }
  return {
    Pin: [
      ask(
        chain(count),
        { _tag: "Pin", part: idOf(1), ...s.pin },
        ({ x, y }) =>
          near(x[1], s.pin.x) && near(y[1], s.pin.y)
            ? undefined
            : `n1 pinned at ${s.pin.x},${s.pin.y} was placed at ${x[1]},${y[1]}`
      )
    ],
    Order: Array.map(
      [below, above, []],
      (edges) =>
        ask(edges, { _tag: "Order", targets: Array.map(order, idOf), axis: "across" }, (placed) => {
          const at = Array.map(order, (i) => rank(placed)[i] ?? NaN)
          return Array.every(at, (p, i) => i === 0 || p > (at[i - 1] ?? NaN))
            ? undefined
            : `ordered nodes placed at ${Array.join(Array.map(at, String), ", ")} along their rank`
        })
    ),
    Rank: [
      ask(chain(last), { _tag: "Rank", targets: [idOf(1), idOf(last)], rank: "same" }, (placed) => {
        const a = flow(placed)[1]
        const b = flow(placed)[last]
        return near(a, b) ? undefined : `n1 and ${idOf(last)} in one rank placed at ${a} and ${b} along the flow`
      }),
      ask(
        chain(last),
        { _tag: "Rank", targets: [idOf(last)], rank: "last" },
        (placed) =>
          flow(placed).every((p) => p <= (flow(placed)[last] ?? NaN) + EPSILON)
            ? undefined
            : `${idOf(last)} in the last rank is not last along the flow`
      )
    ],
    Port: [ask(chain(count), {
      _tag: "Port",
      lines: Array.map(chain(count), (e) => e.id),
      end: "both",
      side: s.side
    }, (placed) => {
      const off = Array.filter(Array.range(1, last), (i) => {
        const route = placed.routes[i - 1]
        return !onSide(placed, i - 1, route, 0) || !onSide(placed, i, route, -2)
      })
      return off.length === 0
        ? undefined
        : `lines off the ${s.side} sides of their nodes: ${Array.join(Array.map(off, (i) => `e${i}`), ", ")}`
    })]
  }
}

/** Whether a placement says it missed the one rule it was asked. */
const said = ({ problems = [], unmet }: Solver.Placed): boolean =>
  unmet.length > 0 || Array.some(problems, (p) => p.code === "unhonored")

/** A solve whose failure is the law's: the request it failed on and why. */
const solved = (request: Solver.Request) =>
  Effect.catchTag(Solver.solve(request), "LayoutError", (e) => broken(request, `the solver failed: ${e.message}`))

/**
 * Every rule the solver in context says it honours holds of its placement of a request asking it, and is not reported;
 * every one it does not say it honours is kept, or reported: none is dropped silently.
 */
export const capabilitiesHonestLaw = (
  options?: SolverLawOptions
): Effect.Effect<void, LawError, Solver.Solver> =>
  check("capabilitiesHonest", Arbitrary.schema(ShapeSchema), [GUIDE], (s) =>
    Effect.gen(function*() {
      const { honours } = (yield* Solver.Solver).capabilities
      const asked = asks(s)
      for (const tag of TAGS) {
        for (const { miss, request } of asked[tag]) {
          const placed = yield* solved(request)
          const missed = miss(placed)
          const fault = !honours.has(tag)
            ? missed !== undefined && !said(placed) ? `${tag} was neither kept nor reported` : undefined
            : said(placed)
            ? `${tag} is honoured but was reported`
            : missed === undefined
            ? undefined
            : `${tag} is honoured but ${missed}`
          if (fault !== undefined) return yield* broken({ tag, shape: s }, fault)
        }
      }
    }), options)

/** What the counting copies of a solver saw: solves begun, solves at once now, and the most at once. */
interface Counts {
  readonly calls: Ref.Ref<number>
  readonly now: Ref.Ref<number>
  readonly most: Ref.Ref<number>
}

/** The solver in context, made to wait before each solve (an async mock over it), counting what it is asked. */
const counting = (counts: Counts): Layer.Layer<Solver.Solver, never, Solver.Solver> =>
  Layer.effect(
    Solver.Solver,
    Effect.map(Solver.Solver, (inner) =>
      Solver.Solver.of({
        capabilities: inner.capabilities,
        solve: (request) =>
          Effect.gen(function*() {
            yield* Ref.update(counts.calls, Number.increment)
            const now = yield* Ref.updateAndGet(counts.now, Number.increment)
            yield* Ref.update(counts.most, (n) => Math.max(n, now))
            yield* Effect.yieldNow
            return yield* inner.solve(request)
          }).pipe(Effect.ensuring(Ref.update(counts.now, Number.decrement)))
      }))
  )

const SiblingsSchema = /*#__PURE__*/ Schema.Struct({
  shape: ShapeSchema,
  picks: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ int(0, 3)).check(
    /*#__PURE__*/ Schema.isMinLength(2),
    /*#__PURE__*/ Schema.isMaxLength(10)
  ),
  batch: /*#__PURE__*/ int(1, 4)
})
type Siblings = typeof SiblingsSchema.Type

const SIBLINGS: Siblings = { shape: GUIDE, picks: [0, 1, 0, 2, 1, 3], batch: 2 }

/** Sibling requests: the `picks`th of four distinct requests over the shape, repeats and all. */
const siblingsOf = (s: Siblings): ReadonlyArray<Solver.Request> =>
  Array.map(s.picks, (k) => ({ ...base(s.shape), edges: chain(Math.min(s.shape.boxes.length, k + 1)) }))

/**
 * The solver in context, made to wait and counted, behind `Layout.singlePass`: `Layout.solveAll` over sibling
 * requests with repeats, in batches of `batch` and then all at once, solves each distinct request once in all, more
 * than one at a time when there are several, and answers each request as the solver does on its own.
 */
export const effectEngineSinglePassLaw = (
  options?: SolverLawOptions
): Effect.Effect<void, LawError, Solver.Solver> =>
  check("effectEngineSinglePass", Arbitrary.schema(SiblingsSchema), [SIBLINGS], (s) =>
    Effect.gen(function*() {
      const requests = siblingsOf(s)
      const distinct = Array.dedupeWith(requests, Equal.equals)
      const alone = yield* Effect.forEach(distinct, solved, { concurrency: 1 })
      const counts: Counts = { calls: yield* Ref.make(0), now: yield* Ref.make(0), most: yield* Ref.make(0) }
      const [batched, again] = yield* Effect.gen(function*() {
        const first = yield* Layout.solveAll(requests, { batch: s.batch })
        return [first, yield* Layout.solveAll(requests)] as const
      }).pipe(
        // @effect-diagnostics-next-line strictEffectProvide:off -- the law's own solver, built for this request alone
        Effect.provide(Layout.singlePass(counting(counts))),
        Effect.catchTag("LayoutError", (e) => broken(s, `the solver failed: ${e.message}`))
      )
      const calls = yield* Ref.get(counts.calls)
      const most = yield* Ref.get(counts.most)
      if (calls !== distinct.length) {
        return yield* broken(s, `${calls} solves for ${distinct.length} distinct requests`)
      }
      if (distinct.length > 1 && most < 2) {
        return yield* broken(s, `${distinct.length} distinct sibling requests were solved one at a time`)
      }
      // Without the labels' middles: a line with no label has `NaN` there, which `Equal` holds equal to nothing.
      const read = (placed: Solver.Placed | undefined) => ({ ...placed, labels: undefined })
      const wrong = Array.findFirstIndex(requests, (request, i) => {
        const own = Option.getOrUndefined(Array.findFirstIndex(distinct, (d) => Equal.equals(d, request)))
        const expected = own === undefined ? undefined : read(alone[own])
        return !Equal.equals(read(batched[i]), expected) || !Equal.equals(read(again[i]), expected)
      })
      if (Option.isSome(wrong)) return yield* broken(s, `request ${wrong.value} got another request's answer`)
    }), options)

const RoutedSchema = /*#__PURE__*/ Schema.Array(
  /*#__PURE__*/ Schema.Struct({ shape: ShapeSchema, kind: /*#__PURE__*/ Schema.Literals(["layered", "tree", "grid"]) })
).check(/*#__PURE__*/ Schema.isMinLength(1), /*#__PURE__*/ Schema.isMaxLength(6))
type Routed = typeof RoutedSchema.Type

/** The guide shape with three nodes: below `route`'s size threshold. */
const SMALL: Shape = {
  boxes: [{ w: 40, h: 20 }, { w: 30, h: 50 }, { w: 20, h: 20 }],
  across: false,
  pin: { x: 120, y: 80 },
  side: "bottom"
}

const ROUTED: Routed = [{ shape: GUIDE, kind: "tree" }, { shape: SMALL, kind: "tree" }, { shape: SMALL, kind: "grid" }]

/** Which solver `route`'s routes send a request to: big ones first, then trees, else the fallback (2). */
const expectedRoute = (request: Solver.Request): number =>
  request.nodes.length >= 4 ? 0 : request.kind === "tree" ? 1 : 2

/**
 * `Layout.route` over three counting copies of the solver in context (requests of four nodes or more, then trees,
 * else the fallback) sends every request to exactly one of them, the first route whose `when` holds, and supports no
 * more than the fallback does.
 */
export const routeTotalLaw = (options?: SolverLawOptions): Effect.Effect<void, LawError, Solver.Solver> =>
  check("routeTotal", Arbitrary.schema(RoutedSchema), [ROUTED], (routed) =>
    Effect.gen(function*() {
      const counter = Effect.map(
        Effect.all([Ref.make(0), Ref.make(0), Ref.make(0)], { concurrency: 1 }),
        ([calls, now, most]): Counts => ({ calls, now, most })
      )
      const counts = [yield* counter, yield* counter, yield* counter] as const
      const routes = Layout.route([
        { when: (r) => r.nodes.length >= 4, layer: counting(counts[0]) },
        { when: (r) => r.kind === "tree", layer: counting(counts[1]) }
      ], counting(counts[2]))
      const fallback = (yield* Solver.Solver).capabilities
      yield* Effect.gen(function*() {
        const { honours } = (yield* Solver.Solver).capabilities
        const extra = Array.filter([...honours], (tag) => !fallback.honours.has(tag))
        if (extra.length > 0) {
          return yield* broken(routed, `the routes claim ${Array.join(extra, ", ")} beyond the fallback`)
        }
        for (const { kind, shape } of routed) {
          const request = base(shape, kind)
          const before = yield* Effect.forEach(counts, (c) => Ref.get(c.calls), { concurrency: 1 })
          yield* solved(request)
          const after = yield* Effect.forEach(counts, (c) => Ref.get(c.calls), { concurrency: 1 })
          const hit = Array.filter(Array.range(0, 2), (i) => (after[i] ?? 0) !== (before[i] ?? 0))
          if (hit.length !== 1 || hit[0] !== expectedRoute(request)) {
            return yield* broken(
              { kind, nodes: request.nodes.length },
              `went to solvers [${Array.join(Array.map(hit, String), ", ")}], not ${expectedRoute(request)}`
            )
          }
        }
        // @effect-diagnostics-next-line strictEffectProvide:off -- the law's own routes, built for these requests alone
      }).pipe(Effect.provide(routes))
    }), options)
