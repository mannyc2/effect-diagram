/**
 * What layout says of its work under a sink (`Observe.Current`), its engines run alone or through the solver, read back
 * from a flight recorder that takes every category: the layered engine's ranks, its sweeps' crossings (the kept order
 * the fewest of them), its positioning passes and its restart from the last scene; the stress engine's rounds and
 * separation passes; the composer's round and pass for each level and its whole placement, whose boxes are the
 * placement's; each one-step engine's round; a detour's tries, the parts it weighed and its rays, and a line boxed in
 * on every side reported exhausted; the solver cache's miss then hit, its batches, and ELK's layout and decode. With no
 * sink, every engine places exactly as it does under one.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Elk from "effect-diagram/Elk"
import * as Layout from "effect-diagram/Layout"
import * as Observe from "effect-diagram/Observe"
import * as Solver from "effect-diagram/Solver"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import * as Scheduler from "effect/Scheduler"
import { edge, fan, grouped, node, SPACING } from "./layout-graphs.ts"

/** The library's events this file tells apart. */
const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
const isCacheOp = /*#__PURE__*/ eventIs("CacheOp")
const isDetourStep = /*#__PURE__*/ eventIs("DetourStep")
const isEngineRound = /*#__PURE__*/ eventIs("EngineRound")
const isPassSnapshot = /*#__PURE__*/ eventIs("PassSnapshot")
const isWideEvent = /*#__PURE__*/ eventIs("WideEvent")

type Round = Extract<Observe.Event, { readonly _tag: "EngineRound" }>
type Snapshot = Extract<Observe.Event, { readonly _tag: "PassSnapshot" }>
type Detour = Extract<Observe.Event, { readonly _tag: "DetourStep" }>
type Wide = Extract<Observe.Event, { readonly _tag: "WideEvent" }>

/** Three ranks of three, their lines crossing in the first order: the sweeps take them from six crossings to three. */
const crossed: Layout.Graph = {
  direction: "TB",
  nodes: Array.map(["a", "b", "c", "d", "e", "f", "g", "h", "i"], (id) => node(id)),
  edges: [
    edge("a", "f"),
    edge("a", "d"),
    edge("b", "e"),
    edge("c", "d"),
    edge("c", "f"),
    edge("b", "f"),
    edge("d", "i"),
    edge("e", "g"),
    edge("f", "h"),
    edge("f", "g"),
    edge("d", "h"),
    edge("e", "i")
  ],
  groups: [],
  rules: []
}

/** A part pinned at its centre, `w` by `h`. */
const pinned = (id: string, x: number, y: number, w = 60, h = 30) => ({
  node: { id, width: w, height: h },
  pin: { _tag: "Pin" as const, part: id, x, y }
})

/** Parts pinned where they are, joined by `lines`, for the manual engine (which routes round what is in the way). */
const free = (
  parts: ReadonlyArray<ReturnType<typeof pinned>>,
  lines: ReadonlyArray<ReturnType<typeof edge>>
): Layout.Graph => ({
  direction: "TB",
  nodes: Array.map(parts, (p) => p.node),
  edges: lines,
  groups: [],
  rules: Array.map(parts, (p) => p.pin)
})

/** a, b and c in a row, a joined to c: the line runs through b, and goes over or under it. */
const inRow = free([pinned("a", 40, 100), pinned("b", 240, 100), pinned("c", 440, 100)], [edge("a", "c")])

/** Whether a height is within b's, 85 to 115 px down: a line at it would run through b. */
const acrossB = Number.between({ minimum: 85, maximum: 115 })

/** a walled in on every side, joined to c far to its right: no leg leaves a clear, so the line keeps its curve. */
const walled = free([
  pinned("a", 300, 300),
  pinned("left", 258, 300, 20, 120),
  pinned("right", 342, 300, 20, 120),
  pinned("top", 300, 273, 120, 20),
  pinned("bottom", 300, 327, 120, 20),
  pinned("c", 700, 300)
], [edge("a", "c")])

const record = Observe.make({ mask: Observe.ALL, capacity: 100_000 })

const eventsOf = (recorder: Observe.FlightRecorder): ReadonlyArray<Observe.Event> =>
  Array.map(recorder.snapshot(), (entry) => entry.event)

const roundsOf = (events: ReadonlyArray<Observe.Event>, engine: string, phase?: string): ReadonlyArray<Round> =>
  Array.filter(
    events,
    (e): e is Round => isEngineRound(e) && e.engine === engine && (phase === undefined || e.phase === phase)
  )

const snapshotsOf = (events: ReadonlyArray<Observe.Event>, stage: string): ReadonlyArray<Snapshot> =>
  Array.filter(events, (e): e is Snapshot => isPassSnapshot(e) && e.stage === stage)

const detoursOf = (events: ReadonlyArray<Observe.Event>): ReadonlyArray<Detour> => Array.filter(events, isDetourStep)

const widesOf = (events: ReadonlyArray<Observe.Event>, unit: string): ReadonlyArray<Wide> =>
  Array.filter(events, (e): e is Wide => isWideEvent(e) && e.unit === unit)

/** An engine's placement of a graph, `sink` in effect when given. */
const run = (engine: Layout.Engine, graph: Layout.Graph, sink?: Observe.Sink) =>
  sink === undefined ? engine.run(graph, SPACING) : Observe.withSink(engine.run(graph, SPACING), sink)

const values = (rounds: ReadonlyArray<Round>): ReadonlyArray<number> => Array.map(rounds, (r) => r.value)

/** The sweeps since the last restart, with the restart's order first when there was one. */
const sinceRestart = (rounds: ReadonlyArray<Round>): ReadonlyArray<Round> => {
  const at = Option.getOrElse(Array.findLastIndex(rounds, (r) => r.phase === "restart"), () => 0)
  return Array.filter(Array.drop(rounds, at), (r) => r.phase === "order" || r.phase === "restart")
}

describe("the layered engine's rounds", () => {
  it.effect("says its ranks, each sweep's crossings, the order it keeps (the fewest), and eight positioning passes", () =>
    Effect.gen(function*() {
      const recorder = yield* record
      yield* run(Layout.layered, crossed, recorder)
      const events = eventsOf(recorder)
      expect(values(roundsOf(events, "layout/layered", "rank"))).toEqual([3])
      const sweeps = roundsOf(events, "layout/layered", "order")
      expect(sweeps.length).toBeGreaterThan(1)
      expect(sweeps.length).toBeLessThanOrEqual(12)
      expect(Array.map(sweeps, (r) => r.round)).toEqual(Array.range(0, sweeps.length - 1))
      for (const r of sweeps) expect(r.moved ?? -1).toBeGreaterThanOrEqual(0)
      const kept = roundsOf(events, "layout/layered", "kept")
      expect(kept.length).toBe(1)
      // The order kept is the best a sweep found: as few crossings as any, and fewer than the first sweep's.
      expect(kept[0]?.value).toBe(Number.ReducerMin.combineAll(values(sweeps)))
      expect(kept[0]?.value ?? Infinity).toBeLessThan(sweeps[0]?.value ?? 0)
      expect(kept[0]?.round).toBe(sweeps.length)
      const passes = roundsOf(events, "layout/layered", "position")
      expect(Array.map(passes, (r) => r.round)).toEqual(Array.range(0, 7))
      for (const r of passes) expect((r.moved ?? -1) >= 0 && (r.moved ?? 0) <= crossed.nodes.length).toBe(true)
      // The first pass moves the packed ranks under their neighbours; the passes after it barely move anything.
      expect(passes[0]?.value ?? 0).toBeGreaterThan(0)
      expect(passes[passes.length - 1]?.value ?? 1).toBeLessThan(1e-6)
    }))

  it.effect("restarts from the last scene's order when the best drops it, then keeps the fewest crossings since", () =>
    Effect.gen(function*() {
      const first = yield* run(Layout.layered, crossed)
      // The last scene, mirrored across: its order is the reverse of the best one in every rank.
      const previous = new Map(
        Array.map(crossed.nodes, (n, i) => [n.id, { x: 1000 - (first.x[i] ?? 0), y: first.y[i] ?? 0 }] as const)
      )
      const recorder = yield* record
      yield* run(Layout.layered, { ...crossed, previous }, recorder)
      const rounds = roundsOf(eventsOf(recorder), "layout/layered")
      const restarts = Array.filter(rounds, (r) => r.phase === "restart")
      expect(restarts.length).toBe(1)
      const kept = Array.filter(rounds, (r) => r.phase === "kept")
      expect(kept.length).toBe(2)
      expect(kept[1]?.value).toBe(Number.ReducerMin.combineAll(values(sinceRestart(rounds))))
      const still = Array.filter(rounds, (r) => r.phase === "still")
      expect(still.length).toBe(1)
      expect(still[0]?.value ?? -1).toBeGreaterThanOrEqual(0)
    }))
})

describe("the stress engine's rounds", () => {
  it.effect("says each round's stress and the parts it moved, then each separation pass until none pushes", () =>
    Effect.gen(function*() {
      const recorder = yield* record
      yield* run(Layout.stress, crossed, recorder)
      const events = eventsOf(recorder)
      const rounds = roundsOf(events, "layout/stress", "stress")
      expect(rounds.length).toBeGreaterThan(1)
      expect(Array.map(rounds, (r) => r.round)).toEqual(Array.range(0, rounds.length - 1))
      for (const r of rounds) {
        expect(r.value).toBeGreaterThanOrEqual(0)
        expect(r.moved ?? -1).toBeGreaterThanOrEqual(0)
        expect(r.moved ?? Infinity).toBeLessThanOrEqual(crossed.nodes.length)
      }
      // Majorization lowers the stress round on round.
      Array.forEach(Array.drop(rounds, 1), (r, i) => expect(r.value).toBeLessThanOrEqual(rounds[i]?.value ?? 0))
      const passes = roundsOf(events, "layout/stress", "separate")
      expect(Array.map(passes, (r) => r.round)).toEqual(Array.range(0, passes.length - 1))
      expect(passes[passes.length - 1]?.value).toBe(0)
    }))
})

describe("the composer's rounds and passes", () => {
  it.effect("says each level it lays out, its placement, and the whole placement as it returns it", () =>
    Effect.gen(function*() {
      const recorder = yield* record
      const placed = yield* run(Layout.layered, grouped, recorder)
      const events = eventsOf(recorder)
      // The group's level first (x, y and z), then the root's (s, t and the group as one part).
      expect(Array.map(roundsOf(events, "layout/compose"), (r) => [r.phase, r.round, r.value])).toEqual([
        ["layered", 0, 3],
        ["layered", 1, 3]
      ])
      const levels = snapshotsOf(events, "layout/layered")
      expect(Array.map(levels, (s) => [s.pass, Array.map(s.boxes, (b) => b.id)])).toEqual([
        [0, ["x", "y", "z"]],
        [1, ["s", "t", "g"]]
      ])
      const whole = snapshotsOf(events, "layout/compose")
      expect(whole.length).toBe(1)
      const snap = whole[0]
      expect(snap?.pass).toBe(2)
      Array.forEach(grouped.nodes, (n, i) => {
        const box = Array.findFirst(snap?.boxes ?? [], (b) => b.id === n.id)
        expect(Option.isSome(box)).toBe(true)
        if (Option.isNone(box)) return
        expect([box.value.w, box.value.h]).toEqual([n.width, n.height])
        expect(box.value.x + box.value.w / 2).toBeCloseTo(placed.x[i] ?? NaN, 9)
        expect(box.value.y + box.value.h / 2).toBeCloseTo(placed.y[i] ?? NaN, 9)
      })
      const group = Array.findFirst(snap?.boxes ?? [], (b) => b.id === "g")
      expect(Option.map(group, (b) => [b.x, b.y, b.w, b.h])).toEqual(Option.some([...placed.groups.subarray(0, 4)]))
      expect(snap?.routes).toEqual(
        Array.map(grouped.edges, (e, i) => ({ id: e.id, points: [...(placed.routes[i] ?? [])] }))
      )
    }))

  it.effect("each one-step engine says its one round and its pass", () =>
    Effect.gen(function*() {
      for (const name of ["grid", "tree", "rail", "radial", "manual"]) {
        const engine = Array.findFirst(Layout.builtins, (e) => e.name === name)
        expect(Option.isSome(engine)).toBe(true)
        if (Option.isNone(engine)) continue
        const recorder = yield* record
        yield* run(engine.value, fan, recorder)
        const events = eventsOf(recorder)
        expect(Array.map(roundsOf(events, `layout/${name}`), (r) => [r.phase, r.round, r.value])).toEqual([
          ["done", 1, fan.nodes.length]
        ])
        expect(Array.map(snapshotsOf(events, `layout/${name}`), (s) => [s.pass, s.boxes.length])).toEqual([[0, 4]])
      }
    }))
})

describe("detours", () => {
  it.effect("a line through a part goes round it: its tries, the part it weighed, and the lanes it cast", () =>
    Effect.gen(function*() {
      const recorder = yield* record
      const placed = yield* run(Layout.manual, inRow, recorder)
      // Round the sides of a and c (b in every leg's way), then over and under them (each clear at once).
      const detours = detoursOf(eventsOf(recorder))
      expect(Array.map(detours, ({ rays: _, ...step }) => step)).toEqual([
        { _tag: "DetourStep", edge: "ac", tries: 4, exhausted: false, obstacles: 1 }
      ])
      const rays = detours[0]?.rays ?? []
      expect(rays.length).toBe(8)
      // Each ray is a lane along the flow past the boxes' tops or bottoms: level, and clear of b (85 to 115).
      for (let i = 0; i < rays.length; i += 4) {
        expect(rays[i + 1]).toBe(rays[i + 3])
        expect(acrossB(rays[i + 1] ?? 100)).toBe(false)
      }
      const ys = Array.filter([...(placed.routes[0] ?? [])], (_, i) => i % 2 === 1)
      expect(Array.every(ys, acrossB)).toBe(false)
    }))

  it.effect("a line from a part walled in on every side runs out of tries and keeps its curve", () =>
    Effect.gen(function*() {
      const recorder = yield* record
      const placed = yield* run(Layout.manual, walled, recorder)
      expect(detoursOf(eventsOf(recorder))).toEqual([
        { _tag: "DetourStep", edge: "ac", tries: 4, exhausted: true, obstacles: 4, rays: [] }
      ])
      // The curve from a's right side to c's left, straight through the right wall.
      const route = placed.routes[0] ?? new Float64Array(0)
      expect([route[0], route[1], route[route.length - 2], route[route.length - 1]]).toEqual([330, 300, 670, 300])
    }))

  it.effect("rays only while the sink takes passes too", () =>
    Effect.gen(function*() {
      const recorder = yield* Observe.make({ mask: Observe.SOLVER, capacity: 1000 })
      yield* run(Layout.manual, inRow, recorder)
      expect(detoursOf(eventsOf(recorder))).toEqual([
        { _tag: "DetourStep", edge: "ac", tries: 4, exhausted: false, obstacles: 1 }
      ])
      expect(snapshotsOf(eventsOf(recorder), "layout/compose")).toEqual([])
    }))
})

describe("no sink", () => {
  it.effect("every engine places exactly as it does under a sink that takes everything", () =>
    Effect.gen(function*() {
      const first = yield* run(Layout.layered, crossed)
      const previous = new Map(
        Array.map(crossed.nodes, (n, i) => [n.id, { x: 1000 - (first.x[i] ?? 0), y: first.y[i] ?? 0 }] as const)
      )
      const graphs = [fan, crossed, grouped, inRow, walled, { ...crossed, previous }]
      for (const engine of Layout.builtins) {
        for (const graph of graphs) {
          const recorder = yield* record
          const plain = yield* run(engine, graph)
          const observed = yield* run(engine, graph, recorder)
          expect(observed).toEqual(plain)
          expect(recorder.size).toBeGreaterThan(0)
        }
      }
    }))
})

/** The solver contract's request for a graph, as a drawing makes it. */
const requestOf = (kind: string, graph: Layout.Graph) => Layout.requestOf(kind, graph, SPACING)

describe("the solver", () => {
  it.effect("its cache misses a request, then hits it; the miss's engine says its rounds under the solve's span", () =>
    Effect.gen(function*() {
      const recorder = yield* record
      const request = requestOf("layered", crossed)
      const first = yield* Solver.solve(request).pipe(Observe.withSink(recorder))
      const again = yield* Solver.solve(request).pipe(Observe.withSink(recorder))
      expect(again).toEqual(first)
      const entries = recorder.snapshot()
      const ops = Array.filter(Array.map(entries, (e) => e.event), isCacheOp)
      expect(Array.map(ops, (o) => [o.cache, o.op])).toEqual([["layout/solver", "miss"], ["layout/solver", "hit"]])
      expect(ops[0]?.key).toBeDefined()
      expect(ops[1]?.key).toBe(ops[0]?.key)
      // Only the miss solved: one run of the layered engine, filed under the span it ran in.
      const ranks = Array.filter(entries, (e) => isEngineRound(e.event) && e.event.phase === "rank")
      expect(ranks.length).toBe(1)
      expect(ranks[0]?.span).toBeDefined()
    }).pipe(Effect.provide(Layout.singlePass(Layout.layerBuiltins))))

  it.effect("two solves of one request at once: one miss, the one that solved, and one hit, however they interleave", () =>
    Effect.gen(function*() {
      // Each fiber yields after every step it takes, so the two take theirs in turn: neither finds the request in the
      // cache before the other has asked for it.
      const inner = new Scheduler.MixedScheduler("sync")
      const turns: Scheduler.Scheduler = {
        executionMode: inner.executionMode,
        shouldYield: () => true,
        makeDispatcher: () => inner.makeDispatcher()
      }
      const recorder = yield* record
      const request = requestOf("layered", fan)
      const [a, b] = yield* Effect.all([Solver.solve(request), Solver.solve(request)], { concurrency: 2 }).pipe(
        Observe.withSink(recorder),
        Effect.provideService(Scheduler.Scheduler, turns)
      )
      expect(b).toEqual(a)
      const entries = recorder.snapshot()
      const ops = Array.filter(Array.map(entries, (e) => e.event), isCacheOp)
      expect(Array.sort(Array.map(ops, (o) => o.op), Order.String)).toEqual(["hit", "miss"])
      expect(ops[1]?.key).toBe(ops[0]?.key)
      // One solve ran: one run of the layered engine.
      expect(Array.filter(entries, (e) => isEngineRound(e.event) && e.event.phase === "rank")).toHaveLength(1)
    }).pipe(Effect.provide(Layout.singlePass(Layout.layerBuiltins))))

  it.effect("solveAll says each batch it gathers, and answers as it does unobserved", () =>
    Effect.gen(function*() {
      const recorder = yield* record
      const requests = [requestOf("layered", crossed), requestOf("layered", fan), requestOf("stress", fan)]
      const all = [...requests, requests[0] ?? requestOf("layered", fan)]
      const observed = yield* Layout.solveAll(all, { batch: 2 }).pipe(Observe.withSink(recorder))
      expect(observed).toEqual(yield* Layout.solveAll(all, { batch: 2 }))
      const batches = widesOf(eventsOf(recorder), "layout/solver/batch")
      expect(batches.length).toBe(2)
      expect(Array.map(batches, (b) => b.fields["batch"])).toEqual([0, 1])
      expect(Number.sumAll(Array.map(batches, (b) => Number.isNumber(b.fields["size"]) ? b.fields["size"] : 0)))
        .toBe(3)
      for (const b of batches) {
        expect(b.ok).toBe(true)
        expect([b.fields["failed"], b.fields["requests"], b.fields["max"]]).toEqual([0, 3, 2])
        expect(b.ms ?? -1).toBeGreaterThanOrEqual(0)
      }
    }).pipe(Effect.provide(Layout.layerBuiltins)))
})

/** An ELK that answers with something that is not a graph. */
const garbled = Layer.provide(
  Elk.layerSolver,
  Layer.succeed(Elk.Elk, Elk.Elk.of({ layout: () => Promise.resolve({ id: 7 }) }))
)

describe("ELK", () => {
  it.effect("says its layout and its decode, each timed and with the request's size", () =>
    Effect.gen(function*() {
      const recorder = yield* record
      const placed = yield* Solver.solve(requestOf("layered", fan)).pipe(Observe.withSink(recorder))
      expect(Record.keys(placed.nodes).length).toBe(4)
      const events = eventsOf(recorder)
      for (const unit of ["layout/elk/layout", "layout/elk/decode"]) {
        const told = widesOf(events, unit)
        expect(Array.map(told, (w) => [w.ok, w.fields])).toEqual([
          [true, { kind: "layered", algorithm: "layered", nodes: 4, edges: 3 }]
        ])
        expect(told[0]?.ms ?? -1).toBeGreaterThanOrEqual(0)
      }
    }).pipe(Effect.provide(Elk.layerElk)))

  it.effect("an answer that does not decode is a decode that failed", () =>
    Effect.gen(function*() {
      const recorder = yield* record
      const failed = yield* Effect.flip(Solver.solve(requestOf("layered", fan)).pipe(Observe.withSink(recorder)))
      expect(failed.reason).toBe("SolverFailed")
      const events = eventsOf(recorder)
      expect(Array.map(widesOf(events, "layout/elk/layout"), (w) => w.ok)).toEqual([true])
      expect(Array.map(widesOf(events, "layout/elk/decode"), (w) => w.ok)).toEqual([false])
    }).pipe(Effect.provide(garbled)))
})
