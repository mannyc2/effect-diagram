/**
 * A layout rule by itself: what it names, where its author wrote it, the sizes it gives; and the rules a placement does
 * not keep, which the composer reads off the places an engine gives.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { edge, node, SPACING } from "./fixtures.ts"
import { placedBy, type Places, placing, said } from "./placing.ts"

/** One rule of each kind, and the ids it names. */
const kinds: ReadonlyArray<readonly [Layout.Rule, ReadonlyArray<string>]> = [
  [{ _tag: "Pin", part: "a", x: 1 }, ["a"]],
  [{ _tag: "Nudge", targets: ["a", "b"], dx: 1 }, ["a", "b"]],
  [{ _tag: "Align", targets: ["b", "a"], axis: "y" }, ["b", "a"]],
  [{ _tag: "Distribute", targets: ["a", "b"], axis: "x" }, ["a", "b"]],
  [{ _tag: "Order", targets: ["a", "b"] }, ["a", "b"]],
  [{ _tag: "Rank", targets: ["a"], rank: "same" }, ["a"]],
  [{ _tag: "Gap", from: "b", to: "a", axis: "x", min: 9 }, ["b", "a"]],
  [{ _tag: "Near", targets: ["a", "b"] }, ["a", "b"]],
  [{ _tag: "Port", lines: ["l", "m"], end: "from", side: "left" }, ["l", "m"]],
  [{ _tag: "Group", group: "g", direction: "LR" }, ["g"]],
  [{ _tag: "Size", targets: { ids: ["a"] }, width: 9 }, ["a"]]
]

describe("the parts a layout rule names", () => {
  for (const [rule, ids] of kinds) {
    it(`reads those of ${rule._tag}`, () => {
      expect(Layout.namesOf(rule)).toEqual(ids)
    })
  }

  it("reads none of a selector that lists no ids", () => {
    expect(Layout.targetIds({ class: "late" })).toEqual([])
    expect(Layout.namesOf({ _tag: "Rank", targets: { role: "node" }, rank: "first" })).toEqual([])
  })

  it("reads them as the caller takes targets", () => {
    const count = (targets: Layout.Targets) => [`${Layout.targetIds(targets).length}`]
    expect(Layout.namesOf({ _tag: "Gap", from: "a", to: "b", axis: "x", min: 1 }, count)).toEqual(["2"])
  })

  // Each id becomes two, so a place for one name shows that it takes the first.
  const twice = (targets: Layout.Targets) =>
    Array.flatMap(Layout.targetIds(targets), (id) => [String.toUpperCase(id), `${id}2`])
  const renamed: ReadonlyArray<readonly [Layout.Asked, object]> = [
    [{ _tag: "Pin", part: "a", x: 1, pointer: "/p" }, { _tag: "Pin", part: "A", x: 1, pointer: "/p" }],
    [{ _tag: "Gap", from: "a", to: "b", axis: "x", min: 1 }, { _tag: "Gap", from: "A", to: "B", axis: "x", min: 1 }],
    [{ _tag: "Group", group: "g", gap: 4 }, { _tag: "Group", group: "G", gap: 4 }],
    [{ _tag: "Port", lines: ["l"], end: "to", side: "top" }, {
      _tag: "Port",
      lines: ["L", "l2"],
      end: "to",
      side: "top"
    }],
    [{ _tag: "Align", targets: ["a", "b"], axis: "x" }, {
      _tag: "Align",
      targets: ["A", "a2", "B", "b2"],
      axis: "x"
    }]
  ]
  for (const [rule, expected] of renamed) {
    it(`puts other names in ${rule._tag}, and leaves the rest of it`, () => {
      expect(Layout.renamed(rule, twice)).toEqual(expected)
    })
  }

  it("keeps the one name of a rule for which there is no other", () => {
    expect(Layout.renamed({ _tag: "Pin", part: "a", y: 2 }, () => [])).toEqual({ _tag: "Pin", part: "a", y: 2 })
  })
})

describe("where a layout rule was written", () => {
  it("is its place in the list, unless it says where", () => {
    const rule: Layout.Asked = { _tag: "Nudge", targets: ["a"] }
    expect(Layout.ruleAt(0)).toBe("/layout/rules/0")
    expect(Layout.pointerOf(rule, 2)).toBe("/layout/rules/2")
    expect(Layout.pointerOf({ ...rule, pointer: "/nodes/a/pin" }, 2)).toBe("/nodes/a/pin")
    // A rule in no list, which a type made: the list as a whole.
    expect(Layout.pointerOf(rule, -1)).toBe(Layout.RULES)
  })

  it("is said with a fix that removes the rule, and with none for a rule that a type made", () => {
    expect(Layout.refused("unmet", "/layout/rules/3", "why")).toMatchObject({
      code: "unmet",
      at: "/layout/rules/3",
      message: "why",
      fix: [{ op: "remove", path: "/layout/rules/3" }]
    })
    expect(Layout.refused("unmet", Layout.RULES, "why").fix).toBeUndefined()
  })

  it("stays with each rule asked in a form, and a pin for another form is left out", () => {
    const rules: ReadonlyArray<Layout.Asked> = [
      { _tag: "Pin", part: "a", x: 1, form: "phone" },
      { _tag: "Pin", part: "b", x: 2, form: "wide" },
      { _tag: "Pin", part: "c", x: 3 },
      { _tag: "Rank", targets: ["a"], rank: "first", pointer: "/here" }
    ]
    const c = { _tag: "Pin", part: "c", x: 3, pointer: "/layout/rules/2" }
    const rank = { _tag: "Rank", targets: ["a"], rank: "first", pointer: "/here" }
    expect(Layout.asked(rules, "wide")).toEqual([
      { _tag: "Pin", part: "b", x: 2, pointer: "/layout/rules/1" },
      c,
      rank
    ])
    expect(Layout.asked(rules)).toEqual([c, rank])
  })
})

describe("the size a Size rule gives a part", () => {
  // Every part is 60 by 30 before its rules.
  const sizeOf = (rules: ReadonlyArray<Layout.Rule>, given = node("a")) => {
    const graph: Layout.Graph = { direction: "TB", nodes: [node("z"), given], edges: [], groups: [], rules }
    const { h, w } = Layout.sizes(graph, Layout.nodeIndex(graph))
    expect([w[0], h[0]], "the part no rule names").toEqual([60, 30])
    return [w[1], h[1]]
  }
  const sized = (rule: Omit<Extract<Layout.Rule, { readonly _tag: "Size" }>, "_tag" | "targets">): Layout.Rule => ({
    _tag: "Size",
    targets: ["a", "gone"],
    ...rule
  })
  const cases: ReadonlyArray<readonly [string, ReadonlyArray<Layout.Rule>, readonly [number, number]]> = [
    ["its own without a rule", [], [60, 30]],
    ["a width alone", [sized({ width: 100 })], [100, 30]],
    ["a height alone", [sized({ height: 50 })], [60, 50]],
    ["a least width over its own", [sized({ minWidth: 80 })], [80, 30]],
    ["a least width under its own, which it passes", [sized({ minWidth: 40 })], [60, 30]],
    ["a least width over the rule's own width", [sized({ width: 50, minWidth: 70 })], [70, 30]],
    ["a shape, the height made from the width", [sized({ aspect: 3 })], [60, 20]],
    ["a shape made from the width the rule sets", [sized({ width: 100, aspect: 2 })], [100, 50]],
    ["a height, which wins over a shape", [sized({ aspect: 3, height: 44 })], [60, 44]],
    ["no shape of 0", [sized({ aspect: 0 })], [60, 30]],
    ["nothing below 0", [sized({ width: -5, height: -5 })], [0, 0]],
    ["no more than 65,536 px", [sized({ width: 1e6, height: 1e6 })], [65_536, 65_536]],
    ["nothing from a number that is not finite", [sized({ width: NaN, height: Infinity, minWidth: NaN })], [60, 30]],
    ["the later of two widths, and the height of the first", [sized({ width: 90, height: 40 }), sized({ width: 70 })], [
      70,
      40
    ]]
  ]
  for (const [name, rules, expected] of cases) {
    it(`is ${name}`, () => {
      expect(sizeOf(rules)).toEqual(expected)
    })
  }

  it("is 0 for a part whose own size is no number", () => {
    expect(sizeOf([], { id: "a", width: NaN, height: Infinity })).toEqual([0, 0])
  })
})

/** A layout's settings as JSON says them. */
const read = /*#__PURE__*/ Schema.decodeUnknownOption(Layout.Settings)

describe("the schema of a layout's settings", () => {
  it("takes every rule, and every choice, as JSON", () => {
    const settings: Layout.Settings = {
      engine: "grid",
      direction: "RL",
      spacing: { node: 1, rank: 2 },
      routes: "orthogonal",
      edgeLabels: "beside",
      forms: ["as-written"],
      rules: Array.map(kinds, ([rule]) => rule)
    }
    expect(read(JSON.parse(JSON.stringify(settings)))).toEqual(Option.some(settings))
  })

  const refused: ReadonlyArray<readonly [string, unknown]> = [
    ["a direction it does not know", { direction: "down" }],
    ["a way of drawing lines it does not know", { routes: "wavy" }],
    ["a spacing that is no number", { spacing: { node: "wide" } }],
    ["a pin on no part", { rules: [{ _tag: "Pin", x: 1 }] }],
    ["a pin at infinity", { rules: [{ _tag: "Pin", part: "a", x: Infinity }] }],
    ["a side it does not know", { rules: [{ _tag: "Port", lines: ["l"], end: "from", side: "north" }] }],
    ["an axis it does not know", { rules: [{ _tag: "Align", targets: ["a"], axis: "z" }] }],
    ["a rule it does not know", { rules: [{ _tag: "Float", targets: ["a"] }] }]
  ]
  for (const [name, settings] of refused) {
    it(`refuses ${name}`, () => {
      expect(Option.isNone(read(settings))).toBe(true)
    })
  }

  const words = [
    ["direction", Layout.Direction, ["TB", "BT", "LR", "RL"]],
    ["axis", Layout.Axis, ["x", "y"]],
    ["side", Layout.Side, ["before", "after", "start", "end", "top", "right", "bottom", "left"]]
  ] as const
  for (const [name, schema, all] of words) {
    it(`takes each ${name} by name`, () => {
      expect(Array.filter(all, Schema.is(schema))).toEqual(all)
    })
  }
})

/** Every kind of rule. */
const ALL: ReadonlyArray<Layout.Tag> = Array.map(kinds, ([rule]) => rule._tag)

// Nine parts, 60 by 30 but for c, 100 by 50: a, b and c in a row with their tops at 0; d, e and f under a, 100 px from
// one to the next, a little to its right; g 101 px under f; and h and i, their tops 0.5 and 0.6 px under a's foot.
const places: Places = {
  a: [30, 15],
  b: [130, 15],
  c: [250, 25],
  d: [30, 115],
  e: [30.5, 215],
  f: [30.6, 315],
  g: [30, 416],
  h: [180, 45.5],
  i: [220, 45.6]
}
/** From 10 px down a's right side to 20 px down b's left, and from 14 px down b's right side to 20 px down c's left. */
const routes = [Float64Array.of(60, 10, 70, 10, 90, 20, 100, 20), Float64Array.of(160, 14, 170, 14, 190, 20, 200, 20)]

/** The rules an engine that says it honours all does not keep, with the parts at those places. */
const missed = (
  rules: ReadonlyArray<Layout.Asked>,
  direction: Layout.Direction,
  options: Partial<Layout.Engine> = {}
) =>
  placing({}, {
    honors: ALL,
    run: (graph) => Effect.succeed(placedBy(places, { routes })(graph)),
    ...options
  }).run({
    direction,
    nodes: Array.map(Record.keys(places), (id) => id === "c" ? { id, width: 100, height: 50 } : node(id)),
    edges: [edge("a", "b"), edge("b", "c")],
    groups: [],
    rules
  }, SPACING)

type Case = readonly [name: string, rule: Layout.Asked, direction?: Layout.Direction]
const pin = (at: { readonly x?: number; readonly y?: number }): Layout.Asked => ({ _tag: "Pin", part: "a", ...at })
const align = (targets: ReadonlyArray<string>, axis: Layout.Axis, at?: "start" | "center" | "end"): Layout.Asked => ({
  _tag: "Align",
  targets,
  axis,
  ...(at === undefined ? {} : { at })
})
const distribute = (targets: ReadonlyArray<string>, axis: Layout.Axis): Layout.Asked => ({
  _tag: "Distribute",
  targets,
  axis
})
const gap = (from: string, to: string, axis: Layout.Axis, min: number): Layout.Asked => ({
  _tag: "Gap",
  from,
  to,
  axis,
  min
})
const order = (targets: ReadonlyArray<string>, axis?: "flow" | "across"): Layout.Asked => ({
  _tag: "Order",
  targets,
  ...(axis === undefined ? {} : { axis })
})
const rank = (targets: ReadonlyArray<string>, at: "same" | "first" | "last"): Layout.Asked => ({
  _tag: "Rank",
  targets,
  rank: at
})
const port = (
  end: "from" | "to" | "both",
  side: Layout.Side,
  offset?: number,
  free?: boolean,
  lines = ["ab"]
): Layout.Asked => ({
  _tag: "Port",
  lines,
  end,
  side,
  offset,
  free
})

describe("the rules a placement keeps", () => {
  const kept: ReadonlyArray<Case> = [
    ["a pin half a pixel away", pin({ x: 30.5, y: 14.5 })],
    ["a pin on one axis", pin({ y: 15 })],
    ["middles on one line", align(["a", "b"], "y")],
    ["middles half a pixel apart", align(["a", "d", "e"], "x")],
    ["tops on one line, of parts of two heights", align(["a", "b", "c"], "y", "start")],
    ["feet on one line", align(["a", "b"], "y", "end")],
    ["equal steps, whatever the order they are named in", distribute(["e", "a", "d"], "y")],
    ["steps a pixel apart", distribute(["e", "f", "g"], "y")],
    ["a gap as wide as asked", gap("a", "b", "x", 100)],
    ["a gap half a pixel short", gap("a", "b", "x", 100.5)],
    ["parts in order across the flow", order(["a", "b", "c"])],
    ["parts in order along the flow", order(["a", "d", "e"], "flow")],
    ["parts in order up a flow that goes up", order(["e", "d", "a"], "flow"), "BT"],
    ["parts in order down, across a flow to the right", order(["a", "d"]), "LR"],
    ["parts in order along a flow to the left", order(["c", "b", "a"], "flow"), "RL"],
    ["one rank for parts side by side", rank(["a", "b", "c"], "same")],
    ["one rank for parts that overlap along the flow", rank(["d", "e", "f"], "same"), "LR"],
    ["one rank for a part half a pixel past another", rank(["a", "h"], "same")],
    ["the first rank", rank(["a", "c"], "first")],
    ["the first rank for a part half a pixel past it", rank(["h"], "first")],
    ["the last rank", rank(["g"], "last")],
    ["the first rank of a flow that goes up, at the foot", rank(["g"], "first"), "BT"],
    ["the last rank of a flow that goes up, at the top", rank(["a"], "last"), "BT"],
    ["the last rank of a flow to the right", rank(["c"], "last"), "LR"],
    ["a line's start as far down its side as asked", port("from", "right", 10)],
    ["a line's end as far down its side as asked", port("to", "left", 20)],
    ["the ends of two lines, each as far down its part's side", port("to", "left", 20, false, ["ab", "bc"])],
    ["a line's start half a pixel off", port("from", "right", 10.5)],
    ["a port with no offset, on whatever side", port("both", "top")],
    ["a port free to be anywhere", port("both", "top", 3, true)],
    ["a pull", { _tag: "Near", targets: ["a", "g"], gap: 1 }],
    ["a size", { _tag: "Size", targets: ["b"], height: 31 }],
    ["a nudge", { _tag: "Nudge", targets: ["a"], dx: 9 }]
  ]
  for (const [name, rule, direction = "TB"] of kept) {
    it.effect(`says nothing of ${name}`, () =>
      Effect.gen(function*() {
        expect(said(yield* missed([rule], direction))).toEqual({ unmet: [], problems: [] })
      }))
  }

  const lost: ReadonlyArray<Case> = [
    ["a pin more than half a pixel away", pin({ x: 30.6 })],
    ["a pin right on one axis and wrong on the other", pin({ x: 30, y: 40 })],
    ["middles more than half a pixel apart", align(["a", "f"], "x")],
    ["middles apart, though the tops are on one line", align(["a", "c"], "y")],
    ["feet apart, though the tops are on one line", align(["a", "c"], "y", "end")],
    ["lefts apart", align(["a", "b"], "x", "start")],
    ["steps apart", distribute(["a", "b", "c"], "x")],
    ["a gap too short", gap("a", "b", "x", 100.6)],
    ["a gap the other way", gap("b", "a", "x", 1)],
    ["two parts the other way round", order(["b", "a", "c"])],
    ["two parts in one place across", order(["a", "d"])],
    ["parts down a flow that goes up", order(["a", "d"], "flow"), "BT"],
    ["one rank for parts one below the other", rank(["a", "d"], "same")],
    ["one rank for a part more than half a pixel past another", rank(["a", "i"], "same")],
    ["the first rank for a part of the second", rank(["a", "d"], "first")],
    ["the first rank for a part more than half a pixel past it", rank(["i"], "first")],
    ["the last rank for a part of the last but one", rank(["f"], "last")],
    ["the first rank of a flow that goes up, at the top", rank(["a"], "first"), "BT"],
    ["a line's start on another side", port("from", "left", 10)],
    ["a line's start too far down", port("from", "right", 11)],
    ["a line's end too far down", port("to", "left", 21)],
    ["the starts of two lines, the second too far down", port("from", "right", 10, false, ["ab", "bc"])],
    ["the starts of two lines, the first not far enough", port("from", "right", 14, false, ["ab", "bc"])],
    ["a line's end, its start being right", { ...port("both", "right", 10) }]
  ]
  for (const [name, rule, direction = "TB"] of lost) {
    it.effect(`gives back ${name}`, () =>
      Effect.gen(function*() {
        expect((yield* missed([rule], direction)).unmet).toEqual([rule])
      }))
  }

  it.effect("are read with the sizes the rules give", () =>
    Effect.gen(function*() {
      // a made as high as c, their middles 10 px apart: no top or foot is on one line with the other's now.
      const taller: Layout.Rule = { _tag: "Size", targets: ["a"], height: 50 }
      const tops = align(["a", "c"], "y", "start")
      expect((yield* missed([tops, taller], "TB")).unmet).toEqual([tops])
    }))

  it.effect("are not read off the places for a kind the engine keeps in a sense of its own", () =>
    Effect.gen(function*() {
      const wrong = [order(["b", "a"]), rank(["a", "d"], "same")]
      const { unmet } = yield* missed(wrong, "TB", { meta: { rough: ["Order"] } })
      expect(unmet).toEqual([rank(["a", "d"], "same")])
    }))

  it.effect("give back a rule once that the engine says it missed too", () =>
    Effect.gen(function*() {
      const wrong = pin({ x: 99 })
      const own = (graph: Layout.Graph) => placedBy(places, { unmet: graph.rules })(graph)
      const { unmet } = yield* missed([wrong], "TB", { run: (graph) => Effect.succeed(own(graph)) })
      expect(unmet).toEqual([wrong])
    }))
})
