/** What a draw asks the solver in its context and what the type's own engines, and what the author is told of an answer.
 * One graph is placed, by an engine that fails if it is run or by a solver that gives the same places each time. */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { type Loose, typed } from "./drawables.ts"
import { measured } from "./fixtures.ts"

const GRAPH: Layout.Graph = {
  direction: "LR",
  nodes: [{ id: "a", width: 20, height: 10 }, { id: "b", width: 30, height: 15, group: "g" }],
  edges: [{ id: "e", from: "a", to: "b" }],
  groups: [{ id: "g", padding: 5 }],
  rules: []
}
const SPACING = { node: 11, rank: 22, edge: 7 }
const PLACED: Layout.Placed = {
  width: 100,
  height: 50,
  x: Float64Array.of(10, 70),
  y: Float64Array.of(20, 25),
  routes: [Float64Array.of(20, 20, 30, 20, 40, 25, 55, 25)],
  groups: Float64Array.of(50, 10, 40, 30),
  unmet: []
}

/** An engine that keeps these rules, whose own placement is `width` wide; with no width it must not be run. */
const engine = (name: string, honors: ReadonlyArray<Layout.Tag> = [], width?: number): Layout.Engine => ({
  name,
  honors,
  capabilities: { honours: new Set(honors), interactive: false, incremental: false, deterministic: true },
  run: () => (width === undefined ? Effect.die(`${name} ran itself`) : Effect.succeed({ ...PLACED, width }))
})

/** What a solver answers and says of itself, and each request it is sent. */
const solving = (answer: Partial<Layout.Placed> = {}, own: {
  readonly honours?: ReadonlyArray<Layout.Tag>
  readonly builtin?: (request: Solver.Request) => boolean
  readonly honoured?: (request: Solver.Request) => ReadonlySet<Layout.Tag>
} = {}) => {
  const asked: Array<Solver.Request> = []
  const solve = (request: Solver.Request) =>
    Effect.sync(() => {
      asked.push(request)
      return { ...PLACED, ...answer }
    })
  const service = Solver.Solver.of({
    capabilities: { honours: new Set(own.honours), interactive: false, incremental: false, deterministic: true },
    solve: Object.assign(solve, { builtin: own.builtin, honours: own.honoured })
  })
  return { asked, provided: Effect.provideService(Solver.Solver, service) }
}

/** A draw that has the graph placed by the first of these engines, with these rules: the placement and what is said. */
const placedBy = (engines: ReadonlyArray<Layout.Engine>, rules: ReadonlyArray<Layout.Asked> = []) =>
  Effect.gen(function*() {
    const got: Array<Layout.Placed> = []
    const type = typed<Loose>((_, attempt) =>
      Option.match(Array.head(attempt.engines), {
        onNone: () => Effect.die("no engine"),
        onSome: (first) =>
          Effect.map(first.run({ ...GRAPH, rules }, SPACING, attempt), (placed) => {
            got.push(placed)
            return { ...Scene.empty(1, 1), layout: placed.problems ?? [] }
          })
      }), { engines })
    const { problems } = yield* Diagram.draw(type, {})
    return { placed: got[0], said: Array.map(problems, (p) => `${p.code} ${p.at}`), problems }
  }).pipe(Effect.provide(measured))

describe("who places a graph", () => {
  for (const name of ["layered", "tree", "grid", "radial", "stress", "rail", "manual"]) {
    it.effect(`is the solver in context for a graph of ${name}, asked by that name and with its spacing`, () =>
      Effect.gen(function*() {
        const { asked, provided } = solving()
        const { placed, said } = yield* provided(placedBy([engine(name)]))
        expect(asked).toEqual([{ ...GRAPH, kind: name, spacing: SPACING }])
        expect(placed).toEqual({ ...PLACED, problems: [] })
        expect(said).toEqual([])
      }))
  }

  it.effect("is the engine itself where it is none of the built-in ones, or there is no solver", () =>
    Effect.gen(function*() {
      const { asked, provided } = solving()
      expect((yield* provided(placedBy([engine("mine", [], 77)]))).placed?.width).toBe(77)
      expect((yield* placedBy([engine("grid", [], 78)])).placed?.width).toBe(78)
      expect(asked).toEqual([])
    }))

  it.effect("is the engine itself where the solver would hand the request to it", () =>
    Effect.gen(function*() {
      const { asked, provided } = solving({}, { builtin: ({ kind }) => kind === "tree" })
      expect((yield* provided(placedBy([engine("tree", [], 77)]))).placed?.width).toBe(77)
      expect((yield* provided(placedBy([engine("grid")]))).placed?.width).toBe(100)
      expect(Array.map(asked, (r) => r.kind)).toEqual(["grid"])
    }))

  const pin = { _tag: "Pin", part: "a", x: 5 } as const
  const pins: ReadonlyArray<readonly [string, Layout.Engine, Layout.Asked, ReadonlyArray<Layout.Tag>, number]> = [
    ["is the engine where it keeps pins and the solver does not", engine("manual", ["Pin"], 77), pin, [], 77],
    ["is the solver where it keeps them too", engine("manual", ["Pin"]), pin, ["Pin"], 100],
    [
      "is the engine where the type wrote a pin that the solver does not keep",
      engine("grid", [], 77),
      {
        ...pin,
        pointer: Layout.RULES
      },
      [],
      77
    ],
    [
      "is the solver where the author did, whose engine would not keep it either",
      engine("grid"),
      {
        ...pin,
        pointer: "/layout/rules/0"
      },
      [],
      100
    ]
  ]
  for (const [name, by, rule, honours, width] of pins) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const { provided } = solving({}, { honours })
        expect((yield* provided(placedBy([by], [rule]))).placed?.width).toBe(width)
      }))
  }

  it.effect("is the solver for the engine inside, where one is made over another of its name", () =>
    Effect.gen(function*() {
      const { asked, provided } = solving()
      const lanes: Layout.Engine = {
        ...engine("layered"),
        meta: {
          over: (meet) => ({
            ...engine("layered"),
            run: (graph, spacing) =>
              Effect.map(meet(engine("tree")).run(graph, spacing), (it) => ({ ...it, width: it.width + 1 }))
          })
        }
      }
      expect((yield* provided(placedBy([lanes]))).placed?.width).toBe(101)
      expect(Array.map(asked, (r) => r.kind)).toEqual(["tree"])
    }))
})

describe("what the author is told of a solver's answer", () => {
  const at = "/layout/rules/0"
  const near = { _tag: "Near", targets: ["a", "b"], pointer: at } as const
  const note = Problem.make("omitted", at, "said by the solver")
  const says: ReadonlyArray<
    readonly [string, Layout.Asked, Parameters<typeof solving>, said: ReadonlyArray<string>, unmet: number]
  > = [
    ["that it does not keep a rule of theirs it says nothing of", near, [], [`unhonored ${at}`], 0],
    ["nothing of a rule it keeps", near, [{}, { honours: ["Near"] }], [], 0],
    ["nothing of a rule it keeps for this request", near, [{}, { honoured: () => new Set(["Near"]) }], [], 0],
    ["what it says of a rule itself, once", near, [{ problems: [note] }], [`omitted ${at}`], 0],
    ["the rule it gives back as not met", near, [{ unmet: [near] }], [], 1],
    ["nothing of a rule the type made of the model", { ...near, pointer: Layout.RULES }, [], [], 0],
    ["nothing of a rule the library asks for itself", { ...near, pointer: Layout.OWN }, [], [], 0],
    [
      "nothing of a size, which the boxes have already",
      { _tag: "Size", targets: ["a"], width: 9, pointer: at },
      [],
      [],
      0
    ],
    ["nothing of a nudge, which comes after", { _tag: "Nudge", targets: ["a"], dx: 9, pointer: at }, [], [], 0],
    [
      "nothing of a port that asks for no side",
      {
        _tag: "Port",
        lines: ["e"],
        end: "from",
        side: "top",
        free: true,
        pointer: at
      },
      [],
      [],
      0
    ]
  ]
  for (const [name, rule, solver, said, unmet] of says) {
    it.effect(`is ${name}`, () =>
      Effect.gen(function*() {
        const got = yield* solving(...solver).provided(placedBy([engine("grid")], [rule]))
        expect([got.said, got.placed?.unmet.length]).toEqual([said, unmet])
      }))
  }

  it.effect("names the rule, with the fix that takes it out", () =>
    Effect.gen(function*() {
      const { problems } = yield* solving().provided(placedBy([engine("grid")], [near]))
      expect(problems).toMatchObject([
        { message: "the solver does not honour Near", fix: [{ op: "remove", path: at }] }
      ])
    }))

  const unmet: ReadonlyArray<readonly [string, Layout.Asked, ReadonlyArray<Layout.Tag>, number]> = [
    ["a rule the type made and the solver says it keeps", { ...near, pointer: Layout.RULES }, ["Near"], 1],
    ["no rule the type made that it does not say it keeps", { ...near, pointer: Layout.RULES }, [], 0],
    ["no rule the library asks for itself", { ...near, pointer: Layout.OWN }, ["Near"], 0],
    ["no nudge", { _tag: "Nudge", targets: ["a"], dx: 9, pointer: at }, ["Nudge"], 0]
  ]
  for (const [name, rule, honours, count] of unmet) {
    it.effect(`holds, of what the solver gives back as not met, ${name}`, () =>
      Effect.gen(function*() {
        const got = yield* solving({ unmet: [rule] }, { honours }).provided(placedBy([engine("grid")], [rule]))
        expect(got.placed?.unmet).toHaveLength(count)
      }))
  }

  it.effect("is what the engine does not keep, where that is run in the solver's place", () =>
    Effect.gen(function*() {
      const pin = { _tag: "Pin", part: "a", x: 5, pointer: "/layout/rules/1" } as const
      const typeOwn = { ...near, pointer: Layout.RULES }
      const run = solving().provided(placedBy([engine("manual", ["Pin"], 77)], [near, pin, typeOwn]))
      expect((yield* run).said).toEqual([`unhonored ${at}`])
      // A solver that hands some requests on may hand this one too: which rules are kept is said by the engine alone.
      const routed = solving({}, { builtin: () => true }).provided(
        placedBy([engine("manual", ["Pin"], 77)], [near, pin])
      )
      expect((yield* routed).said).toEqual([])
    }))
})

describe("an answer no picture can be drawn from", () => {
  const nowhere = "the solver gave it no place, or one that is no number"
  const pathless = "its route is not where it starts, x and y, and then six numbers for each curve"
  const endless = "the solver gave the drawing no size, or one that is no number"
  const bad: ReadonlyArray<readonly [string, Partial<Layout.Placed>, node: string, detail: string]> = [
    ["the first part with no x", { x: Float64Array.of(10, NaN) }, "b", nowhere],
    ["the first part whose y has no end", { y: Float64Array.of(Infinity, NaN) }, "a", nowhere],
    ["a part left out", { x: Float64Array.of(10) }, "b", nowhere],
    ["a group with no left edge", { groups: Float64Array.of(NaN, 10, 40, 30) }, "g", nowhere],
    ["a group with no height", { groups: Float64Array.of(50, 10, 40) }, "g", nowhere],
    ["a line through no place", { routes: [Float64Array.of(20, 20, 30, 20, 40, NaN, 55, 25)] }, "e", nowhere],
    ["a line of one number too many", { routes: [Float64Array.of(20, 20, 30)] }, "e", pathless],
    ["a line that stops within a curve", { routes: [Float64Array.of(20, 20, 30, 20, 40, 25)] }, "e", pathless],
    ["the drawing, by its engine, with no width", { width: NaN }, "grid", endless],
    ["the drawing, by its engine, with no end below", { height: Infinity }, "grid", endless],
    [
      "a part before its group and its lines",
      {
        x: Float64Array.of(NaN, 1),
        groups: Float64Array.of(),
        routes: [Float64Array.of(1)]
      },
      "a",
      nowhere
    ],
    ["a group before its lines", { groups: Float64Array.of(), routes: [Float64Array.of(NaN)] }, "g", nowhere]
  ]
  for (const [name, answer, node, detail] of bad) {
    it.effect(`fails the draw by ${name}`, () =>
      Effect.gen(function*() {
        const failed = yield* Effect.flip(solving(answer).provided(placedBy([engine("grid")])))
        expect(failed).toMatchObject({
          _tag: "LayoutError",
          reason: "Unresolved",
          node,
          detail,
          dimensions: [],
          owners: []
        })
      }))
  }

  const good: ReadonlyArray<readonly [string, Partial<Layout.Placed>]> = [
    ["a line with no route, which is one left out", { routes: [Float64Array.of()] }],
    ["a line that is a point", { routes: [Float64Array.of(20, 20)] }],
    ["a drawing of nothing, whose size is less than any", { width: -Infinity, height: -Infinity }]
  ]
  for (const [name, answer] of good) {
    it.effect(`is not ${name}`, () =>
      Effect.gen(function*() {
        expect((yield* solving(answer).provided(placedBy([engine("grid")]))).placed).toMatchObject(answer)
      }))
  }
})
