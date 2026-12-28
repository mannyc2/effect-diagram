/**
 * Solvers made of engines and of each other: which one places a request, what each says it supports, and how one that
 * cannot place it fails. A solver here answers with a width of its own, so a placement tells who made it.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { edge, fan, grouped, node, SPACING } from "./fixtures.ts"
import { NONE, placedBy, placing, said } from "./placing.ts"

const request: Solver.Request = { ...fan, kind: "layered", spacing: SPACING }

/** The same request with a graph of so many parts, or of another kind. */
const of = (parts: number, kind = "layered"): Solver.Request => ({
  ...request,
  kind,
  nodes: Array.map(Array.range(1, parts), (i) => node(`n${i}`)),
  edges: []
})

/** An engine whose placements are so wide. */
const engine = (name: string, width: number, options: Partial<Layout.Engine> = {}): Layout.Engine => ({
  name,
  honors: [],
  run: () => Effect.succeed(placedBy({}, { width })(fan)),
  ...options
})

/** Capabilities in full from the ones that matter. */
const able = (some: Partial<Solver.Capabilities>): Solver.Capabilities => ({
  honours: new Set(),
  interactive: false,
  incremental: false,
  deterministic: false,
  ...some
})

/** A solver whose placements are so wide, with the capabilities given. */
const solver = (width: number, capabilities: Partial<Solver.Capabilities> = {}, more: Partial<Solver.Solve> = {}) =>
  Solver.Solver.of({
    capabilities: able(capabilities),
    solve: Object.assign(() => Effect.succeed(placedBy({}, { width })(fan)), more)
  })
const layerOf = (s: typeof Solver.Solver.Service) => Layer.succeed(Solver.Solver, s)

/** The width of the placement of each request. */
const widths = (...requests: ReadonlyArray<Solver.Request>) =>
  Effect.forEach(requests, (r) => Effect.map(Solver.solve(r), (placed) => placed.width), { concurrency: 1 })

describe("what an engine supports", () => {
  it("is what it says of itself, else the rules it honours and no more", () => {
    const own = able({ interactive: true, maxNodes: 9 })
    expect(Layout.capabilitiesOf({ name: "own", honors: ["Pin"], capabilities: own })).toBe(own)
    expect(Layout.capabilitiesOf({ name: "plain", honors: ["Pin", "Rank"] })).toEqual({
      honours: new Set(["Pin", "Rank"]),
      interactive: false,
      incremental: false,
      deterministic: false
    })
    // `Layout.engine` writes it on the engine.
    expect(Layout.engine({ name: "mine", honors: ["Gap"], run: Layout.grid.run }).capabilities?.honours).toEqual(
      new Set(["Gap"])
    )
  })

  // Of the rules it honours, those it keeps to the letter: not the order that grid, rail and tree keep along their own
  // cells, stops and branches, nor radial's in its rings; and a pin only where the frame it is in is always kept.
  const kept: Readonly<Record<string, ReadonlyArray<Layout.Tag>>> = {
    layered: ["Order", "Rank", "Align", "Port", "Group", "Size", "Nudge"],
    grid: ["Align", "Port", "Group", "Size", "Nudge"],
    manual: ["Pin", "Size", "Nudge"],
    rail: ["Nudge"],
    tree: ["Port", "Group", "Size", "Nudge"],
    radial: ["Group", "Size", "Nudge"],
    stress: ["Align", "Distribute", "Gap", "Near", "Group", "Size", "Nudge"]
  }
  for (const { capabilities, honors, name } of Layout.builtins) {
    it(`is, for ${name}, the rules it keeps to the letter`, () => {
      expect(capabilities?.honours).toEqual(new Set(kept[name]))
      expect(Array.difference(kept[name] ?? [], honors)).toEqual([])
      expect([capabilities?.incremental, capabilities?.deterministic]).toEqual([false, true])
    })
  }
})

describe("one engine as the solver", () => {
  it.effect("places every request, whatever engine it names", () =>
    Effect.gen(function*() {
      expect(yield* widths(request, of(1, "grid"), of(1, "gone"))).toEqual([7, 7, 7])
      expect(Layout.isBuiltins(yield* Solver.Solver, request)).toBe(false)
    }).pipe(Effect.provide(Layout.layerEngine(engine("mine", 7)))))

  it.effect("fails as one that did not converge, by the engine's name, when it is past its budget", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Solver.solve(request))
      expect([error.reason, error.node, error.detail]).toEqual([
        "NotConverged",
        "slow",
        "slow ran past its budget (12 of 10 units)"
      ])
    }).pipe(Effect.provide(Layout.layerEngine(engine("slow", 1, {
      run: () => Effect.fail(new Kernel.BudgetExceeded({ over: 12, max: 10 }))
    })))))

  it.effect("gives back a rule that the engine keeps only in a sense of its own, after what it missed", () =>
    Effect.gen(function*() {
      const order: Layout.Rule = { _tag: "Order", targets: ["a", "b"] }
      const pin: Layout.Rule = { _tag: "Pin", part: "a", x: 9 }
      // Every part is at 0, 0: the pin is missed, and the order is said whatever the places.
      const placed = yield* Solver.solve({ ...request, rules: [order, pin] })
      expect(placed.unmet).toEqual([pin, order])
      expect((yield* Solver.solve(request)).unmet).toEqual([])
    }).pipe(Effect.provide(Layout.layerEngine(placing({}, { honors: ["Order", "Pin"], meta: { rough: ["Order"] } })))))
})

describe("the built-in engines as the solver", () => {
  // Only the layered engine says its lines' labels, so a request's kind shows in what comes back.
  const kinds = (r: Solver.Request) =>
    Effect.gen(function*() {
      const placed = yield* Solver.solve(r)
      const by = yield* Effect.filter(Layout.builtins, (e) =>
        Effect.map(e.run(r, r.spacing), (own) => own.width === placed.width && own.height === placed.height))
      return Array.map(by, (e) =>
        e.name)
    })
  const named = { ...request, nodes: Array.map(request.nodes, (n, i) => ({ ...n, width: 40 + i * 7 })) }

  it.effect("places with the one a request names, else with layered", () =>
    Effect.gen(function*() {
      for (const kind of ["layered", "grid", "rail", "radial"]) {
        expect(yield* kinds({ ...named, kind }), kind).toEqual([kind])
      }
      expect(yield* kinds({ ...named, kind: "gone" })).toEqual(["layered"])
      expect(Layout.isBuiltins(yield* Solver.Solver)).toBe(true)
    }).pipe(Effect.provide(Layout.layerBuiltins)))

  it.effect("places with one offered in the place of a built-in of its name, or beside them", () =>
    Effect.gen(function*() {
      const [grid, mine, tree] = yield* widths(of(1, "grid"), of(1, "mine"), of(1, "tree"))
      expect([grid, mine]).toEqual([5, 6])
      // The other built-ins are as they were: one part, 60 wide.
      expect(tree).toBe(60)
      // Together they keep only what all of them do.
      expect((yield* Solver.Solver).capabilities).toEqual(able({}))
    }).pipe(Effect.provide(
      Layer.provide(Layout.layerBuiltins, Layout.register([engine("grid", 5), engine("mine", 6)]))
    )))

  it.effect("places a group with one that was offered, when its rule names it", () => {
    let ran = 0
    const mine = engine("mine", 1, {
      run: (graph, spacing) => {
        ran++
        return Layout.grid.run(graph, spacing)
      }
    })
    return Effect.gen(function*() {
      const placed = yield* Solver.solve({
        ...grouped,
        kind: "layered",
        spacing: SPACING,
        rules: [{ _tag: "Group", group: "g", engine: "mine" }]
      })
      expect(ran).toBe(1)
      expect(said(placed)).toEqual({ unmet: [], problems: [] })
    }).pipe(Effect.provide(Layer.provide(Layout.layerBuiltins, Layout.register([mine]))))
  })
})

describe("Layout.route", () => {
  const large = (r: Solver.Request) => r.nodes.length > 2
  const wide = (r: Solver.Request) => r.kind === "grid"

  it.effect("sends each request to the first route that holds for it, else to the last solver", () =>
    Effect.gen(function*() {
      expect(yield* widths(of(3), of(3, "grid"), of(2, "grid"), of(2))).toEqual([1, 1, 2, 3])
    }).pipe(Effect.provide(Layout.route([
      { when: large, layer: layerOf(solver(1)) },
      { when: wide, layer: layerOf(solver(2)) }
    ], layerOf(solver(3))))))

  it.effect("builds each solver once", () => {
    let built = 0
    const counted = Layer.effect(Solver.Solver, Effect.sync(() => solver(++built)))
    return Effect.gen(function*() {
      yield* widths(of(3), of(3), of(1), of(1))
      expect(built).toBe(1)
    }).pipe(Effect.provide(Layout.route([{ when: large, layer: counted }], layerOf(solver(9)))))
  })

  const together: ReadonlyArray<readonly [string, ReadonlyArray<Partial<Solver.Capabilities>>, Solver.Capabilities]> = [
    [
      "the rules that all honour",
      [{ honours: new Set(["Pin", "Rank", "Port"]) }, { honours: new Set(["Port", "Pin"]) }],
      able({
        honours: new Set(["Pin", "Port"])
      })
    ],
    ["what one alone has, no more", [{ interactive: true }, { incremental: true }, { deterministic: true }], able({})],
    [
      "what all have",
      Array.replicate({ interactive: true, incremental: true, deterministic: true }, 2),
      able({ interactive: true, incremental: true, deterministic: true })
    ],
    ["as many parts as the one that takes the fewest", [{ maxNodes: 90 }, {}, { maxNodes: 40 }], able({ maxNodes: 40 })]
  ]
  for (const [name, all, expected] of together) {
    it.effect(`supports ${name}`, () =>
      Effect.gen(function*() {
        expect((yield* Solver.Solver).capabilities).toEqual(expected)
      }).pipe(Effect.provide(Layout.route(
        Array.map(all.slice(1), (c) => ({ when: large, layer: layerOf(solver(1, c)) })),
        layerOf(solver(2, all[0]))
      ))))
  }

  it.effect("says of one request what the solver it goes to honours", () => {
    const pins = new Set<Layout.Tag>(["Pin"])
    const ports = new Set<Layout.Tag>(["Port"])
    const ranks = new Set<Layout.Tag>(["Rank"])
    // The second is a route itself: it says for each request what its own solver honours.
    const inner = Layout.route(
      [{ when: (r) => r.nodes.length === 1, layer: layerOf(solver(2, { honours: ports })) }],
      layerOf(solver(3, { honours: ranks }))
    )
    return Effect.gen(function*() {
      const { capabilities, solve } = yield* Solver.Solver
      expect(capabilities.honours.size).toBe(0)
      expect(Array.map([of(3), of(1, "grid"), of(2, "grid"), of(2)], (r) => solve.honours?.(r))).toEqual([
        pins,
        ports,
        ranks,
        ranks
      ])
    }).pipe(Effect.provide(Layout.route([
      { when: large, layer: layerOf(solver(1, { honours: pins })) },
      { when: wide, layer: inner }
    ], layerOf(solver(4, { honours: ranks })))))
  })

  it.effect("places as the built-in engines do where it sends a request to them", () =>
    Effect.gen(function*() {
      const mixed = yield* Effect.provide(
        Solver.Solver,
        Layout.route([{ when: large, layer: layerOf(solver(1)) }], Layout.layerBuiltins)
      )
      expect(Array.map([of(3), of(1)], (r) => Layout.isBuiltins(mixed, r))).toEqual([false, true])
      expect(Layout.isBuiltins(mixed), "every request").toBe(false)
      const all = yield* Effect.provide(
        Solver.Solver,
        Layout.route([{ when: large, layer: Layout.layerBuiltins }], Layout.layerBuiltins)
      )
      expect(Layout.isBuiltins(all)).toBe(true)
      expect(Layout.isBuiltins(solver(1), of(1))).toBe(false)
    }))
})

describe("Layout.singlePass", () => {
  /** A solver that counts its solves; `fails` for a request of one part. */
  const counting = () => {
    const seen = { solves: 0 }
    const counted: Solver.Solve = (r) =>
      Effect.suspend(() => {
        seen.solves++
        return r.nodes.length > 1 ? Effect.succeed(placedBy({}, { width: seen.solves })(fan)) : Effect.fail(
          new Solver.LayoutError({ reason: "SolverFailed", node: "n1", dimensions: [], owners: [], detail: "no" })
        )
      })
    return { seen, layer: layerOf(Solver.Solver.of({ capabilities: able({ maxNodes: 3 }), solve: counted })) }
  }

  it.effect("solves equal requests once, and different ones each", () => {
    const { layer, seen } = counting()
    return Effect.gen(function*() {
      // Made anew each time, so equal ones are not one object.
      expect(yield* widths(of(2), of(3), of(2), of(2, "grid"), of(3))).toEqual([1, 2, 1, 3, 2])
      expect(seen.solves).toBe(3)
    }).pipe(Effect.provide(Layout.singlePass(layer)))
  })

  it.effect("keeps a failure too", () => {
    const { layer, seen } = counting()
    return Effect.gen(function*() {
      const first = yield* Effect.flip(Solver.solve(of(1)))
      const second = yield* Effect.flip(Solver.solve(of(1)))
      expect([first.node, second.node, seen.solves]).toEqual(["n1", "n1", 1])
    }).pipe(Effect.provide(Layout.singlePass(layer)))
  })

  it.effect("keeps no more placements than it is told, the latest", () => {
    const { layer, seen } = counting()
    return Effect.gen(function*() {
      yield* widths(of(2), of(3), of(3), of(4))
      expect(seen.solves).toBe(3)
      yield* widths(of(4), of(2))
      expect(seen.solves).toBe(4)
    }).pipe(Effect.provide(Layout.singlePass(layer, 2)))
  })

  it.effect("says of itself what the solver in it says", () => {
    const honours = () => new Set<Layout.Tag>(["Pin"])
    return Effect.gen(function*() {
      const { capabilities, solve } = yield* Effect.provide(
        Solver.Solver,
        Layout.singlePass(layerOf(solver(1, { maxNodes: 3 }, { honours })))
      )
      expect([capabilities, solve.honours]).toEqual([able({ maxNodes: 3 }), honours])
      const builtin = yield* Effect.provide(Solver.Solver, Layout.singlePass(Layout.layerBuiltins))
      expect(Layout.isBuiltins(builtin)).toBe(true)
    })
  })
})

describe("Layout.answerOf", () => {
  const whole = { width: 1, height: 1, x: NONE, y: NONE, routes: [], groups: NONE, unmet: [] }
  /** What a service answered, as JSON of whatever shape. */
  const answering = (answer: unknown, edges = [edge("a", "b"), edge("b", "c")]) =>
    Layout.answerOf(
      Solver.Solver.of({ capabilities: able({}), solve: () => Effect.succeed(JSON.parse(JSON.stringify(answer))) }),
      { ...request, kind: "remote", edges }
    )

  it.effect("is the placement of a solver that gives one, whatever kind of lists it has", () =>
    Effect.gen(function*() {
      const typed = { ...whole, routes: [Float64Array.of(1, 2)] }
      expect(yield* Layout.answerOf(Solver.Solver.of({ ...solver(1), solve: () => Effect.succeed(typed) }), request))
        .toBe(typed)
      const plain = { ...whole, x: [1], y: [2], groups: [], routes: [[1, 2, 3, 4]] }
      expect(yield* answering(plain)).toEqual(plain)
    }))

  const lists = { x: [], y: [], routes: [], groups: [], unmet: [] }
  const none: ReadonlyArray<readonly [string, unknown, string]> = [
    ["no placement at all", { error: "busy" }, "x"],
    ["nothing", null, "x"],
    ["words", "busy", "x"],
    ["no way of its lines", { ...lists, routes: undefined }, "routes"],
    ["a number for its groups", { ...lists, groups: 4 }, "groups"],
    ["no rules it missed", { ...lists, unmet: null }, "unmet"]
  ]
  for (const [name, answer, lacks] of none) {
    it.effect(`fails by the list it lacks for ${name}`, () =>
      Effect.gen(function*() {
        const error = yield* Effect.flip(answering(answer))
        expect([error.reason, error.node, error.detail]).toEqual([
          "Unresolved",
          "remote",
          `the solver's answer has no list \`${lacks}\``
        ])
      }))
  }

  it.effect("fails by the line whose way is no list", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(answering({ ...lists, routes: [[1, 2], { points: [] }] }))
      expect([error.reason, error.node]).toEqual(["Unresolved", "bc"])
      // Fewer ways than lines is a placement: the line after them was given none.
      expect((yield* answering({ ...lists, routes: [[1, 2]] })).routes).toEqual([[1, 2]])
    }))
})
