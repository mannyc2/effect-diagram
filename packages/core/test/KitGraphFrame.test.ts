/**
 * What `kit/Graph` makes of a whole drawing: its marks' order and ids, its title, its size and what moves it, the points a
 * rule can name, and what it says of the layout. The engine's drawing is 400 by 300 unless said, and its 0, 0 is
 * drawn at 20, 60: the margin, and under a title of 28 and 12 more (`graphs.ts`).
 */
import * as Draw from "@effect-diagram/core/kit/Draw"
import type * as Kit from "@effect-diagram/core/kit/Graph"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { isText } from "./fixtures.ts"
import { drawn, edge, group, node, type Places, times, X, Y } from "./graphs.ts"
import { boxOf, drawnBy, markOf, topOf, wordsOf } from "./sheets.ts"

describe("the order a graph is drawn in", () => {
  it.effect("is its title, groups, lines with their ends, nodes, then all words: captions, nodes' and lines'", () =>
    Effect.gen(function*() {
      const scene = yield* drawn({
        groups: [group("g", { label: "G" })],
        nodes: [node("a"), node("b", { group: "groups/g" })],
        edges: [edge("a", "b", { head: "arrow", label: "to", toLabel: "1" })]
      }, {
        nodes: { a: [50, 50], b: [250, 200] },
        groups: { g: [200, 100, 100, 150] },
        lines: { "a-b": Draw.poly([50, 70, 50, 200, 232, 200]) }
      }, { settings: { edgeLabels: "notes" } })
      const runs = Array.map(scene.marks, (m) => `${m.part ?? "the drawing"} ${m.role}`)
      expect(Array.dedupeAdjacent(runs)).toEqual([
        "the drawing title",
        "groups/g group",
        "edges/a-b edge",
        "nodes/a node",
        "nodes/b node",
        "groups/g label",
        "nodes/a label",
        "nodes/b label",
        "edges/a-b label",
        "edges/a-b note"
      ])
    }))
})

describe("the ids of a graph's marks", () => {
  it.effect("are each its own, a part's key for the part itself", () =>
    Effect.gen(function*() {
      // Every part with as many marks as it can have.
      const scene = yield* drawn({
        groups: [group("g", { label: "G", icon: "db" })],
        nodes: [
          node("a", { image: { href: "a.png", position: "fill" } }),
          node("b", { shape: "dbl-circ" }),
          node("c", { sections: [[["x", "y"], ["z"]], [["x"]]] })
        ],
        edges: [edge("a", "b", { head: "cross", tail: "arrow", label: "to", fromLabel: "1", toLabel: "2" })]
      }, {
        nodes: { a: [50, 50], b: [350, 50], c: [50, 200] },
        groups: { g: [200, 100, 100, 150] },
        lines: { "a-b": Draw.poly([70, 50, 320, 50]) }
      }, { settings: { edgeLabels: "notes" } })
      const ids = Array.map(scene.marks, (m) => m.id)
      expect(Array.dedupe(ids)).toEqual(ids)
      const parts = ["groups/g", "nodes/a", "nodes/b", "nodes/c", "edges/a-b"]
      expect(Array.map(parts, (key) => markOf(scene, key).role)).toEqual(["group", "node", "node", "node", "edge"])
    }))
})

describe("a graph's title", () => {
  it.effect("is at the margins, in the look's title step, and is the scene's", () =>
    Effect.gen(function*() {
      const scene = yield* drawn({ title: "Plan" })
      const title = wordsOf(scene, undefined, "title")
      expect([title.lines, title.anchor, title.x, topOf(title), title.font.size, title.paint]).toEqual([
        ["Plan"],
        "start",
        20,
        20,
        20,
        { fill: "text" }
      ])
      expect([scene.type, scene.title, scene.engine]).toEqual(["toy", "Plan", "put"])
    }))

  it.effect("takes no room where there is none, or no words in it", () =>
    Effect.gen(function*() {
      for (const title of [undefined, ""]) {
        const scene = yield* drawn({ title, nodes: [node("a")] }, { nodes: { a: [100, 80] } })
        expect([scene.title, drawnBy(scene, undefined, "title")]).toEqual(["", []])
        expect([scene.points["nodes/a"], scene.height]).toEqual([{ x: X + 100, y: 20 + 80 }, 20 + 300 + 20])
      }
    }))

  it.effect("wraps at the room between the margins, and pushes the drawing down by its lines", () =>
    Effect.gen(function*() {
      // A character is 10 wide: 29 are 290, and at 300 wide there is 280 between margins of 10.
      const scene = yield* drawn({ title: "abcd efgh ijkl mnop qrst uvwx", nodes: [node("a")] }, {
        nodes: { a: [100, 80] },
        size: [250, 200]
      }, { width: 300 })
      expect(wordsOf(scene, undefined, "title").lines).toHaveLength(2)
      expect(scene.points["nodes/a"]).toEqual({ x: 110, y: 10 + 2 * 28 + 12 + 80 })
    }))

  it.effect("wraps at 760 in no width, and never under a label's width", () =>
    Effect.gen(function*() {
      const linesOf = (letters: number, width?: number) =>
        // Words of 3: as many letters and spaces, 10 wide each.
        Effect.map(
          drawn({ title: String.takeLeft(times("abc", 30), letters) }, {}, { width }),
          (scene) => wordsOf(scene, undefined, "title").lines.length
        )
      expect([yield* linesOf(75), yield* linesOf(79)]).toEqual([1, 2])
      // At 150 there is 130, but a label's 196 stands.
      expect([yield* linesOf(19, 150), yield* linesOf(23, 150)]).toEqual([1, 2])
    }))
})

describe("emphasis in a graph's words", () => {
  const cases: ReadonlyArray<readonly [string, written: string, drawn: string]> = [
    ["is taken out, two stars or one", "**not** a *few*", "not a few"],
    ["is taken out before a stop and in brackets, an underscore too", "_not_, (_few_)!", "not, (few)!"],
    ["is taken out of each word that has it, one letter long too", "*n* and *m*, _i_ or _jk_", "n and m, i or jk"],
    ["is taken out, two underscores", "__not__ a __very few__, (__n__)", "not a very few, (n)"],
    ["is taken out, one kind in another", "*__not__* a **_few_**", "not a few"],
    ["ends with the mark it began with", "*a_ b* _c* d_", "a_ b c* d"],
    ["is not a run of underscores, a blank to fill in", "Name: _____, ____", "Name: _____, ____"],
    ["is not two underscores in a name", "is__not__few", "is__not__few"],
    ["is not an underscore in a name", "is_not_few", "is_not_few"],
    ["is not a star with a space on both its sides", "2 * 3 * 4", "2 * 3 * 4"],
    ["is not a star in a word", "a*bc*d", "a*bc*d"]
  ]
  for (const [name, label, words] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const scene = yield* drawn({ nodes: [node("a", { label })] })
        expect(wordsOf(scene, "nodes/a").lines).toEqual([words])
        // As wide as what is drawn: 7 a character, and 14 at each side.
        expect(boxOf(scene, "nodes/a").width).toBe(7 * words.length + 28)
      }))
  }

  it.effect("is taken out of every text", () =>
    Effect.gen(function*() {
      const label = "**ab** *cd*"
      const scene = yield* drawn({
        title: label,
        groups: [group("g", { label })],
        nodes: [node("a", { label, sections: [[[label]]] }), node("b", { label })],
        edges: [edge("a", "b", { label, fromLabel: label, toLabel: label })]
      }, {
        groups: { g: [40, 200, 300, 60] },
        nodes: { a: [60, 80], b: [340, 80] },
        lines: { "a-b": Draw.poly([100, 80, 300, 80]) }
      })
      // The title, the caption, two nodes' names, a cell, the line's label and its ends'.
      const texts = Array.map(Array.filter(scene.marks, isText), (m) => m.lines)
      expect(texts).toEqual(Array.replicate(["ab cd"], 8))
    }))
})

describe("a graph's size", () => {
  const sizeOf = (parts: Partial<Kit.Spec>, places?: Places, width?: number) =>
    Effect.map(drawn(parts, places, { width }), (scene) => [scene.width, scene.height])

  it.effect("is the engine's, with the margins and the title", () =>
    Effect.gen(function*() {
      expect(yield* sizeOf({})).toEqual([400 + 40, 300 + Y + 20])
    }))

  it.effect("holds a mark past the engine's own, and a title wider than it", () =>
    Effect.gen(function*() {
      // A node of 35 by 40.
      expect(yield* sizeOf({ nodes: [node("a")] }, { nodes: { a: [400, 200] } })).toEqual([417.5 + 40, 380])
      expect(yield* sizeOf({ nodes: [node("a")] }, { nodes: { a: [200, 300] } })).toEqual([440, 320 + 80])
      expect(yield* sizeOf({ title: String.repeat("a", 45) })).toEqual([450 + 40, 380])
    }))

  it.effect("is the title and the margins where nothing is drawn", () =>
    Effect.gen(function*() {
      expect(yield* sizeOf({ title: "abc" }, { size: [0, 0] })).toEqual([30 + 40, Y + 20])
      expect(yield* sizeOf({ title: undefined }, { size: [0, 0] })).toEqual([40, 40])
    }))
})

describe("what moves a whole drawing", () => {
  const nodes = [node("a"), node("b")]

  it.effect("is a mark left of the margin: all but the title go right by as much, and the drawing is wider", () =>
    Effect.gen(function*() {
      // `a`, 35 wide about 5, starts 12.5 left of the margin.
      const scene = yield* drawn({ nodes }, { nodes: { a: [5, 80], b: [200, 100] } })
      expect([boxOf(scene, "nodes/a").x, boxOf(scene, "nodes/b").x]).toEqual([20, X + 200 - 17.5 + 12.5])
      expect([wordsOf(scene, undefined, "title").x, scene.width, scene.height]).toEqual([20, 440 + 12.5, 380])
      expect([scene.points["nodes/b"], scene.points["origin"]]).toEqual([{ x: X + 212.5, y: Y + 100 }, {
        x: X + 12.5,
        y: Y
      }])
    }))

  it.effect("is a mark over its top: all but the title go down by as much, and the drawing is higher", () =>
    Effect.gen(function*() {
      // `a`, 40 high about 6, starts 14 over the top.
      const scene = yield* drawn({ nodes }, { nodes: { a: [100, 6], b: [200, 100] } })
      expect([boxOf(scene, "nodes/a").y, boxOf(scene, "nodes/b").y]).toEqual([Y, Y + 100 - 20 + 14])
      expect([topOf(wordsOf(scene, undefined, "title")), scene.width, scene.height]).toEqual([20, 440, 380 + 14])
      expect([scene.points["nodes/b"], scene.points["origin"]]).toEqual([{ x: X + 200, y: Y + 114 }, {
        x: X,
        y: Y + 14
      }])
    }))

  it.effect("is a room it passes by 2 px or less: the margins give it, and it is as wide as the room", () =>
    Effect.gen(function*() {
      // At 440 the margins are 10, and what the engine draws is 20 less than the whole.
      const at = (over: number) =>
        drawn({ nodes: [node("a")] }, { nodes: { a: [100, 80] }, size: [420 + over, 300] }, { width: 440 })
      const [fits, little, most, more] = yield* Effect.all([at(0), at(1.5), at(2), at(2.5)], { concurrency: 1 })
      expect(Array.map([fits, little, most, more], (s) => s.width)).toEqual([440, 440, 440, 442.5])
      expect(Array.map([fits, little, most, more], (s) => s.points["origin"]?.x)).toEqual([10, 9.25, 9, 10])
      expect(Array.map([fits, little, most, more], (s) => wordsOf(s, undefined, "title").x)).toEqual([10, 9.25, 9, 10])
      expect([little.points["nodes/a"]?.x, boxOf(little, "nodes/a").x]).toEqual([109.25, 109.25 - 17.5])
    }))
})

describe("a graph's points", () => {
  it.effect("are the middle of each node, of the drawing, and where the engine's 0, 0 is", () =>
    Effect.gen(function*() {
      const scene = yield* drawn({ nodes: [node("a"), node("b")] }, { nodes: { a: [100, 80], b: [230, 170] } })
      // 440 wide, and from the margin of 20 to 360 down.
      expect(scene.points).toEqual({
        center: { x: 220, y: 190 },
        origin: { x: X, y: Y },
        "nodes/a": { x: X + 100, y: Y + 80 },
        "nodes/b": { x: X + 230, y: Y + 170 }
      })
    }))
})

describe("what a graph says", () => {
  const of = (problems: ReadonlyArray<Problem.Problem>) => Array.map(problems, (p) => [p.code, p.at, p.message])
  const align = (pointer?: string): Layout.Asked => ({ _tag: "Align", targets: ["nodes/a"], axis: "x", pointer })

  it.effect("of a rule its engine could not meet is where the rule is written, with a fix that takes it out", () =>
    Effect.gen(function*() {
      const { layout } = yield* drawn({}, { unmet: [align("/layout/rules/3")] })
      expect(of(layout)).toEqual([["unmet", "/layout/rules/3", "the engine could not meet a Align rule"]])
      expect(layout[0]?.fix).toEqual([{ op: "remove", path: "/layout/rules/3" }])
    }))

  it.effect("of a rule its type made is that it is not met, and nothing of one the library asks itself", () =>
    Effect.gen(function*() {
      const { layout } = yield* drawn({}, { unmet: [align(), align(Layout.OWN)] })
      expect(Array.map(layout, (p) => [p.code, p.at, p.fix])).toEqual([["unmet", Layout.RULES, undefined]])
    }))

  it.effect("is each thing once a place, and that a rule is not honoured rather than not met", () =>
    Effect.gen(function*() {
      const at = "/layout/rules/0"
      const { layout } = yield* drawn({}, {
        unmet: [align("/layout/rules/1"), align("/layout/rules/1"), align(at)],
        problems: [Problem.make("unhonored", at, "first"), Problem.make("unhonored", at, "again")]
      })
      expect(of(layout)).toEqual([
        ["unhonored", at, "first"],
        ["unmet", "/layout/rules/1", "the engine could not meet a Align rule"]
      ])
    }))

  it.effect("of the engine it could not find comes before what the engine says", () =>
    Effect.gen(function*() {
      const { layout } = yield* drawn({}, { problems: [Problem.make("unmet", "/x", "own")] }, {
        settings: { engine: "nope" }
      })
      expect(Array.map(layout, (p) => p.code)).toEqual(["unknown-engine", "unmet"])
    }))

  it.effect("of its parts is what its type found, then what measuring did, then painting, each once", () =>
    Effect.gen(function*() {
      const own = Problem.make("omitted", "/edges/z", "z joins nothing")
      const scene = yield* drawn({
        problems: [own, own],
        nodes: [node("a", { shape: "blob" }), node("b")],
        edges: [edge("a", "b")]
      })
      expect(of(scene.fit.problems)).toEqual([
        ["omitted", "/edges/z", "z joins nothing"],
        ["unknown-shape", "/nodes/a", "the shape blob is not in the look; a is drawn as a box"],
        ["omitted", "/edges/a-b", "the engine gave the line a-b no route; it is not drawn"]
      ])
    }))
})
