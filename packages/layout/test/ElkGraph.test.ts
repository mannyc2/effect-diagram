/**
 * What ELK is asked, and how its answer is read, with a stand-in for ELK (`Elk.Elk`) that keeps what it is handed and
 * answers by hand: a request as ELK's JSON graph, in the words of ELK's reference, and an answer in the root's frame as
 * a placement. How ELK itself places is in Elk.test.ts.
 */
import * as Elk from "@effect-diagram/layout/Elk"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { edge, node, SPACING } from "./fixtures.ts"
import { bends, frames, handles, labelOf, middles, said } from "./placing.ts"

/** A part of ELK's JSON graph: a node, the root, or a port. */
interface Shape {
  readonly id: string
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly width?: number | undefined
  readonly height?: number | undefined
  readonly layoutOptions?: Readonly<Record<string, string>> | undefined
  readonly ports?: ReadonlyArray<Shape> | undefined
  readonly children?: ReadonlyArray<Shape> | undefined
}
const inner = Schema.suspend((): Schema.Codec<Shape> => Shape)
const Shape: Schema.Codec<Shape> = Schema.Struct({
  id: Schema.String,
  x: Schema.optional(Schema.Finite),
  y: Schema.optional(Schema.Finite),
  width: Schema.optional(Schema.Finite),
  height: Schema.optional(Schema.Finite),
  layoutOptions: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  ports: Schema.optional(Schema.Array(inner)),
  children: Schema.optional(Schema.Array(inner))
})
const Lines = Schema.Struct({
  edges: Schema.Array(Schema.Struct({
    id: Schema.String,
    sources: Schema.Array(Schema.String),
    targets: Schema.Array(Schema.String),
    labels: Schema.optional(Schema.Array(Schema.Struct({
      text: Schema.String,
      width: Schema.Finite,
      height: Schema.Finite
    })))
  }))
})

/** ELK as a solver that gives `answer`, each graph it is handed kept in `told`. */
const answering = (answer: () => PromiseLike<unknown>, told: Array<unknown> = []): Layer.Layer<Solver.Solver> =>
  Layer.provide(
    Elk.layerSolver,
    Layer.succeed(
      Elk.Elk,
      Elk.Elk.of({
        layout: (graph) => {
          told.push(graph)
          return answer()
        }
      })
    )
  )

/** a and b, 60 by 30, and a line from a to b. */
const request: Solver.Request = {
  kind: "layered",
  spacing: SPACING,
  direction: "TB",
  nodes: [node("a"), node("b")],
  edges: [edge("a", "b")],
  groups: [],
  rules: []
}

const readShape = /*#__PURE__*/ Schema.decodeUnknownEffect(Shape)
const readLines = /*#__PURE__*/ Schema.decodeUnknownEffect(Lines)

/** The graph ELK is handed for a request. */
const asked = (more: Partial<Solver.Request>) => {
  const told: Array<unknown> = []
  return Effect.gen(function*() {
    yield* Solver.solve({ ...request, ...more })
    const { children = [], layoutOptions = {} } = yield* readShape(told[0])
    const { edges } = yield* readLines(told[0])
    return { nodes: children, options: layoutOptions, edges }
  }).pipe(Effect.provide(answering(() => Promise.resolve({ id: "root" }), told)))
}

describe("what ELK is asked", () => {
  it.effect("is each part with its size, and each line by its two ends, with its label's", () =>
    Effect.gen(function*() {
      const { edges, nodes } = yield* asked({
        nodes: [node("a"), { ...node("b"), width: 90 }],
        edges: [edge("a", "b"), { ...edge("b", "a"), label: { width: 40, height: 14 } }]
      })
      expect(Array.map(nodes, (n) => [n.id, n.width, n.height])).toEqual([["a", 60, 30], ["b", 90, 30]])
      // ELK passes over a label with no text, so it has some.
      expect(edges).toEqual([
        { id: "ab", sources: ["a"], targets: ["b"] },
        { id: "ba", sources: ["b"], targets: ["a"], labels: [{ text: "ba", width: 40, height: 14 }] }
      ])
    }))

  it.effect("has the sizes that Size rules give", () =>
    Effect.gen(function*() {
      const { nodes } = yield* asked({ rules: [{ _tag: "Size", targets: ["b"], width: 100, height: 50 }] })
      expect(Array.map(nodes, (n) => [n.width, n.height])).toEqual([[60, 30], [100, 50]])
    }))

  it.effect("has every coordinate in the root's frame", () =>
    Effect.gen(function*() {
      const { options } = yield* asked({})
      expect(options).toMatchObject({ "elk.json.shapeCoords": "ROOT", "elk.json.edgeCoords": "ROOT" })
    }))

  const algorithms: ReadonlyArray<readonly [kind: string, algorithm: string]> = [
    ["layered", "layered"],
    ["tree", "mrtree"],
    ["radial", "radial"],
    ["stress", "stress"],
    ["force", "force"],
    ["grid", "rectpacking"],
    ["box", "box"],
    ["manual", "fixed"],
    ["mrtree", "mrtree"],
    ["rectpacking", "rectpacking"],
    ["fixed", "fixed"],
    ["rail", "layered"]
  ]
  for (const [kind, algorithm] of algorithms) {
    it.effect(`is its ${algorithm} algorithm for a request of kind ${kind}`, () =>
      Effect.gen(function*() {
        expect((yield* asked({ kind })).options["elk.algorithm"]).toBe(algorithm)
      }))
  }

  for (const [direction, word] of [["TB", "DOWN"], ["BT", "UP"], ["LR", "RIGHT"], ["RL", "LEFT"]] as const) {
    it.effect(`runs ${word} for ${direction}`, () =>
      Effect.gen(function*() {
        expect((yield* asked({ direction })).options["elk.direction"]).toBe(word)
      }))
  }

  // g holds b and h, and h holds c.
  const nested = {
    nodes: [node("a"), node("b", "g"), node("c", "h")],
    groups: [
      { id: "g", padding: 16, label: { width: 150, height: 14 } },
      { id: "h", parent: "g", padding: 8 },
      { id: "empty", padding: 10 }
    ]
  }

  it.effect("holds each group's parts in the group, laid out with everything else", () =>
    Effect.gen(function*() {
      const { nodes, options } = yield* asked(nested)
      const tree = (n: Shape): unknown => [n.id, ...Array.map(n.children ?? [], tree)]
      expect(Array.map(nodes, tree)).toEqual([["g", ["h", ["c"]], ["b"]], ["empty"], ["a"]])
      expect(options["elk.hierarchyHandling"]).toBe("INCLUDE_CHILDREN")
      expect((yield* asked({})).options["elk.hierarchyHandling"]).toBe("SEPARATE_CHILDREN")
    }))

  /** The options of the groups g, h and `empty`. */
  const groupsOf = (more: Partial<Solver.Request>) =>
    Effect.map(
      asked({ ...nested, ...more }),
      ({ nodes: [g, empty] }) => Array.map([g, g?.children?.[0], empty], (n) => n?.layoutOptions ?? {})
    )

  it.effect("gives a group its padding, with its caption's height and 4 px more at the top", () =>
    Effect.gen(function*() {
      expect(Array.map(yield* groupsOf({}), (o) => o["elk.padding"])).toEqual([
        "[top=34,left=16,bottom=16,right=16]",
        "[top=8,left=8,bottom=8,right=8]",
        "[top=10,left=10,bottom=10,right=10]"
      ])
    }))

  it.effect("gives a group its least size, turned for layered down or up, but for a group of nothing", () =>
    Effect.gen(function*() {
      const least = (o: Readonly<Record<string, string>>) => o["elk.nodeSize.minimum"]
      // g's caption is 150 wide: 150 + 16 + 16 by 34 + 16. `empty` has room for 48 by 24.
      const across = ["(182,50)", "(16,16)", "(68,44)"]
      expect(Array.map(yield* groupsOf({ direction: "LR" }), least)).toEqual(across)
      expect(Array.map(yield* groupsOf({ kind: "tree" }), least)).toEqual(across)
      expect(Array.map(yield* groupsOf({ direction: "BT" }), least)).toEqual(["(50,182)", "(16,16)", "(68,44)"])
      expect(Array.map(yield* groupsOf({}), (o) => o["elk.nodeSize.constraints"])).toEqual(
        Array.replicate("MINIMUM_SIZE", 3)
      )
    }))

  it.effect("starts from where parts were, and keeps their ranks and orders in a flat flow", () =>
    Effect.gen(function*() {
      const previous = new Map([["a", { x: 100, y: 50 }], ["gone", { x: 1, y: 1 }]])
      const { nodes, options } = yield* asked({ previous })
      // From a's middle to its top left corner.
      expect(Array.map(nodes, (n) => [n.x, n.y])).toEqual([[70, 35], [undefined, undefined]])
      const strategies = Array.map(
        ["cycleBreaking", "layering", "crossingMinimization"],
        (s) => `elk.layered.${s}.strategy`
      )
      expect([options["elk.interactive"], ...Array.map(strategies, (s) => options[s])]).toEqual([
        "true",
        ...Array.replicate("INTERACTIVE", 3)
      ])
      for (const more of [{ previous, ...nested }, { previous, kind: "stress" }]) {
        const other = (yield* asked(more)).options
        expect([other["elk.interactive"], ...Array.map(strategies, (s) => other[s])]).toEqual([
          "true",
          ...Array.replicate(undefined, 3)
        ])
      }
      expect((yield* asked({})).options["elk.interactive"]).toBeUndefined()
    }))

  it.effect("has no line between a part and a group round it, but in layered, which takes one", () =>
    Effect.gen(function*() {
      const lines = { ...nested, edges: [edge("c", "g"), edge("g", "b"), edge("a", "g"), edge("b", "c")] }
      const ids = (more: Partial<Solver.Request>) =>
        Effect.map(asked({ ...lines, ...more }), ({ edges }) => Array.map(edges, (e) => e.id))
      expect(yield* ids({ kind: "tree" })).toEqual(["ag", "bc"])
      expect(yield* ids({})).toEqual(["cg", "gb", "ag", "bc"])
    }))
})

describe("the ports ELK is asked for", () => {
  type Port = Extract<Layout.Rule, { readonly _tag: "Port" }>
  const port = (
    lines: ReadonlyArray<string>,
    side: Layout.Side,
    more: { readonly end?: Port["end"]; readonly order?: number } & Pick<Layout.Asked, "offset" | "port" | "free"> = {}
  ): Layout.Asked => ({ _tag: "Port", lines, end: "from", side, ...more })

  /** a's ports in ELK's order, each by the lines that leave by it; and what a and each port are told. */
  const portsOf = (
    rules: ReadonlyArray<Layout.Asked>,
    lines: ReadonlyArray<string>,
    more: Partial<Solver.Request> = {}
  ) =>
    Effect.gen(function*() {
      const edges = Array.map(lines, (id) => ({ id, from: "a", to: "b" }))
      const { edges: drawn, nodes } = yield* asked({ edges, rules, ...more })
      const a = Array.filter(nodes, (n) => n.id === "a")[0]
      return {
        constraint: a?.layoutOptions?.["elk.portConstraints"],
        ports: Array.map(a?.ports ?? [], (p) => ({
          lines: Array.map(Array.filter(drawn, (e) => e.sources[0] === p.id), (e) => e.id),
          side: p.layoutOptions?.["elk.port.side"],
          index: p.layoutOptions?.["elk.port.index"],
          at: [p.x, p.y]
        }))
      }
    })
  const nowhere = [undefined, undefined]

  it.effect("are none for a line no rule names, which is tied to its part", () =>
    Effect.gen(function*() {
      expect(yield* portsOf([port(["other"], "left")], ["l"])).toEqual({ constraint: undefined, ports: [] })
    }))

  it.effect("are one for each line, on its side", () =>
    Effect.gen(function*() {
      expect(yield* portsOf([port(["l", "m"], "right")], ["l", "m", "n"])).toEqual({
        constraint: "FIXED_SIDE",
        ports: [
          { lines: ["l"], side: "EAST", index: undefined, at: nowhere },
          { lines: ["m"], side: "EAST", index: undefined, at: nowhere }
        ]
      })
    }))

  const sides: ReadonlyArray<readonly [Layout.Side, Layout.Direction, string]> = [
    ["top", "LR", "NORTH"],
    ["bottom", "LR", "SOUTH"],
    ["left", "TB", "WEST"],
    ["before", "TB", "NORTH"],
    ["after", "TB", "SOUTH"],
    ["after", "BT", "NORTH"],
    ["after", "LR", "EAST"],
    ["after", "RL", "WEST"],
    ["start", "TB", "WEST"],
    ["end", "LR", "SOUTH"]
  ]
  for (const [side, direction, word] of sides) {
    it.effect(`are to the ${word} for ${side} in ${direction}`, () =>
      Effect.gen(function*() {
        const { ports } = yield* portsOf([port(["l"], side)], ["l"], { direction })
        expect(Array.map(ports, (p) => p.side)).toEqual([word])
      }))
  }

  it.effect("are numbered round the part clockwise from its top left, when any has an order", () =>
    Effect.gen(function*() {
      // Two lines a side, the second in order asked first: read left to right, or down.
      const all = Array.flatMap(["top", "right", "bottom", "left"] as const, (side) => [
        port([`${side}2`], side, { order: 2 }),
        port([`${side}1`], side, { order: 1 })
      ])
      const lines = Array.flatMap(["left", "bottom", "right", "top"], (side) => [`${side}1`, `${side}2`])
      const { constraint, ports } = yield* portsOf(all, lines)
      expect(constraint).toBe("FIXED_ORDER")
      expect(Array.map(ports, (p) => [p.lines[0], p.index])).toEqual([
        ["top1", "0"],
        ["top2", "1"],
        ["right1", "2"],
        ["right2", "3"],
        ["bottom2", "4"],
        ["bottom1", "5"],
        ["left2", "6"],
        ["left1", "7"]
      ])
    }))

  it.effect("put one with no order after those of its side that have one", () =>
    Effect.gen(function*() {
      const { ports } = yield* portsOf([port(["l"], "top"), port(["m"], "top", { order: 5 })], ["l", "m"])
      expect(Array.map(ports, (p) => p.lines[0])).toEqual(["m", "l"])
    }))

  it.effect("are at their offsets when any has one, the others in the middle of their sides", () =>
    Effect.gen(function*() {
      // a is 60 by 30; an offset past the end of a side is held to it.
      const rules = [
        port(["l"], "bottom", { offset: 10 }),
        port(["m"], "left", { order: 1 }),
        port(["n"], "right", { offset: 99 })
      ]
      const { constraint, ports } = yield* portsOf(rules, ["l", "m", "n"])
      expect(constraint).toBe("FIXED_POS")
      expect(Array.map(ports, (p) => [p.lines[0], p.at, p.index])).toEqual([
        ["n", [60, 30], undefined],
        ["l", [10, 30], undefined],
        ["m", [0, 15], undefined]
      ])
    }))

  it.effect("are one for all the lines that name it, and ELK's to place when it is free", () =>
    Effect.gen(function*() {
      const out = { port: "out", free: true }
      expect(yield* portsOf([port(["l", "n"], "right", out)], ["l", "m", "n"])).toEqual({
        constraint: "FREE",
        ports: [{ lines: ["l", "n"], side: undefined, index: undefined, at: nowhere }]
      })
      // Beside one with a side, the free one still has none.
      const { constraint, ports } = yield* portsOf([port(["l"], "right", out), port(["m"], "top")], ["l", "m"])
      expect([constraint, Array.map(ports, (p) => p.side)]).toEqual(["FIXED_SIDE", [undefined, "NORTH"]])
    }))

  it.effect("are at the end a rule names, and none at a group", () =>
    Effect.gen(function*() {
      const graph = { nodes: [node("a"), node("b", "g")], groups: [{ id: "g", padding: 16 }] }
      const { edges, nodes } = yield* asked({
        ...graph,
        edges: [edge("a", "b"), edge("a", "g")],
        rules: [port(["ab"], "left", { end: "to" }), port(["ag"], "left", { end: "to" })]
      })
      const [g, a] = nodes
      expect(a?.ports).toEqual([])
      expect(g?.ports ?? []).toEqual([])
      const b = g?.children?.[0]
      expect(Array.map(edges, (e) => [e.sources, e.targets])).toEqual([[["a"], [b?.ports?.[0]?.id]], [["a"], ["g"]]])
    }))
})

/** How a request is placed by an answer of ELK's. */
const read = (more: Partial<Solver.Request>, answer: object) => {
  const of = { ...request, ...more }
  return Effect.map(
    Solver.solve(of).pipe(Effect.provide(answering(() => Promise.resolve({ id: "root", ...answer })))),
    (placed) => ({ of, placed })
  )
}

/** A line of ELK's, with one section through these points. */
const drawnBy = (id: string, ...points: ReadonlyArray<readonly [number, number]>) => {
  const [startPoint, ...rest] = Array.map(points, ([x, y]) => ({ x, y }))
  return { id, sections: [{ startPoint, endPoint: rest.at(-1), bendPoints: rest.slice(0, -1) }] }
}

describe("how an answer of ELK's is read", () => {
  const box = (id: string, x: number, y: number, width = 60, height = 30) => ({ id, x, y, width, height })
  const children = [box("a", 10, 20), box("b", 200, 100)]

  it.effect("gives the middles of parts, and the boxes of groups, wherever they are nested", () =>
    Effect.gen(function*() {
      const { of, placed } = yield* read(
        { nodes: [node("a"), node("b", "g")], groups: [{ id: "g", padding: 16 }, { id: "none", padding: 16 }] },
        { width: 400, height: 150, children: [children[0], { ...box("g", 180, 80, 120, 90), children: [children[1]] }] }
      )
      expect(middles(of, placed)).toEqual({ a: [40, 35], b: [230, 115] })
      expect(frames(of, placed)).toEqual({ g: [180, 80, 120, 90], none: [0, 0, 0, 0] })
      // ELK's width, and its height but for g, whose foot is at 170.
      expect([placed.width, placed.height]).toEqual([400, 170])
    }))

  it.effect("knows each part, group and line by its id, whatever order ELK gives them in", () =>
    Effect.gen(function*() {
      const labelled = (line: object, x: number, y: number) => ({ ...line, labels: [{ x, y, width: 10, height: 6 }] })
      const answer = {
        children: [
          { ...box("h", 300, 0, 100, 80), children: [box("c", 310, 10)] },
          { ...box("g", 180, 80, 120, 90), children: [box("b", 200, 100)] },
          box("a", 10, 20)
        ],
        edges: [
          labelled(drawnBy("bc", [260, 115], [310, 25]), 280, 70),
          labelled(drawnBy("ab", [70, 35], [200, 115]), 130, 72)
        ]
      }
      const { of, placed } = yield* read({
        nodes: [node("a"), node("b", "g"), node("c", "h")],
        edges: [edge("a", "b"), edge("b", "c")],
        groups: [{ id: "g", padding: 16 }, { id: "h", padding: 16 }]
      }, answer)
      expect(middles(of, placed)).toEqual({ a: [40, 35], b: [230, 115], c: [340, 25] })
      expect(frames(of, placed)).toEqual({ g: [180, 80, 120, 90], h: [300, 0, 100, 80] })
      expect([bends(of, placed, "ab"), bends(of, placed, "bc")]).toEqual([
        [[70, 35], [200, 115]],
        [[260, 115], [310, 25]]
      ])
      expect([labelOf(of, placed, "ab"), labelOf(of, placed, "bc")]).toEqual([[135, 75], [285, 73]])
    }))

  it.effect("gives a line its bends, each run straight, over all its sections", () =>
    Effect.gen(function*() {
      const first = drawnBy("ab", [40, 50], [40, 80])
      const second = drawnBy("ab", [40, 80], [230, 80], [230, 100])
      const { of, placed } = yield* read({}, {
        children,
        edges: [{ id: "ab", sections: [...first.sections, ...second.sections] }]
      })
      expect(bends(of, placed, "ab")).toEqual([[40, 50], [40, 80], [40, 80], [230, 80], [230, 100]])
      expect(handles(of, placed, "ab").slice(0, 4)).toEqual([[40, 50], [40, 60], [40, 70], [40, 80]])
    }))

  it.effect("gives a line that ELK does not draw the way between its parts", () =>
    Effect.gen(function*() {
      // b is to the right of a and below it, by 190 and 80: from side to side.
      for (const edges of [undefined, [{ id: "ab" }], [{ id: "ab", sections: [] }]]) {
        const { of, placed } = yield* read({}, { children, edges })
        expect(bends(of, placed, "ab")).toEqual([[70, 35], [200, 115]])
      }
    }))

  it.effect("gives the middle of a label that ELK placed on a line it drew", () =>
    Effect.gen(function*() {
      const labels = [{ x: 100, y: 60, width: 40, height: 14 }]
      const line = { ...drawnBy("ab", [40, 50], [230, 100]), labels }
      const at = (kind: string, edge: object) =>
        Effect.map(read({ kind }, { children, edges: [edge] }), ({ of, placed }) => labelOf(of, placed, "ab"))
      for (const kind of ["layered", "stress", "force"]) expect(yield* at(kind, line), kind).toEqual([120, 67])
      for (const kind of ["tree", "radial", "grid"]) expect(yield* at(kind, line), kind).toEqual([NaN, NaN])
      expect(yield* at("layered", { id: "ab", labels }), "a line not drawn").toEqual([NaN, NaN])
      expect(yield* at("layered", drawnBy("ab", [40, 50], [230, 100])), "no label").toEqual([NaN, NaN])
    }))

  it.effect("puts at 0, 0 a part that ELK leaves out, with no line to it", () =>
    Effect.gen(function*() {
      const { of, placed } = yield* read({}, { children: [children[0]] })
      expect(middles(of, placed)).toEqual({ a: [40, 35], b: [0, 0] })
    }))
})

describe("what is said of the rules ELK does not keep", () => {
  const left: Layout.Asked = { _tag: "Port", lines: ["ab"], end: "from", side: "left" }
  const box = { width: 60, height: 30 }
  /** a at 0, 0 and b at 100, 0, and the line from `from` to `to`. */
  const told = (rules: ReadonlyArray<Layout.Asked>, from: readonly [number, number], to: readonly [number, number]) =>
    Effect.map(
      read({ rules }, {
        children: [{ id: "a", x: 0, y: 0, ...box }, { id: "b", x: 100, y: 0, ...box }],
        edges: [drawnBy("ab", from, to)]
      }),
      ({ placed }) => said(placed).problems
    )

  it.effect("names a port whose line ELK brings to another side, by more than half a pixel", () =>
    Effect.gen(function*() {
      expect(yield* told([left], [0, 20], [100, 15])).toEqual([])
      expect(yield* told([left], [0.5, 20], [100, 15])).toEqual([])
      expect(yield* told([left], [0.6, 20], [100, 15])).toEqual(["unhonored /layout/rules/0"])
      expect(yield* told([left], [60, 15], [100, 15])).toEqual(["unhonored /layout/rules/0"])
      expect(yield* told([{ ...left, end: "to", side: "top" }], [60, 15], [130, 0])).toEqual([])
      expect(yield* told([{ ...left, end: "to", side: "top" }], [60, 15], [130, 30])).toEqual([
        "unhonored /layout/rules/0"
      ])
      // Its start is on the left, and its end is not.
      expect(yield* told([{ ...left, end: "both" }], [0, 20], [100, 15])).toEqual([])
      expect(yield* told([{ ...left, end: "both" }], [0, 20], [160, 15])).toEqual(["unhonored /layout/rules/0"])
    }))

  it.effect("names no port that a later one overrides, nor one free to be anywhere", () =>
    Effect.gen(function*() {
      const right: Layout.Asked = { _tag: "Port", lines: ["ab"], end: "from", side: "right" }
      expect(yield* told([left, right], [60, 15], [100, 15])).toEqual([])
      expect(yield* told([{ ...left, free: true }], [60, 15], [100, 15])).toEqual([])
    }))

  it.effect("names every other rule of the author's, where it was written, and none of a type's or the library's", () =>
    Effect.gen(function*() {
      const rank: Layout.Asked = { _tag: "Rank", targets: ["a"], rank: "first" }
      const rules: ReadonlyArray<Layout.Asked> = [
        { _tag: "Size", targets: ["a"], width: 60 },
        { ...rank, pointer: Layout.OWN },
        { ...rank, pointer: Layout.RULES },
        rank,
        { ...rank, pointer: "/nodes/a/rank" }
      ]
      expect(yield* told(rules, [60, 15], [100, 15])).toEqual([
        "unhonored /layout/rules/3",
        "unhonored /nodes/a/rank"
      ])
    }))

  it.effect("names a line asked to be longer than one rank", () =>
    Effect.gen(function*() {
      const problems = (minlen: number) =>
        Effect.map(
          read({ edges: [{ ...edge("a", "b"), minlen }] }, {}),
          ({ placed }) => said(placed).problems
        )
      expect(yield* problems(1)).toEqual([])
      expect(yield* problems(2)).toEqual(["unhonored /ab"])
    }))
})

describe("an ELK that fails", () => {
  const failed = (answer: () => PromiseLike<unknown>) =>
    Effect.map(
      Effect.flip(Solver.solve(request)).pipe(Effect.provide(answering(answer))),
      ({ detail, node: by, reason }) => ({ by, reason, detail })
    )

  it.effect("is a solver that failed, and says why", () =>
    Effect.gen(function*() {
      const rejected = yield* failed(() => Promise.reject(new Error("no such algorithm")))
      expect([rejected.reason, rejected.by]).toEqual(["SolverFailed", "elk"])
      expect(rejected.detail).toContain("no such algorithm")
      const thrown = yield* failed(() => {
        throw new Error("worker is gone")
      })
      expect(thrown.detail).toContain("worker is gone")
    }))

  it.effect("is a solver that failed when its answer is no graph", () =>
    Effect.gen(function*() {
      for (const answer of [undefined, "busy", {}, { id: "root", children: [{ id: "a", x: "left" }] }]) {
        const { by, reason } = yield* failed(() => Promise.resolve(answer))
        expect([reason, by]).toEqual(["SolverFailed", "elk"])
      }
    }))

  it.effect("is asked nothing of groups round one another", () => {
    const told: Array<unknown> = []
    return Effect.gen(function*() {
      const groups = [{ id: "g", parent: "h", padding: 1 }, { id: "h", parent: "g", padding: 1 }]
      const error = yield* Effect.flip(Solver.solve({ ...request, groups }))
      expect([error.reason, told.length]).toEqual(["Cycle", 0])
    }).pipe(Effect.provide(answering(() => Promise.resolve({ id: "root" }), told)))
  })
})

describe("ELK behind a host's worker", () => {
  const behind = (connect: Elk.ElkWorker["Service"]["connect"]) =>
    Layer.provide(Elk.layerElkWorker, Layer.succeed(Elk.ElkWorker, Elk.ElkWorker.of({ connect })))

  /** A host's worker that counts its connections and the ends of them. */
  const hosted = () => {
    const seen = { made: 0, ended: 0 }
    const connect = Effect.acquireRelease(
      Effect.sync(() => {
        seen.made++
        return { layout: () => Promise.resolve({ id: "root", width: 70, height: 1 }) }
      }),
      () => Effect.sync(() => seen.ended++)
    )
    return { seen, layer: behind(connect) }
  }

  it.effect("is connected once, and ended with the scope of the program that solves", () =>
    Effect.gen(function*() {
      const { layer, seen } = hosted()
      yield* Effect.gen(function*() {
        const placed = [yield* Solver.solve(request), yield* Solver.solve(request)]
        expect(Array.map(placed, (p) => p.width)).toEqual([70, 70])
        expect((yield* Solver.Solver).capabilities).toEqual(Elk.capabilities)
        expect(seen).toEqual({ made: 1, ended: 0 })
      }).pipe(Effect.provide(layer))
      expect(seen).toEqual({ made: 1, ended: 1 })
    }))

  it.effect("is ended when the program fails too", () =>
    Effect.gen(function*() {
      const { layer, seen } = hosted()
      yield* Effect.exit(Effect.andThen(Solver.solve(request), Effect.fail("no")).pipe(Effect.provide(layer)))
      expect(seen).toEqual({ made: 1, ended: 1 })
    }))

  it.effect("fails as the host's connection does", () =>
    Effect.gen(function*() {
      const refused = new Solver.LayoutError({
        reason: "SolverFailed",
        node: "worker",
        dimensions: [],
        owners: [],
        detail: "refused"
      })
      const solving = Solver.solve(request).pipe(Effect.provide(behind(Effect.fail(refused))))
      expect(yield* Effect.flip(solving)).toBe(refused)
    }))
})
