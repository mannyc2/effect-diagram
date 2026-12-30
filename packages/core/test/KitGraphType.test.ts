/**
 * What `kit/Graph` gives a type to build on: sizes and rules it settles once its parts are measured (`Arranged`), what a
 * form needs of a page (`needs`), its forms and engines, and how it says a part is left out. A character is 7 wide and a
 * line 20 high, and a box has 14 at each side and 10 above and below: `abc` is 49 by 40.
 */
import * as Kit from "@effect-diagram/core/kit/Graph"
import * as Part from "@effect-diagram/doc/Part"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import { type Asks, context, drawn, edge, graph, group, node, prepared, putting } from "./graphs.ts"
import { boxOf } from "./sheets.ts"

describe("what a type settles once its parts are measured", () => {
  const parts = { nodes: [node("a", { label: "abc" }), node("b")] }
  const places = { nodes: { a: [100, 80], b: [250, 80] } } as const
  /** What the engine is given and the drawing, with a rule of the author's. */
  const arranged = (arrange: (p: Kit.Prepared) => Kit.Arranged) => {
    const seen: Array<Layout.Graph> = []
    const { run, ...info } = putting(places)
    const engine: Layout.Engine = { ...info, run: (g) => (seen.push(g), run(g)) }
    const settings: Layout.Settings = { rules: [{ _tag: "Rank", targets: ["b"], rank: "first" }] }
    return Effect.map(
      Kit.draw(graph(parts), context({ engines: [engine], settings }), arrange),
      (scene) => ({ scene, given: seen[0] })
    )
  }

  it.effect("grows a node to a size, on the side where that is more, and shrinks none", () =>
    Effect.gen(function*() {
      const sizes = new Map([["nodes/a", [100, 30]], ["nodes/b", [20, 90]]] as const)
      const { given, scene } = yield* arranged(() => ({ sizes }))
      expect(Array.map(given?.nodes ?? [], (n) => [n.width, n.height])).toEqual([[100, 40], [35, 90]])
      const { height, width } = boxOf(scene, "nodes/a")
      expect([width, height]).toEqual([100, 40])
    }))

  it.effect("puts its rules before the author's, and says they are of the model unless it says otherwise", () =>
    Effect.gen(function*() {
      const { given } = yield* arranged(() => ({
        rules: [
          { _tag: "Align", targets: ["nodes/a", "nodes/b"], axis: "y" },
          { _tag: "Near", targets: ["nodes/a"], pointer: Layout.OWN }
        ]
      }))
      expect(given?.rules).toEqual([
        { _tag: "Align", targets: ["nodes/a", "nodes/b"], axis: "y", pointer: Layout.RULES },
        { _tag: "Near", targets: ["nodes/a"], pointer: Layout.OWN },
        { _tag: "Rank", targets: ["nodes/b"], rank: "first", pointer: "/layout/rules/0" }
      ])
    }))

  it.effect("is settled on the sizes measured and the engine picked", () =>
    Effect.gen(function*() {
      const seen: Array<unknown> = []
      const { given } = yield* arranged((p) => {
        seen.push(p.picked.engine.name, Array.map(p.nodes, (n) => [n.key, n.w, n.h]))
        return {}
      })
      expect(seen).toEqual(["put", [["nodes/a", 49, 40], ["nodes/b", 35, 40]]])
      expect(Array.map(given?.nodes ?? [], (n) => n.width)).toEqual([49, 35])
    }))
})

describe("what a graph needs of a page", () => {
  // At 320 wide the margins are 10.
  const needsOf = (parts: Partial<Kit.Spec>, asks: Asks = {}) => Kit.needs(prepared(parts, { width: 320, ...asks }))
  const across: Asks = { settings: { direction: "LR" } }
  const nodes = [node("a", { label: "abc" }), node("b")]
  const edges = [edge("a", "b")]
  const none = { width: 0, smallestText: 0 }

  it("is its widest row from the top down, and its ranks one after the other across", () => {
    const widthOf = (...args: Parameters<typeof needsOf>) => needsOf(...args).width
    // `a` is 49 wide and `b` 35: in a row they are 24 apart, and in two ranks across 48.
    expect([
      widthOf({ nodes, edges }),
      widthOf({ nodes }),
      widthOf({ nodes, edges }, across),
      widthOf({ nodes }, across)
    ]).toEqual([49 + 20, 49 + 24 + 35 + 20, 49 + 48 + 35 + 20, 49 + 20])
  })

  it("is a group's padding more, and its title where that is wider", () => {
    const grouped = [node("a", { label: "abc", group: "groups/g" })]
    expect(needsOf({ nodes: grouped, groups: [group("g")] }).width).toBe(49 + 2 * 14 + 20)
    expect(needsOf({ nodes, edges, title: "abcdefgh" }).width).toBe(80 + 20)
    expect(needsOf({ nodes, edges, title: undefined }).width).toBe(49 + 20)
  })

  it("is as small a text as its smallest label or caption, of those that are drawn", () => {
    const parts = {
      nodes: [node("a", { group: "groups/g" }), node("b"), node("c", { label: "" })],
      groups: [group("g", { label: "G" }), group("h")]
    }
    const smallest = (...rules: ReadonlyArray<Look.Rule>) => needsOf(parts, { rules }).smallestText
    const small = (id: string, more: Look.Style = {}) => Look.rule({ ids: [id] }, { size: "caption", ...more })
    // The look's body and label are 14, and a caption 12.
    expect([smallest(), smallest(small("b")), smallest(small("g")), smallest(small("b", { hidden: true }))])
      .toEqual([14, 12, 12, 14])
    // One with no words has no text to be small.
    expect(smallest(small("c"), small("h"))).toBe(14)
    expect(needsOf({ nodes: [node("c", { label: "" })] }).smallestText).toBe(0)
  })

  it("is nothing it can say with another engine, or rules that move parts; a group's own rule moves none out", () => {
    const parts = { nodes: [node("a", { group: "groups/g" }), node("b")], groups: [group("g")] }
    const ruled = (rule: Layout.Rule) => needsOf(parts, { settings: { rules: [rule] } })
    expect(needsOf(parts, { engines: [Layout.manual] })).toEqual(none)
    expect(ruled({ _tag: "Rank", targets: ["a"], rank: "first" })).toEqual(none)
    expect(ruled({ _tag: "Group", group: "g", direction: "LR" })).toEqual(needsOf(parts))
    expect(needsOf(parts).width).toBeGreaterThan(0)
  })
})

describe("the forms and engines of a graph", () => {
  it("are tall, wide, narrow with its labels as notes, and stacked with rules of its own", () => {
    const parts = { nodes: [node("a"), node("b")], edges: [edge("a", "b", { label: "to" })] }
    const forms = Array.map(Kit.forms, ({ name, settings }) => {
      const p = prepared(parts, { settings: settings?.({}, 1000) ?? {} })
      return [name, p.graph.direction, p.edges[0]?.text?.box.lines, Array.map(p.graph.rules, (r) => r._tag)]
    })
    expect(forms).toEqual([
      ["tall", "TB", ["to"], []],
      ["wide", "LR", ["to"], []],
      ["narrow", "TB", ["1"], []],
      ["stacked", "TB", ["1"], ["Order", "Align"]]
    ])
  })

  it("are the layered engine first, then the manual one", () => {
    expect(Kit.engines).toEqual([Layout.layered, Layout.manual])
  })
})

describe("what a graph draws of a look rule", () => {
  const sets: Readonly<Record<string, Look.Style>> = {
    size: { size: "title" },
    weight: { weight: 700 },
    font: { font: "mono" },
    shape: { shape: "circle" },
    head: { head: "circle" },
    tail: { tail: "circle" }
  }

  it("is each field it says it draws", () => {
    expect(Kit.DRAWS).toEqual(Record.keys(sets))
  })

  for (const [field, set] of Record.toEntries(sets)) {
    it.effect(`is its ${field}: the drawing changes with it`, () =>
      Effect.gen(function*() {
        const draw = (rules: ReadonlyArray<Look.Rule>) =>
          Effect.map(
            drawn({ nodes: [node("a"), node("b")], edges: [edge("a", "b")] }, {
              nodes: { a: [60, 80], b: [260, 80] },
              lines: { "a-b": [80, 80, 120, 80, 200, 80, 240, 80] }
            }, { rules }),
            (scene) => scene.marks
          )
        expect(yield* draw([Look.rule({ type: "toy" }, set)])).not.toEqual(yield* draw([]))
      }))
  }
})

describe("how a graph type keys its lines and leaves a part out", () => {
  it("keys a line by its id, else by its two ends", () => {
    const edges = [{ id: "e", from: "a", to: "b" }, { from: "b", to: "a" }, { from: "b", to: "a" }]
    expect(Array.map(Part.keyed({ edges }, Kit.EDGES), ([key]) => key)).toEqual(["e", "b->a", "b->a#2"])
  })

  it("adds a warning that a part is left out, and gives nothing to draw", () => {
    const problems: Array<Problem.Problem> = []
    expect(Kit.omit(problems, "/edges/e", "e joins nothing")).toEqual([])
    expect(problems).toEqual([{ code: "omitted", severity: "warning", at: "/edges/e", message: "e joins nothing" }])
  })
})
