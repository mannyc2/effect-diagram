/**
 * What `Layout.engine` does round an engine's own run: a graph cut into its groups, each laid out by itself, inner
 * first; the rules each is asked, and what is said of those it cannot keep; and the whole put together, in its frame.
 * The engines here put each part where a table says, so every place is a sum of a few round numbers.
 */
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { edge, node, SPACING } from "./fixtures.ts"
import { frames, middles, placedBy, type Places, placing, said, tidy } from "./placing.ts"

/** s, then g, which holds x, y and the group h with z in it, then t. Every part is 60 by 30. */
const nested: Layout.Graph = {
  direction: "TB",
  nodes: [node("s"), node("x", "g"), node("y", "g"), node("z", "h"), node("t")],
  edges: [edge("s", "x"), edge("x", "y"), edge("y", "z"), edge("z", "t")],
  groups: [{ id: "g", padding: 16, label: { width: 40, height: 14 } }, { id: "h", parent: "g", padding: 8 }],
  rules: []
}

/**
 * z is alone in h, which is 60 + 8 + 8 by 30 + 8 + 8. In g, x and y are side by side and h is under them: 160 by 123
 * from x's left to y's right and from their tops to h's foot, so g is 160 + 16 + 16 by 123 + 16 + 16 and the caption's
 * 14 with 4 under it, 192 by 173. At the root its middle is at 96, 186.5, so its top left corner at 0, 100.
 */
const places: Places = {
  z: [500, 500],
  x: [30, 15],
  y: [130, 15],
  h: [38, 100],
  s: [200, 15],
  g: [96, 186.5],
  t: [96, 400]
}

/** What an engine was asked for each level it laid out. */
interface Asked {
  readonly by: string
  readonly parts: ReadonlyArray<string>
  readonly lines: ReadonlyArray<string>
  readonly direction: Layout.Direction
  readonly spacing: Layout.Spacing
  readonly rules: ReadonlyArray<Layout.Asked>
}

/** Engines by a table that keep what they are asked, in turn. */
const asking = (at: Places = places) => {
  const asked: Array<Asked> = []
  const engine = (by: string, options: Partial<Layout.Engine> = {}) =>
    placing(at, {
      name: by,
      ...options,
      run: (graph, spacing) => {
        asked.push({
          by,
          parts: Array.map(graph.nodes, (n) => `${n.id} ${n.width}x${n.height}`),
          lines: Array.map(graph.edges, (e) => `${e.id} ${e.from}-${e.to}`),
          direction: graph.direction,
          spacing,
          rules: graph.rules
        })
        return Effect.succeed(placedBy(at)(graph))
      }
    })
  return { asked, engine }
}

/** A graph's rules in place of its own. */
const under = (graph: Layout.Graph, rules: ReadonlyArray<Layout.Asked>): Layout.Graph => ({ ...graph, rules })

describe("a graph with groups", () => {
  it.effect("is laid out inner groups first, each a part of its size in the level around it", () =>
    Effect.gen(function*() {
      const { asked, engine } = asking()
      yield* engine("table").run(nested, SPACING)
      expect(Array.map(asked, ({ lines, parts }) => ({ parts, lines }))).toEqual([
        { parts: ["z 60x30"], lines: [] },
        { parts: ["x 60x30", "y 60x30", "h 76x46"], lines: ["xy x-y", "yz y-h"] },
        { parts: ["s 60x30", "t 60x30", "g 192x173"], lines: ["sx s-g", "zt g-t"] }
      ])
    }))

  it.effect("has each part inside its group, past its padding and under its caption", () =>
    Effect.gen(function*() {
      const placed = yield* placing(places).run(nested, SPACING)
      expect(frames(nested, placed)).toEqual({ g: [0, 100, 192, 173], h: [16, 211, 76, 46] })
      // g's content starts at 16, 134 and h's at 24, 219.
      expect(middles(nested, placed)).toEqual({
        s: [200, 15],
        x: [16 + 30, 134 + 15],
        y: [16 + 130, 134 + 15],
        z: [24 + 30, 219 + 15],
        t: [96, 400]
      })
      expect([placed.width, placed.height]).toEqual([230, 415])
    }))

  const alone = (group: Partial<Layout.Graph["groups"][number]>, nodes: Layout.Graph["nodes"]): Layout.Graph => ({
    direction: "TB",
    nodes,
    edges: [],
    groups: [{ id: "g", padding: 10, ...group }],
    rules: []
  })
  const sizes: ReadonlyArray<readonly [string, Layout.Graph, ReadonlyArray<number>]> = [
    ["what it holds, with its padding round it", alone({}, [node("a", "g")]), [80, 50]],
    ["room for a caption over what it holds", alone({ label: { width: 20, height: 12 } }, [node("a", "g")]), [80, 66]],
    ["a caption wider than what it holds", alone({ label: { width: 90, height: 12 } }, [node("a", "g")]), [110, 66]],
    ["48 by 24 for nothing, with its padding", alone({}, []), [68, 44]],
    ["48 by 24 under the caption of nothing", alone({ label: { width: 20, height: 12 } }, []), [68, 60]]
  ]
  for (const [name, graph, size] of sizes) {
    it.effect(`gives a group ${name}`, () =>
      Effect.gen(function*() {
        const placed = yield* placing({}).run(graph, SPACING)
        expect(frames(graph, placed)["g"]?.slice(2)).toEqual(size)
      }))
  }

  it.effect("asks a group's own direction and gap of its level, and its direction of those inside it", () =>
    Effect.gen(function*() {
      const { asked, engine } = asking()
      yield* engine("table").run(under(nested, [{ _tag: "Group", group: "g", direction: "RL", gap: 5 }]), SPACING)
      expect(Array.map(asked, (a) => [a.direction, a.spacing])).toEqual([
        ["RL", SPACING],
        ["RL", { ...SPACING, node: 5 }],
        ["TB", SPACING]
      ])
    }))

  it.effect("lets a group inside another run its own way", () =>
    Effect.gen(function*() {
      const { asked, engine } = asking()
      yield* engine("table").run(
        under(nested, [
          { _tag: "Group", group: "g", direction: "RL" },
          { _tag: "Group", group: "h", direction: "BT" }
        ]),
        SPACING
      )
      expect(Array.map(asked, (a) => a.direction)).toEqual(["BT", "RL", "TB"])
    }))

  it.effect("puts a part whose group is unknown at the root, and groups round one another in no circle", () =>
    Effect.gen(function*() {
      const { asked, engine } = asking()
      const graph: Layout.Graph = {
        ...nested,
        nodes: [node("a", "gone"), node("b", "p"), node("c", "q")],
        edges: [],
        groups: [{ id: "p", parent: "q", padding: 0 }, { id: "q", parent: "p", padding: 0 }]
      }
      yield* engine("table").run(graph, SPACING)
      // Of the two, the first is inside none: q is in p. Both of p's parts have their middles at 0, 0.
      expect(Array.map(asked, (a) => a.parts)).toEqual([["c 60x30"], ["b 60x30", "q 60x30"], ["a 60x30", "p 60x30"]])
    }))
})

describe("the engine of a group", () => {
  const by = (rules: ReadonlyArray<Layout.Asked>, offered: ReadonlyArray<string>) => {
    const { asked, engine } = asking()
    return Effect.map(
      engine("mine").run(under(nested, rules), SPACING, { engines: Array.map(offered, (name) => engine(name)) }),
      (placed) => ({ by: Array.map(asked, (a) => a.by), placed })
    )
  }

  it.effect("is the one its rule names, for the groups inside it too", () =>
    Effect.gen(function*() {
      expect((yield* by([{ _tag: "Group", group: "g", engine: "other" }], ["other"])).by).toEqual([
        "other",
        "other",
        "mine"
      ])
      expect((yield* by([{ _tag: "Group", group: "h", engine: "other" }], ["other"])).by).toEqual([
        "other",
        "mine",
        "mine"
      ])
    }))

  it.effect("is the one a run was handed before the built-in of that name", () =>
    Effect.gen(function*() {
      const rules: ReadonlyArray<Layout.Asked> = [{ _tag: "Group", group: "g", engine: "tree" }]
      expect((yield* by(rules, ["tree"])).by).toEqual(["tree", "tree", "mine"])
      // Handed another, it is the built-in, which keeps nothing here.
      const { by: names, placed } = yield* by(rules, ["other"])
      expect(names).toEqual(["mine"])
      expect(said(placed).problems).toEqual([])
    }))

  it.effect("is the one around it when none has the name, and the problem's fix names that one", () =>
    Effect.gen(function*() {
      const rules: ReadonlyArray<Layout.Asked> = [
        { _tag: "Group", group: "g", engine: "other" },
        { _tag: "Group", group: "h", engine: "gone" }
      ]
      const { by: names, placed } = yield* by(rules, ["other"])
      expect(names).toEqual(["other", "other", "mine"])
      expect(placed.problems).toMatchObject([{
        code: "unknown-engine",
        at: "/layout/rules/1",
        message: "no engine named gone is available for group h",
        fix: [{ op: "replace", path: "/layout/rules/1/engine", value: "other" }]
      }])
      const { expected } = placed.problems?.[0] ?? {}
      expect(expected).toEqual(["other", ...Array.map(Layout.builtins, (e) => e.name)])
    }))

  it.effect("lays out each group of a graph that the engine would lay out as a whole, once a rule asks it to", () =>
    Effect.gen(function*() {
      const { asked, engine } = asking()
      const whole = engine("whole", { meta: { wholeGraph: true } })
      const turned: Layout.Asked = { _tag: "Group", group: "g", direction: "LR" }
      yield* whole.run(under(nested, [turned]), SPACING)
      // One level, with every part and the group's own rule, which the engine keeps itself.
      expect(Array.map(asked, (a) => [a.parts.length, a.rules])).toEqual([[5, [turned]]])
      yield* whole.run(under(nested, [{ ...turned, gap: 3 }]), SPACING)
      expect(Array.map(asked.slice(1), (a) => a.parts.length)).toEqual([1, 3, 3])
    }))

  it.effect("shares one cap on units with the others, and shows nobody a group for the drawing", () =>
    Effect.gen(function*() {
      const shown: Array<unknown> = []
      const steps = placing(places, {
        run: (graph) =>
          Effect.gen(function*() {
            shown.push(yield* Kernel.Provisional)
            return yield* Kernel.cooperative({
              init: () => ({ left: 4 }),
              step: (state) => ({ units: 1, done: --state.left === 0 ? placedBy(places)(graph) : undefined })
            })
          })
      })
      const within = (maxUnits: number) =>
        steps.run(nested, SPACING).pipe(
          Effect.provideService(Kernel.Budget, Kernel.limits({ maxUnits })),
          Effect.provideService(Kernel.Provisional, () => undefined)
        )
      // Three levels of 4 units each.
      expect((yield* within(12)).height).toBe(415)
      expect(yield* Effect.flip(within(11))).toBeInstanceOf(Kernel.BudgetExceeded)
      expect(shown.slice(0, 3)).toEqual([undefined, undefined, undefined])
    }))
})

describe("the rules a level is asked", () => {
  const all: ReadonlyArray<Layout.Tag> = ["Align", "Order", "Rank", "Pin", "Gap", "Port", "Group"]
  /** The rules of each level, h's, g's and the root's. */
  const levels = (rules: ReadonlyArray<Layout.Asked>) => {
    const { asked, engine } = asking()
    return Effect.map(
      engine("table", { honors: all }).run(under(nested, rules), SPACING),
      () => Array.map(asked, (a) => a.rules)
    )
  }
  const order = (...targets: ReadonlyArray<string>): Layout.Asked => ({ _tag: "Order", targets })
  const cases: ReadonlyArray<readonly [string, Layout.Asked, ReadonlyArray<ReadonlyArray<Layout.Asked>>]> = [
    ["on a group's parts at that group", order("x", "y"), [[], [order("x", "y")], []]],
    ["on parts of several at each, with its own", order("s", "y", "z", "x"), [[order("z")], [order("y", "x")], [
      order("s")
    ]]],
    ["on a group at the level around it", order("h", "x"), [[], [order("h", "x")], []]],
    ["on two parts, whole or not at all", { _tag: "Gap", from: "x", to: "s", axis: "x", min: 1 }, [[], [], []]],
    ["on a line at the level it runs in", { _tag: "Port", lines: ["yz", "zt"], end: "to", side: "left" }, [
      [],
      [{ _tag: "Port", lines: ["yz"], end: "to", side: "left" }],
      [{ _tag: "Port", lines: ["zt"], end: "to", side: "left" }]
    ]],
    ["of a move after the placement at none", { _tag: "Nudge", targets: ["x"], dx: 1 }, [[], [], []]],
    ["of a group itself at none", { _tag: "Group", group: "g" }, [[], [], []]]
  ]
  for (const [name, rule, expected] of cases) {
    it.effect(`are one ${name}`, () =>
      Effect.gen(function*() {
        expect(yield* levels([rule])).toEqual(expected)
      }))
  }

  it.effect("are without a pin for another form", () =>
    Effect.gen(function*() {
      const { asked, engine } = asking()
      const pin = (form: string): Layout.Asked => ({ _tag: "Pin", part: "t", x: 96, form })
      yield* engine("table", { honors: all }).run(
        { ...under(nested, [pin("phone"), pin("wide")]), form: "wide" },
        SPACING
      )
      expect(asked[2]?.rules).toEqual([pin("wide")])
    }))
})

/** s, then x and y in the group g. */
const flat: Layout.Graph = {
  direction: "TB",
  nodes: [node("s"), node("x", "g"), node("y", "g")],
  edges: [],
  groups: [{ id: "g", padding: 16 }],
  rules: []
}

/** What is said of a graph's rules by an engine that honours `honors`, its parts at a table's places. */
const saying = (
  rules: ReadonlyArray<Layout.Asked>,
  honors: ReadonlyArray<Layout.Tag>,
  at: Places = {},
  options: Partial<Layout.Engine> = {}
) => placing(at, { honors, ...options }).run(under(flat, rules), SPACING)

describe("what is said of a rule", () => {
  it.effect("that names no part: that, with a fix that removes it", () =>
    Effect.gen(function*() {
      const placed = yield* saying([{ _tag: "Rank", targets: ["gone"], rank: "first" }], ["Group", "Rank"])
      expect(placed.unmet).toEqual([])
      expect(placed.problems).toEqual([
        Problem.removable("unmet", "/layout/rules/0", "the Rank rule names no part")
      ])
    }))

  it.effect("that the engine does not honour: the first engine that does", () =>
    Effect.gen(function*() {
      const placed = yield* saying([{ _tag: "Distribute", targets: ["s", "g"], axis: "x" }], ["Group"])
      expect(placed.problems).toMatchObject([{
        code: "unhonored",
        at: "/layout/rules/0",
        message: "the table engine does not honour Distribute",
        expected: "stress",
        fix: [{ op: "add", path: "/layout/engine", value: "stress" }]
      }])
    }))

  it.effect("that a group's engine does not honour: a rule that gives the group one that does", () =>
    Effect.gen(function*() {
      const placed = yield* saying([{ _tag: "Near", targets: ["x", "y"] }], ["Group"])
      expect(placed.problems).toMatchObject([{
        code: "unhonored",
        message: "the table engine does not honour Near in group g",
        fix: [{ op: "add", path: "/layout/rules/-", value: { _tag: "Group", group: "g", engine: "stress" } }]
      }])
    }))

  it.effect("on parts of two levels, neither of which honours it: once", () =>
    Effect.gen(function*() {
      const placed = yield* saying([{ _tag: "Near", targets: ["x", "s"] }], ["Group"])
      expect(said(placed)).toEqual({ unmet: [], problems: ["unhonored /layout/rules/0"] })
    }))

  it.effect("on parts of two levels, that the engine honours: it is unmet, for no level can keep it", () =>
    Effect.gen(function*() {
      const across: Layout.Asked = { _tag: "Align", targets: ["s", "x"], axis: "y" }
      expect(said(yield* saying([across], ["Group", "Align"]))).toEqual({ unmet: ["Align"], problems: [] })
      const inside: Layout.Asked = { _tag: "Align", targets: ["y", "x"], axis: "y" }
      expect(said(yield* saying([inside], ["Group", "Align"]))).toEqual({ unmet: [], problems: [] })
    }))

  it.effect("for a group, when the engine lays none out: one that does", () =>
    Effect.gen(function*() {
      const placed = yield* saying([{ _tag: "Group", group: "g", direction: "LR" }], [])
      expect(placed.problems).toMatchObject([{ code: "unhonored", at: "/layout/rules/0", expected: "layered" }])
    }))

  it.effect("of a size, a nudge or a free port, which every engine takes: nothing", () =>
    Effect.gen(function*() {
      const placed = yield* saying([
        { _tag: "Size", targets: ["x"], width: 60 },
        { _tag: "Nudge", targets: ["x"], dx: 1 },
        { _tag: "Port", lines: ["l"], end: "from", side: "left", free: true, pointer: Layout.OWN }
      ], [])
      expect(said(placed)).toEqual({ unmet: [], problems: [] })
    }))

  it.effect("the library asks for itself: nothing", () =>
    Effect.gen(function*() {
      const own = { pointer: Layout.OWN }
      const placed = yield* saying([
        { _tag: "Near", targets: ["s", "g"], ...own },
        { _tag: "Rank", targets: ["gone"], rank: "first", ...own },
        { _tag: "Pin", part: "s", x: 999, ...own }
      ], ["Group", "Pin"])
      expect(said(placed)).toEqual({ unmet: [], problems: [] })
    }))

  it.effect("by the engine itself: that, once", () =>
    Effect.gen(function*() {
      const own = Problem.make("unmet", "/layout/rules/7", "mine")
      const other = Problem.make("unmet", "/layout/rules/8", "mine")
      const { problems } = yield* saying([], ["Group"], {}, {
        run: (graph) => Effect.succeed(placedBy({}, { problems: [own, other] })(graph))
      })
      expect(problems).toEqual([own, other])
    }))
})

describe("a rule that another overrides", () => {
  // x and y are 100 px apart, y the lower; s is where no rule puts it.
  const at: Places = { x: [30, 15], y: [130, 45], s: [500, 15], g: [300, 300] }
  const pin = (part: string, to: { readonly x?: number; readonly y?: number }): Layout.Asked => ({
    _tag: "Pin",
    part,
    ...to
  })
  const align = (axis: Layout.Axis, ...targets: ReadonlyArray<string>): Layout.Asked => ({
    _tag: "Align",
    targets,
    axis
  })
  const over = (rules: ReadonlyArray<Layout.Asked>) => saying(rules, ["Group", "Pin", "Align"], at)

  const clashes: ReadonlyArray<readonly [string, ReadonlyArray<Layout.Asked>, string]> = [
    ["a later pin of the same axis", [pin("x", { x: 9 }), pin("x", { x: 30 })], "a later Pin rule places x on x too"],
    [
      "a later pin of its second axis",
      [pin("x", { x: 30, y: 9 }), pin("x", { y: 15 })],
      "a later Pin rule places x on y too"
    ],
    ["a later line-up", [pin("x", { y: 9 }), align("y", "x")], "a later Align rule places x on y too"],
    [
      "a later pin of one of the parts lined up",
      [align("y", "x", "y"), pin("y", { y: 45 })],
      "a later Pin rule places y on y too"
    ]
  ]
  for (const [name, rules, why] of clashes) {
    it.effect(`is a clash with ${name}`, () =>
      Effect.gen(function*() {
        const placed = yield* over(rules)
        expect(placed.unmet).toEqual([])
        expect(placed.problems).toEqual([
          Problem.make("clash", "/layout/rules/0", `${why}; the later wins`, { related: ["/layout/rules/1"] })
        ])
      }))
  }

  const alone: ReadonlyArray<readonly [string, ReadonlyArray<Layout.Asked>]> = [
    ["of the other axis", [pin("x", { x: 9 }), pin("x", { y: 15 })]],
    ["of another part", [pin("x", { x: 9 }), pin("y", { x: 130 })]],
    ["on the other axis for a line-up", [pin("x", { x: 9 }), align("y", "x")]],
    ["that is earlier", [pin("x", { x: 30 }), pin("x", { x: 9 })]]
  ]
  for (const [name, rules] of alone) {
    it.effect(`is unmet, and no clash, beside one ${name}`, () =>
      Effect.gen(function*() {
        expect(said(yield* over(rules))).toEqual({ unmet: ["Pin"], problems: [] })
      }))
  }
})

describe("a pin that puts a part before the lines into it", () => {
  const drawn = (direction: Layout.Direction, pin: { readonly x?: number; readonly y?: number }, flowOriented = true) =>
    placing({ a: [200, 300] }, { honors: ["Pin"], meta: { flowOriented } }).run(
      { direction, nodes: [node("a")], edges: [], groups: [], rules: [{ _tag: "Pin", part: "a", ...pin }] },
      SPACING
    )
  // a is drawn at 200, 300. Its pin lies back along the flow by so much.
  const back = [["TB", { y: 210 }, 90], ["BT", { y: 340 }, 40], ["LR", { x: 199 }, 1], ["RL", { x: 270 }, 70]] as const
  for (const [direction, pin, px] of back) {
    it.effect(`is said, and how far along it is drawn, in a flow ${direction}`, () =>
      Effect.gen(function*() {
        const placed = yield* drawn(direction, pin)
        expect(placed.unmet).toEqual([])
        expect(placed.problems).toEqual([
          Problem.make(
            "pin-against-flow",
            "/layout/rules/0",
            `the pin puts a before the lines into it; it is drawn ${px} px along`
          )
        ])
      }))
  }

  const plain = [
    ["further along the flow", "TB", { y: 310 }, true],
    ["across the flow", "TB", { x: 100 }, true],
    ["in an engine with no flow", "TB", { y: 210 }, false]
  ] as const
  for (const [name, direction, pin, flow] of plain) {
    it.effect(`is only unmet ${name}`, () =>
      Effect.gen(function*() {
        expect(said(yield* drawn(direction, pin, flow))).toEqual({ unmet: ["Pin"], problems: [] })
      }))
  }
})

describe("the frame of a placement", () => {
  /** Two parts, 60 by 30, and a line between them with a label of 40 by 14, all where they are told to be. */
  const frame = (at: Places, options: {
    readonly honors?: ReadonlyArray<Layout.Tag>
    readonly exact?: boolean
    readonly rules?: ReadonlyArray<Layout.Asked>
    readonly label?: readonly [number, number]
    readonly line?: ReadonlyArray<number>
  }) => {
    const graph: Layout.Graph = {
      direction: "TB",
      nodes: [node("a"), node("b")],
      edges: [{ ...edge("a", "b"), label: { width: 40, height: 14 } }],
      groups: [],
      rules: options.rules ?? []
    }
    // Unless it is told, the line runs from the one middle to the other.
    const { a = [0, 0], b = [0, 0] } = at
    const { honors = [], label, line = [...a, ...a, ...b, ...b] } = options
    const engine = placing({}, {
      honors,
      meta: { ownsRoutes: true },
      capabilities: {
        honours: new Set(options.exact === true ? honors : []),
        interactive: false,
        incremental: false,
        deterministic: true
      },
      run: (g) =>
        Effect.succeed(
          placedBy(at, {
            routes: [Float64Array.from(line)],
            ...(label === undefined ? {} : { labels: Float64Array.from(label) })
          })(g)
        )
    })
    return Effect.map(engine.run(graph, SPACING), (placed) => ({
      a: middles(graph, placed)["a"],
      b: middles(graph, placed)["b"],
      size: [placed.width, placed.height],
      origin: placed.origin,
      line: Array.map([...placed.routes[0] ?? []].slice(0, 2), tidy),
      label: Array.map([...placed.labels ?? []], tidy)
    }))
  }

  it.effect("starts at zero, wherever the engine put its parts, its lines and labels with them", () =>
    Effect.gen(function*() {
      // a's left at 70 and its top at 85, b's right at 230 and its foot at 135.
      const line = [100, 100, 100, 100, 100, 100, 200, 120]
      expect(yield* frame({ a: [100, 100], b: [200, 120] }, { label: [150, 110], line })).toEqual({
        a: [30, 15],
        b: [130, 35],
        size: [160, 50],
        origin: undefined,
        line: [30, 15],
        label: [80, 25]
      })
    }))

  it.effect("starts at zero from places below zero too", () =>
    Effect.gen(function*() {
      const line = [-100, -100, -100, -100, -100, -100, 0, 0]
      const { a, b, size } = yield* frame({ a: [-100, -100], b: [0, 0] }, { line })
      expect([a, b, size]).toEqual([[30, 15], [130, 115], [160, 130]])
    }))

  it.effect("holds a label past the parts, and moves everything for one past their top or left", () =>
    Effect.gen(function*() {
      // Under the parts: 40 by 14 with its middle at 80, 100, so its foot at 107.
      const below = yield* frame({ a: [30, 15], b: [130, 15] }, { label: [80, 100] })
      expect([below.a, below.size]).toEqual([[30, 15], [160, 107]])
      // At 10, 0 its left is at -10 and its top at -7.
      const over = yield* frame({ a: [30, 15], b: [130, 15] }, { label: [10, 0] })
      expect([over.a, over.label, over.size]).toEqual([[40, 22], [20, 7], [170, 37]])
    }))

  it.effect("passes over a label that has no place", () =>
    Effect.gen(function*() {
      const { a, label, size } = yield* frame({ a: [30, 15], b: [130, 15] }, { label: [NaN, 400] })
      expect([a, size]).toEqual([[30, 15], [160, 30]])
      expect(label).toEqual([NaN, NaN])
    }))

  it.effect("is the engine's own for one that keeps pins to the letter, and says where it starts", () =>
    Effect.gen(function*() {
      const exact = { honors: ["Pin"], exact: true } as const
      const right = yield* frame({ a: [100, 100], b: [200, 100] }, exact)
      expect([right.a, right.size, right.origin]).toEqual([[100, 100], [230, 115], undefined])
      // a's left is 80 px past the edge, and nothing is past the top.
      const past = yield* frame({ a: [-50, 40], b: [200, 100] }, exact)
      expect([past.a, past.size, past.origin]).toEqual([[-50, 40], [230, 115], { x: -80, y: 0 }])
    }))

  it.effect("is the engine's own for another that honours pins once a rule pins a part", () =>
    Effect.gen(function*() {
      const at: Places = { a: [100, 100], b: [200, 100] }
      const pinned = (part: string): ReadonlyArray<Layout.Asked> => [{ _tag: "Pin", part, x: 100 }]
      expect((yield* frame(at, { honors: ["Pin"], rules: pinned("a") })).a).toEqual([100, 100])
      expect((yield* frame(at, { honors: ["Pin"] })).a).toEqual([30, 15])
      expect((yield* frame(at, { honors: ["Pin"], rules: pinned("gone") })).a).toEqual([30, 15])
      expect((yield* frame(at, { rules: pinned("a") })).a).toEqual([30, 15])
    }))
})

describe("Layout.leastWidth", () => {
  const wide = (id: string, width: number, group?: string) => ({ ...node(id, group), width })
  const graph: Layout.Graph = {
    direction: "TB",
    nodes: [wide("s", 60), wide("x", 100, "g"), wide("y", 90, "g"), wide("z", 120, "h")],
    edges: [],
    groups: [{ id: "g", padding: 16 }, { id: "h", parent: "g", padding: 5, label: { width: 130, height: 14 } }],
    rules: []
  }
  const least = (g: Layout.Graph, honors: ReadonlyArray<Layout.Tag> = ["Group"]) =>
    Layout.leastWidth(placing({}, { honors }), g, SPACING)

  it("is that of the widest part, or of the widest group with what is inside it", () => {
    expect(least({ ...graph, groups: [] })).toBe(120)
    // h's caption is wider than z: 130 + 5 + 5. That is g's widest part: 140 + 16 + 16.
    expect(least(graph)).toBe(172)
    expect(least({ ...graph, nodes: [...graph.nodes, wide("t", 300)] })).toBe(300)
    expect(least({ ...graph, nodes: [], groups: [] })).toBe(0)
  })

  it("is not known before the placement by an engine that lays no group out by itself", () => {
    expect(least(graph, [])).toBe(0)
  })

  it("is, for the layered engine with no rules, that of its ranks one after another, or of its widest rank", () => {
    // a, 60 px wide, before b and c, 100 and 30: 48 px from rank to rank, and 24 px between two in one.
    const flow = (direction: Layout.Direction, more: Partial<Layout.Graph> = {}): Layout.Graph => ({
      direction,
      nodes: [node("a"), wide("b", 100), wide("c", 30)],
      edges: [edge("a", "b"), edge("a", "c")],
      groups: [],
      rules: [],
      ...more
    })
    const of = (g: Layout.Graph, engine = Layout.layered) => Layout.leastWidth(engine, g, SPACING)
    expect([of(flow("LR")), of(flow("RL"))]).toEqual([60 + 48 + 100, 60 + 48 + 100])
    expect([of(flow("TB")), of(flow("BT"))]).toEqual([100 + 24 + 30, 100 + 24 + 30])
    // Under a rule, or by another engine, no less than its widest part.
    const order: Layout.Rule = { _tag: "Order", targets: ["c", "b"] }
    expect([of(flow("LR", { rules: [order] })), of(flow("LR"), Layout.grid)]).toEqual([100, 100])
    // In a group, with 16 px round it, beside nothing.
    const inside = { nodes: [node("a", "g"), wide("b", 100, "g")], edges: [edge("a", "b")] }
    expect(of(flow("LR", { ...inside, groups: [{ id: "g", padding: 16 }] }))).toBe(60 + 48 + 100 + 32)
  })

  it("is that of the engine a group's rule names among those handed over", () => {
    const rules: ReadonlyArray<Layout.Asked> = [{ _tag: "Group", group: "g", engine: "layered", direction: "LR" }]
    // x and y are two parts with no line between them, one above the other in a flow to the right: g holds the widest.
    expect(Layout.leastWidth(placing({}), under(graph, rules), SPACING)).toBe(172)
  })
})
