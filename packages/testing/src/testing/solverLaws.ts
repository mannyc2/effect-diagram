/**
 * The layout solver laws (specs/05 §2.1, laws 3): the solver in context, and the combinators over it, keep the
 * contract's promises on requests drawn at random. Each runs under any provider of `Solver.Solver`, so
 * `LayerTransparencyLaws.providerSubstitutionLaw` checks every provider with them.
 *
 * - `effectEngineSinglePassLaw`: the solver in context made to wait (an async mock over it, counting), behind
 *   `Layout.singlePass` and asked by `Layout.solveAll` for sibling requests with repeats, then again: it runs once
 *   per distinct request, several at a time, in batches too, and every request gets its own answer.
 * - `capabilitiesHonestLaw`: every contract tag in `capabilities.honours` (`Pin`, `Order`, `Rank`,
 *   `PortConstraint`) holds of the placement, unreported; every one outside it is kept or reported in `unhonored`
 *   (a solver over several engines says what all of them honour, and a placement what its own engine missed). An
 *   `Order` is asked of the first rank and of a rank alone, as well as of one below another.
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
import * as Solver from "@effect-diagram/scene/Solver"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import { broken, check } from "../internal/testing/run.ts"
import { int } from "../internal/testing/schemas.ts"
import type { CheckOptions, LawResult } from "./models.ts"

/** How a solver law runs: how many requests it draws, from which seed, and a replay token. */
export type SolverLawOptions = CheckOptions

/** How far a placed coordinate may be from where a rule puts it. */
const EPSILON = 0.5

/** A request's rule that ranks its nodes, told by tag; the guard is taken from the proxy once, here. */
const { $is: isLayoutRule } = /*#__PURE__*/ Data.taggedEnum<Solver.LayoutRule>()
const isRank = /*#__PURE__*/ isLayoutRule("Rank")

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

type Side = Shape["side"]
type Tag = Solver.LayoutRule["_tag"]
const TAGS: ReadonlyArray<Tag> = ["Pin", "Order", "Rank", "PortConstraint"]

/** A request's nodes `n0`, `n1`, … with the drawn sizes, and the flow (`TB`, or `LR` when `across`). */
const base = (s: Shape, kind = "layered"): Solver.LayoutRequest => ({
  kind,
  direction: s.across ? "LR" : "TB",
  nodes: Array.map(s.boxes, (b, i) => ({ id: `n${i}`, width: b.w, height: b.h })),
  edges: []
})

const idOf = (i: number): string => `n${i}`
const last = (s: Shape): number => s.boxes.length - 1
const chain = (count: number): ReadonlyArray<Solver.LayoutEdge> =>
  count < 2 ? [] : Array.map(Array.range(1, count - 1), (i) => ({ id: `e${i}`, from: idOf(i - 1), to: idOf(i) }))

/** Edges from `n0` to every other node: one rank of siblings below it. */
const fan = (count: number): ReadonlyArray<Solver.LayoutEdge> =>
  count < 2 ? [] : Array.map(Array.range(1, count - 1), (i) => ({ id: `e${i}`, from: idOf(0), to: idOf(i) }))

/** The nodes after `n0`, last first: the order an `Order` rule asks of them. */
const ordered = (s: Shape): ReadonlyArray<string> => Array.reverse(Array.map(Array.range(1, last(s)), idOf))

/** A placed node's centre along the flow (`flow`) or along its rank. */
const centre = (placed: Solver.Placed, id: string, s: Shape, flow: boolean): number => {
  const box = placed.nodes[id]?.box
  if (box === undefined) return globalThis.Number.NaN
  return flow === s.across ? box.x + box.width / 2 : box.y + box.height / 2
}

/**
 * The requests that ask `tag`, each satisfiable by an engine that honours it. An order across a rank is asked of the
 * rank below `n0`, of the first rank (each of them a line into `n0`, above it), and of a rank alone (no lines).
 */
const asking = (tag: Tag, s: Shape): ReadonlyArray<Solver.LayoutRequest> => {
  if (tag === "Order") {
    const rules: ReadonlyArray<Solver.LayoutRule> = [{ _tag: "Order", nodes: ordered(s) }]
    const below = fan(s.boxes.length)
    return [
      { ...base(s), edges: below, rules },
      { ...base(s), edges: Array.map(below, (e) => ({ ...e, from: e.to, to: e.from })), rules },
      { ...base(s), rules }
    ]
  }
  return tag === "Rank"
    ? [
      {
        ...base(s),
        edges: chain(s.boxes.length - 1),
        rules: [{ _tag: "Rank", nodes: [idOf(1), idOf(last(s))], relation: "same" }]
      },
      {
        ...base(s),
        edges: chain(s.boxes.length - 1),
        rules: [{ _tag: "Rank", nodes: [idOf(last(s))], relation: "max" }]
      }
    ]
    : [one(tag, s)]
}

const one = (tag: Exclude<Tag, "Rank" | "Order">, s: Shape): Solver.LayoutRequest => {
  const r = base(s)
  const n = s.boxes.length
  switch (tag) {
    case "Pin":
      return { ...r, edges: chain(n), rules: [{ _tag: "Pin", node: idOf(1), at: s.pin }] }
    case "PortConstraint":
      return {
        ...r,
        nodes: Array.map(r.nodes, (node) => ({ ...node, ports: [{ id: "p", side: s.side }] })),
        edges: Array.map(chain(n), (e) => ({ ...e, fromPort: "p", toPort: "p" })),
        rules: Array.map(r.nodes, (node) => ({ _tag: "PortConstraint", node: node.id, mode: "FIXED_SIDE" }))
      }
  }
}

/** Whether the placement keeps the rule `request` asked of `tag`; a message saying how not, else none. */
const kept = (tag: Tag, s: Shape, request: Solver.LayoutRequest, placed: Solver.Placed): Option.Option<string> => {
  const near = (a: number, b: number) => Math.abs(a - b) <= EPSILON
  switch (tag) {
    case "Pin": {
      const box = placed.nodes[idOf(1)]?.box
      return box !== undefined && near(box.x, s.pin.x) && near(box.y, s.pin.y)
        ? Option.none()
        : Option.some(`n1 pinned at ${s.pin.x},${s.pin.y} was placed at ${box?.x},${box?.y}`)
    }
    case "Order": {
      const along = Array.map(ordered(s), (id) => centre(placed, id, s, false))
      return Array.every(Array.range(1, along.length - 1), (i) => (along[i] ?? 0) > (along[i - 1] ?? 0))
        ? Option.none()
        : Option.some(`ordered nodes placed at ${Array.join(Array.map(along, String), ", ")} along their rank`)
    }
    case "Rank": {
      const end = idOf(last(s))
      const same = Array.some(request.rules ?? [], (r) => isRank(r) && r.relation === "same")
      if (same) {
        const a = centre(placed, idOf(1), s, true)
        const b = centre(placed, end, s, true)
        return near(a, b)
          ? Option.none()
          : Option.some(`n1 and ${end} in one rank placed at ${a} and ${b} along the flow`)
      }
      const deep = Array.every(
        s.boxes,
        (_, i) => centre(placed, end, s, true) >= centre(placed, idOf(i), s, true) - EPSILON
      )
      return deep ? Option.none() : Option.some(`${end} in the last rank is not last along the flow`)
    }
    case "PortConstraint": {
      const off = Array.filter(Array.map(s.boxes, (_, i) => idOf(i)), (id) => {
        const node = placed.nodes[id]
        const p = node?.ports?.["p"]
        if (node === undefined || p === undefined) return true
        const { x, y, width, height } = node.box
        return !onSide(s.side, p, { x, y, width, height })
      })
      return off.length === 0
        ? Option.none()
        : Option.some(`ports off their ${s.side} side on ${Array.join(off, ", ")}`)
    }
  }
}

const onSide = (
  side: Side,
  p: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
): boolean => {
  const within = (v: number, lo: number, hi: number) =>
    Number.between(v, { minimum: lo - EPSILON, maximum: hi + EPSILON })
  switch (side) {
    case "top":
      return Math.abs(p.y - b.y) <= EPSILON && within(p.x, b.x, b.x + b.width)
    case "bottom":
      return Math.abs(p.y - (b.y + b.height)) <= EPSILON && within(p.x, b.x, b.x + b.width)
    case "left":
      return Math.abs(p.x - b.x) <= EPSILON && within(p.y, b.y, b.y + b.height)
    case "right":
      return Math.abs(p.x - (b.x + b.width)) <= EPSILON && within(p.y, b.y, b.y + b.height)
  }
}

/** A solve whose failure is the law's: the request it failed on and why. */
const solved = (request: Solver.LayoutRequest) =>
  Effect.catchTag(Solver.solve(request), "LayoutError", (e) => broken(request, `the solver failed: ${e.message}`))

/**
 * Every contract tag the solver in context says it honours holds of its placement of a request asking it, and is
 * not reported unhonoured; every tag it does not say it honours is kept, or reported in `unhonored`: none is dropped
 * silently.
 */
export const capabilitiesHonestLaw = (
  options?: SolverLawOptions
): Effect.Effect<LawResult, never, Solver.Solver> =>
  check("capabilitiesHonest", Arbitrary.schema(ShapeSchema), [GUIDE], (s) =>
    Effect.gen(function*() {
      const { honours } = (yield* Solver.Solver).capabilities
      for (const tag of TAGS) {
        for (const request of asking(tag, s)) {
          const placed = yield* solved(request)
          if (!honours.has(tag)) {
            if (!Array.contains(placed.unhonored, tag) && Option.isSome(kept(tag, s, request, placed))) {
              return yield* broken({ tag, shape: s }, `${tag} was neither kept nor reported in unhonored`)
            }
            continue
          }
          if (Array.contains(placed.unhonored, tag)) {
            return yield* broken({ tag, shape: s }, `${tag} is honoured but was reported in unhonored`)
          }
          const miss = kept(tag, s, request, placed)
          if (Option.isSome(miss)) return yield* broken({ tag, shape: s }, `${tag} is honoured but ${miss.value}`)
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
const siblingsOf = (s: Siblings): ReadonlyArray<Solver.LayoutRequest> =>
  Array.map(s.picks, (k) => ({ ...base(s.shape), edges: chain(Math.min(s.shape.boxes.length, k + 1)) }))

/**
 * The solver in context, made to wait and counted, behind `Layout.singlePass`: `Layout.solveAll` over sibling
 * requests with repeats, in batches of `batch` and then all at once, solves each distinct request once in all, more
 * than one at a time when there are several, and answers each request as the solver does on its own.
 */
export const effectEngineSinglePassLaw = (
  options?: SolverLawOptions
): Effect.Effect<LawResult, never, Solver.Solver> =>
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
      const answer = (request: Solver.LayoutRequest) =>
        Option.flatMap(Array.findFirstIndex(distinct, (d) => Equal.equals(d, request)), (i) => Array.get(alone, i))
      const wrong = Array.findFirstIndex(requests, (request, i) => {
        const expected = answer(request)
        return !Equal.equals(Array.get(batched, i), expected) || !Equal.equals(Array.get(again, i), expected)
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
const expectedRoute = (request: Solver.LayoutRequest): number =>
  request.nodes.length >= 4 ? 0 : request.kind === "tree" ? 1 : 2

/**
 * `Layout.route` over three counting copies of the solver in context (requests of four nodes or more, then trees,
 * else the fallback) sends every request to exactly one of them, the first route whose `when` holds, and supports no
 * more than the fallback does.
 */
export const routeTotalLaw = (options?: SolverLawOptions): Effect.Effect<LawResult, never, Solver.Solver> =>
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
