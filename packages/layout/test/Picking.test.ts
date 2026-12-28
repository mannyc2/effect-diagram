/**
 * Which engine runs and what is said of it (`Layout.pick`), several tried for the best (`Layout.best`), both on engines
 * that do nothing but answer; what a sink is shown of a placement; and the order of parts along the lines between them
 * (`Layout.flowOrder`), held against the same order found slowly, by what the words say. More of `pick` is in
 * LayoutHelpers.test.ts.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Observe from "@effect-diagram/doc/Observe"
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { edge, node, SPACING } from "./fixtures.ts"
import { NONE, placedBy, placing } from "./placing.ts"

/** An engine by its name and the rules it honours, whose placement is `width` wide and otherwise empty. */
const engine = (name: string, honors: Layout.Engine["honors"] = [], width = 0): Layout.Engine => ({
  name,
  honors,
  run: (graph) => Effect.succeed(placedBy({}, { width })(graph))
})

describe("Layout.pick", () => {
  const ranks = engine("ranks", ["Rank", "Group"])
  const pins = engine("pins", ["Pin", "Group"])
  const both = engine("both", ["Pin", "Rank"])
  const pick = (settings: Layout.Settings, fallback = ranks) => {
    const { engine, problems } = Layout.pick([ranks, pins, both], settings, fallback)
    return { name: engine.name, problems }
  }
  const pin: Layout.Asked = { _tag: "Pin", part: "a", x: 0 }
  const rank: Layout.Asked = { _tag: "Rank", targets: ["a"], rank: "first" }

  it("is the engine named, else the type's own, whether that is on offer or not", () => {
    expect(pick({ engine: "pins" })).toEqual({ name: "pins", problems: [] })
    expect(pick({}, pins)).toEqual({ name: "pins", problems: [] })
    expect(pick({}, engine("own"))).toEqual({ name: "own", problems: [] })
  })

  it("names those there are for one there isn't", () => {
    expect(pick({ engine: "gone" }, engine("own"))).toEqual({
      name: "own",
      problems: [{
        code: "unknown-engine",
        severity: "warning",
        at: "/layout/engine",
        message: "no engine named gone is available; drawn with own",
        expected: ["ranks", "pins", "both"],
        fix: [{ op: "replace", path: "/layout/engine", value: "own" }]
      }]
    })
  })

  it("says each rule that the engine does not honour, and the first of the others that does", () => {
    const { problems } = pick({ engine: "ranks", rules: [rank, pin, { ...pin, pointer: "/nodes/a/x" }] })
    expect(Array.map(problems, (p) => [p.code, p.at, p.expected])).toEqual([
      ["unhonored", "/layout/rules/1", "pins"],
      ["unhonored", "/nodes/a/x", "pins"]
    ])
    expect(problems[0]).toMatchObject({
      message: "the ranks engine does not honour Pin",
      fix: [{
        op: "add",
        path: "/layout/engine",
        value: "pins",
        description: "lays out with pins, which honours Pin"
      }]
    })
  })

  it("says nothing of a port that is free to be on any side", () => {
    const port: Layout.Asked = { _tag: "Port", lines: ["ab"], end: "from", side: "right" }
    const { problems } = pick({ rules: [port, { ...port, free: false }, { ...port, free: true }] })
    expect(Array.map(problems, (p) => p.at)).toEqual(["/layout/rules/0", "/layout/rules/1"])
  })

  it("says nothing of rules for an engine that a solver stands in for, only of engines not there", () => {
    const solved: Layout.Engine = { ...engine("solved"), meta: { solved: true } }
    const { problems } = pick({ rules: [pin, { _tag: "Group", group: "g", engine: "gone" }] }, solved)
    expect(Array.map(problems, (p) => [p.code, p.at])).toEqual([["unknown-engine", "/layout/rules/1/engine"]])
    const plain: Layout.Engine = { ...solved, meta: { solved: false } }
    expect(pick({ rules: [pin] }, plain).problems).toHaveLength(1)
  })

  it("takes for a group any engine on offer, and the one that draws the rest", () => {
    const group = (engine: string): Layout.Rule => ({ _tag: "Group", group: "g", engine })
    const own = engine("own", ["Group"])
    expect(pick({ rules: [group("pins"), group("own"), { _tag: "Group", group: "g" }] }, own).problems).toEqual([])
    expect(pick({ rules: [group("gone")] }, own).problems).toMatchObject([{
      message: "no engine named gone is available for group g",
      expected: ["ranks", "pins", "both"],
      fix: [{ op: "replace", path: "/layout/rules/0/engine", value: "own" }]
    }])
  })
})

describe("Layout.best", () => {
  const graph: Layout.Graph = {
    direction: "LR",
    nodes: [node("a"), node("b")],
    edges: [edge("a", "b"), edge("b", "a")],
    groups: [],
    rules: []
  }
  const wide = (width: number) => engine(`${width}`, [], width)
  const byWidth = (placed: Layout.Placed) => placed.width

  it("is named for those it tries, and honours what all of them do", () => {
    const best = Layout.best([
      engine("one", ["Rank", "Pin", "Gap"]),
      engine("two", ["Gap", "Rank"]),
      engine("three", ["Rank", "Near", "Gap"])
    ])
    expect([best.name, best.honors]).toEqual(["best(one,two,three)", ["Rank", "Gap"]])
    const none = Layout.best([])
    expect([none.name, none.honors]).toEqual(["best()", []])
  })

  const scores: ReadonlyArray<readonly [name: string, scores: ReadonlyArray<number>, best: number]> = [
    ["the lowest", [30, 10, 20], 1],
    ["the lowest, below nought too", [0, -5, 5], 1],
    ["the first of equals", [20, 10, 10], 1],
    ["any before one that is no number", [NaN, 99], 1],
    ["the first when none is a number", [NaN, NaN], 0],
    ["the only one", [Infinity], 0]
  ]
  for (const [name, given, at] of scores) {
    it.effect(`keeps the placement with ${name}`, () =>
      Effect.gen(function*() {
        const engines = Array.map(given, (_, i) => wide(i))
        const placed = yield* Layout.best(engines, ({ width }) => given[width] ?? 0).run(graph, SPACING)
        expect(placed.width).toBe(at)
      }))
  }

  it.effect("runs each once, in turn, on the same graph, spacing and options", () =>
    Effect.gen(function*() {
      const calls: Array<ReadonlyArray<unknown>> = []
      const spy = (name: string): Layout.Engine => ({
        name,
        honors: [],
        run: (...given) => {
          calls.push([name, ...given])
          return Effect.succeed(placedBy({})(graph))
        }
      })
      const options: Layout.RunOptions = { engines: [Layout.grid] }
      yield* Layout.best([spy("one"), spy("two")], byWidth).run(graph, SPACING, options)
      expect(calls).toEqual([["one", graph, SPACING, options], ["two", graph, SPACING, options]])
    }))

  it.effect("of none places nothing", () =>
    Effect.gen(function*() {
      const placed = yield* Layout.best([]).run(graph, SPACING)
      expect(placed).toEqual({ width: 0, height: 0, x: NONE, y: NONE, routes: [NONE, NONE], groups: NONE, unmet: [] })
    }))

  it.effect("tells each candidate's place and score, one without end as the greatest number there is", () =>
    Effect.gen(function*() {
      const told = Effect.fnUntraced(function*(mask: number) {
        const record = yield* Observe.make({ mask, capacity: 10 })
        const best = Layout.best(Array.map([30, NaN, -Infinity, 10], wide), byWidth)
        yield* Observe.withSink(best.run(graph, SPACING), record)
        return Array.map(record.snapshot(), (entry) => entry.event)
      })
      const round = { _tag: "EngineRound", engine: "layout/best", phase: "candidate" }
      expect(yield* told(Observe.SOLVER)).toEqual([
        { ...round, round: 0, value: 30 },
        { ...round, round: 1, value: Number.MAX_VALUE },
        { ...round, round: 2, value: Number.MAX_VALUE },
        { ...round, round: 3, value: 10 }
      ])
      expect(yield* told(Observe.PASS)).toEqual([])
    }))

  it.effect("shares one cap on units among them", () =>
    Effect.gen(function*() {
      // Four units each: twelve in all.
      const steps: Layout.Engine = {
        name: "steps",
        honors: [],
        run: (given) =>
          Kernel.cooperative({
            init: () => ({ left: 4 }),
            step: (state) => ({ units: 1, done: --state.left === 0 ? placedBy({}, { width: 7 })(given) : undefined })
          })
      }
      const within = (maxUnits: number) =>
        Layout.best([steps, steps, steps], byWidth).run(graph, SPACING).pipe(
          Effect.provideService(Kernel.Budget, Kernel.limits({ maxUnits }))
        )
      expect((yield* within(12)).width).toBe(7)
      expect(yield* Effect.flip(within(11))).toBeInstanceOf(Kernel.BudgetExceeded)
    }))
})

describe("a placement as a sink is shown it", () => {
  // a at 60, 40; b, in g, at 200, 40; and no place for c.
  const graph: Layout.Graph = {
    direction: "LR",
    nodes: [node("a"), node("b", "g"), node("c")],
    edges: [edge("a", "b"), edge("b", "c")],
    groups: [{ id: "g", padding: 16 }, { id: "none", padding: 16 }],
    rules: [{ _tag: "Size", targets: ["a"], width: 100, height: 50 }]
  }
  const engine = placing({}, {
    meta: { wholeGraph: true, ownsRoutes: true },
    run: () =>
      Effect.succeed({
        ...placedBy({ a: [60, 40], b: [200, 40], c: [NaN, 40] })(graph),
        routes: [
          Float64Array.of(110, 40, 120, 40, 160, 40, 170, 40),
          Float64Array.of(230, 40, 240, 40, 260, 40, NaN, 40)
        ],
        groups: Float64Array.of(150, 0, 100, 80, 0, 0, 0, 0)
      })
  })

  it.effect("has each box and line by its id, but one with no place or no size", () =>
    Effect.gen(function*() {
      const record = yield* Observe.make({ mask: Observe.PASS, capacity: 10 })
      yield* Observe.withSink(engine.run(graph, SPACING), record)
      expect(Array.map(record.snapshot(), (entry) => entry.event)[0]).toEqual({
        _tag: "PassSnapshot",
        stage: "layout/table",
        pass: 0,
        boxes: [
          // From a's middle and the size that the rule gives it.
          { id: "a", x: 10, y: 15, w: 100, h: 50 },
          { id: "b", x: 170, y: 25, w: 60, h: 30 },
          { id: "g", x: 150, y: 0, w: 100, h: 80 }
        ],
        routes: [{ id: "ab", points: [110, 40, 120, 40, 160, 40, 170, 40] }]
      })
    }))
})

type Line = readonly [from: number, to: number]

/** The lines, none closing a circle: walked from each part in turn, one that comes back to its own way is turned round. */
const turned = (parts: number, lines: ReadonlyArray<Line>): ReadonlyArray<Line> => {
  const on = new Set<number>()
  const done = new Set<number>()
  const back = new Set<number>()
  const walk = (part: number) => {
    on.add(part)
    Array.forEach(lines, ([from, to], k) => {
      if (from !== part || to === part) return
      if (on.has(to)) back.add(k)
      else if (!done.has(to)) walk(to)
    })
    on.delete(part)
    done.add(part)
  }
  Array.forEach(Array.makeBy(parts, (i) => i), (part) => (done.has(part) ? undefined : walk(part)))
  return Array.map(lines, ([from, to], k) => (back.has(k) ? [to, from] : [from, to]))
}

/** The order found slowly: over and over, the first part of those left that no line comes to from another of them. */
const slowly = (parts: number, lines: ReadonlyArray<Line>): ReadonlyArray<string> => {
  const ahead = turned(parts, lines)
  let left: ReadonlyArray<number> = Array.makeBy(parts, (i) => i)
  const order: Array<string> = []
  while (left.length > 0) {
    const next = Option.getOrThrow(
      Array.findFirst(
        left,
        (part) => !Array.some(ahead, ([from, to]) => to === part && from !== part && left.includes(from))
      )
    )
    order.push(`${next}`)
    left = Array.filter(left, (part) => part !== next)
  }
  return order
}

describe("Layout.flowOrder", () => {
  /** The order of parts named by letters, for lines written `ab`. */
  const order = (parts: string, ...lines: ReadonlyArray<string>) =>
    Array.join(
      Layout.flowOrder(
        Array.map(Array.fromIterable(parts), (id) => ({ id })),
        Array.map(lines, ([from = "", to = ""]) => ({ from, to }))
      ),
      ""
    )

  const orders: ReadonlyArray<readonly [name: string, parts: string, lines: ReadonlyArray<string>, order: string]> = [
    ["no parts", "", [], ""],
    ["parts with no lines, as given", "cab", [], "cab"],
    ["a chain written backwards", "abc", ["cb", "ba"], "cba"],
    ["parts freed on the way before later ones", "abcde", ["ca"], "bcade"],
    ["a part after all that come to it", "abcd", ["ab", "ac", "db", "dc"], "adbc"],
    ["the same line twice", "abc", ["ca", "ca"], "bca"],
    ["a line to itself, which changes nothing", "ab", ["aa", "ba"], "ba"],
    ["a line to a part that isn't there", "ab", ["bx", "xa"], "ab"],
    ["two in a circle, from the first", "ab", ["ab", "ba"], "ab"],
    // Walked from a, c is reached, then b, whose line comes back to a.
    ["three in a circle, from the first", "abc", ["ac", "cb", "ba"], "acb"],
    // Walked from a: a, b, c, and c's line back to b is turned round.
    ["a circle further on, from where it is entered", "abcd", ["ab", "bc", "cb", "cd"], "abcd"]
  ]
  for (const [name, parts, lines, expected] of orders) {
    it(`is "${expected}" for ${name}`, () => {
      expect(order(parts, ...lines)).toBe(expected)
    })
  }

  const flow = (parts: number, lines: ReadonlyArray<Line>) =>
    Layout.flowOrder(
      Array.makeBy(parts, (i) => ({ id: `${i}` })),
      Array.map(lines, ([from, to]) => ({ from: `${from}`, to: `${to}` }))
    )

  it("is that found slowly, for every three lines among four parts", () => {
    const four = Array.range(0, 3)
    const any: ReadonlyArray<Line> = Array.flatMap(four, (from) => Array.map(four, (to): Line => [from, to]))
    const wrong = Array.flatMap(any, (one) =>
      Array.flatMap(any, (two) =>
        Array.filter(
          Array.map(any, (three) => [one, two, three]),
          (lines) => Array.join(flow(4, lines), " ") !== Array.join(slowly(4, lines), " ")
        )))
    expect(wrong).toEqual([])
  })

  it("is that found slowly, for many parts free at once", () => {
    // 40 graphs of 24 parts, each with 12 to 31 lines thrown about by a sum of squares.
    for (const run of Array.range(1, 40)) {
      const lines = Array.makeBy(12 + (run % 20), (i): Line => [
        (i * i * 7 + run * 13 + i) % 24,
        (i * 11 + run * run * 5 + 3) % 24
      ])
      expect(flow(24, lines), `graph ${run}`).toEqual(slowly(24, lines))
    }
  })
})
