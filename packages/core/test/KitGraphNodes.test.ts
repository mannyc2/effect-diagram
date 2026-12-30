/**
 * What `kit/Graph` draws a node as: where its words lie in it, the marks of each shape, and its compartments. Every node
 * here has its middle at 100, 80 of the engine's, which is drawn at 120, 140 (`graphs.ts`). A character is 7 wide and a
 * line 20 high, so `abc` in a box is 49 by 40, from 95.5, 120.
 */
import type * as Kit from "@effect-diagram/core/kit/Graph"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import { isEllipse, isText } from "./fixtures.ts"
import { type Asks, drawn, linesOf, node, roundOf } from "./graphs.ts"
import { boxOf, drawnBy, topOf, wordsOf } from "./sheets.ts"

const shapes: Readonly<Record<string, Look.ShapeDef>> = {
  // A line down it at 0.2, and one across it at 0.8.
  left: { path: "M0 0L1 0L1 1L0 1Z M0.2 0L0.2 1" },
  low: { path: "M0 0L1 0L1 1L0 1Z M0 0.8L1 0.8" },
  // Two sides of a frame, stroked and not filled.
  bracket: { path: "!M0.1 0L0.1 1L1 1" },
  frame: { path: "M0 0L1 0L1 1L0 1Z", filled: false }
}
const KEY = "nodes/a"

const draw = (own: Partial<Kit.NodeSpec>, asks?: Asks) =>
  drawn({ shapes, nodes: [node("a", { label: "abc", ...own })] }, { nodes: { a: [100, 80] } }, asks)
const rail: Asks = { settings: { engine: "rail" } }
const styled = (set: Look.Style): Asks => ({ rules: [Look.rule({ ids: ["a"] }, set)] })
/** The room of a rule `Size` on the node. */
const sized = (width: number, height: number): Asks => ({
  settings: { rules: [{ _tag: "Size", targets: ["a"], width, height }] }
})

/** The middle of words set round it, and the top of their first line. */
const placeOf = (w: Scene.Text) => [w.anchor, Number.round(w.x, 3), topOf(w)]
/** A circle's middle and radii, and what it is painted with. */
const circlesOf = (scene: Scene.Scene, role: Scene.Role) =>
  Array.map(Array.filter(drawnBy(scene, KEY, role), isEllipse), ({ cx, cy, paint, rx, ry }) => [cx, cy, rx, ry, paint])

describe("where a node's words lie", () => {
  const cases: ReadonlyArray<readonly [string, Partial<Kit.NodeSpec>, Asks, place: readonly [number, number]]> = [
    ["one line in the middle of a box", {}, {}, [120, 130]],
    ["three lines about the middle of a box", { label: "aaaa\nbb\ncccccc" }, {}, [120, 110]],
    // 147 by 60, from 110 down; its middle is 2/3 of that down, and 1/3 when it stands on its point.
    ["low in a triangle, at its middle's height", { shape: "tri" }, {}, [120, 110 + 40 - 10]],
    ["high in one on its point", { shape: "flip-tri" }, {}, [120, 110 + 20 - 10]],
    // 64 wide from 88; between 0.23 and 1 the middle is at 0.615.
    ["between a line down the left and the right side", { shape: "left" }, {}, [88 + 0.615 * 64, 130]],
    // 52 high from 114; between 0 and 0.77 the middle is at 0.385.
    ["between the top and a line across the bottom", { shape: "low" }, {}, [120, 114 + 0.385 * 52 - 10]],
    // 21 by 44, from 118 down.
    ["4 under a dot of 20", { shape: "sm-circ" }, {}, [120, 118 + 24]],
    // 30 by 74, from 103 down.
    ["4 under a figure", { label: "ab", figure: [30, 50] }, {}, [120, 103 + 54]],
    // 70 by 68, from 106 down: the name is in the first 40 of it.
    ["over the first compartment", { sections: [[["int", "x"]]] }, {}, [120, 106 + 10]],
    // Grown to 120 high, from 80 down: the first compartment is 40 under that, as it was.
    ["over the compartments of a box made higher", { sections: [[["int", "x"]]] }, sized(100, 120), [120, 80 + 10]],
    // 49 wide from 95.5, and 24 past the left side.
    ["after the dot in the rail form", {}, rail, [95.5 + 24 + 10.5, 130]],
    // Grown to 180 by 90, from 95 down, and to 100 wide, from 70.
    ["at the same share down of a triangle made larger", { shape: "tri" }, sized(180, 90), [120, 95 + 60 - 10]],
    ["at the same share across of a shape made larger", { shape: "left" }, sized(100, 40), [70 + 61.5, 130]]
  ]
  for (const [name, own, asks, [x, top]] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const scene = yield* draw(own, asks)
        expect(placeOf(wordsOf(scene, KEY))).toEqual(["middle", Number.round(x, 3), Number.round(top, 3)])
      }))
  }

  it.effect("nowhere when it has none", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ label: "" })
      expect(Array.map(drawnBy(scene, KEY, "label"), (m) => m.id)).toEqual([])
    }))
})

describe("a node drawn as a box", () => {
  const border = { stroke: "border", strokeWidth: 2 }
  // The look's corners are 3 for a bar, 12 for a group; a stadium's ends are half its height.
  const cases: ReadonlyArray<readonly [string, shape: string, Partial<Scene.Rect>]> = [
    ["a box's corners are a bar's", "box", { radius: 3, paint: { fill: "surface", ...border } }],
    ["a round box's corners are a group's", "round", { radius: 12, paint: { fill: "surface", ...border } }],
    ["a stadium's ends are half circles", "stadium", { x: 85.5, width: 69, radius: 20 }],
    ["bare words have the canvas behind them and no border", "text", {
      radius: 0,
      paint: { fill: "canvas", stroke: "none" }
    }]
  ]
  for (const [name, shape, box] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const scene = yield* draw({ shape })
        expect(boxOf(scene, KEY)).toMatchObject({ x: 95.5, y: 120, width: 49, height: 40, ...box })
      }))
  }

  it.effect("links where it is told", () =>
    Effect.gen(function*() {
      const linked = yield* draw({ link: "#there" })
      const plain = yield* draw({})
      expect([boxOf(linked, KEY).link, boxOf(plain, KEY).link]).toEqual(["#there", undefined])
    }))
})

describe("a node drawn as a circle", () => {
  const paint = { fill: "surface", stroke: "border", strokeWidth: 2 }

  it.effect("fills its box", () =>
    Effect.gen(function*() {
      expect(circlesOf(yield* draw({ label: "ab", shape: "circle" }), "node")).toEqual([[120, 140, 29, 29, paint]])
    }))

  it.effect("stays round in a box that is made longer one way", () =>
    Effect.gen(function*() {
      const wide = yield* draw({ shape: "circle" }, sized(200, 90))
      const tall = yield* draw({ shape: "circle" }, sized(70, 200))
      expect([circlesOf(wide, "node"), circlesOf(tall, "node")]).toEqual([
        [[120, 140, 45, 45, paint]],
        [[120, 140, 35, 35, paint]]
      ])
    }))

  it.effect("has a second one 4 inside when it is double", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ label: "ab", shape: "dbl-circ" })
      expect([circlesOf(scene, "node"), circlesOf(scene, "decoration")]).toEqual([
        [[120, 140, 33, 33, paint]],
        [[120, 140, 29, 29, { ...paint, fill: "none" }]]
      ])
    }))

  it.effect("is a full dot at the top of its box, a start's", () =>
    Effect.gen(function*() {
      // 44 high, from 118 down; its dot is the first 20, less 1 all round.
      expect(circlesOf(yield* draw({ shape: "sm-circ" }), "node")).toEqual([
        [120, 128, 9, 9, { ...paint, fill: "strong" }]
      ])
      expect(circlesOf(yield* draw({ shape: "f-circ" }), "node")).toEqual([
        [120, 128, 9, 9, { ...paint, fill: "strong" }]
      ])
    }))

  it.effect("is a ring with a dot in it, an end's", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ shape: "fr-circ" })
      expect([circlesOf(scene, "node"), circlesOf(scene, "decoration")]).toEqual([
        [[120, 128, 9, 9, paint]],
        [[120, 128, 5, 5, { ...paint, fill: "strong", stroke: "none" }]]
      ])
    }))

  it.effect("is a dot at the head of its line in the rail form, whatever its shape", () =>
    Effect.gen(function*() {
      // 49 by 24, from 95.5, 128: the dot's middle is 10 in and 10 down.
      const dot = [[105.5, 138, 5, 5, { fill: "edge", stroke: "canvas", strokeWidth: 2 }]]
      expect(circlesOf(yield* draw({ shape: "diamond" }, rail), "node")).toEqual(dot)
      expect(circlesOf(yield* draw({ shape: "dbl-circ" }, rail), "decoration")).toEqual([])
    }))
})

describe("a node drawn from an outline", () => {
  it.effect("is the outline stretched to its box, filled and closed", () =>
    Effect.gen(function*() {
      // 109.5 wide in the look (49 / 0.76 = 64.5, so 65), from 87.5; a diamond's border is a line's, and stronger.
      const [outline] = linesOf(yield* draw({ shape: "diamond" }), KEY, "node")
      expect(roundOf(outline)).toEqual([87.5, 120, 65, 40])
      expect(outline?.paint).toEqual({ fill: "surface", stroke: "strong", strokeWidth: 3 })
      expect(outline?.outline.contours[0]?.closed).toBe(true)
    }))

  it.effect("has the lines on it stroked, and part of its decoration", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ shape: "left" })
      const [detail, ...more] = linesOf(scene, KEY, "decoration")
      // 64 wide from 88, the line 0.2 of that in.
      expect(roundOf(detail)).toEqual([100.8, 120, 0, 40])
      expect(detail?.paint).toEqual({ fill: "none", stroke: "border", strokeWidth: 2 })
      expect([detail?.outline.contours[0]?.closed, more]).toEqual([false, []])
      expect(linesOf(scene, KEY, "node")).toHaveLength(1)
    }))

  it.effect("is stroked and not filled when its path says so", () =>
    Effect.gen(function*() {
      const [outline] = linesOf(yield* draw({ shape: "bracket" }), KEY, "node")
      expect([outline?.paint?.fill, outline?.outline.contours[0]?.closed]).toEqual(["none", false])
    }))

  it.effect("is stroked all round and not filled when its shape is not, whatever it is told to be filled with", () =>
    Effect.gen(function*() {
      const [outline] = linesOf(yield* draw({ shape: "frame" }, styled({ fill: "accent" })), KEY, "node")
      expect(outline?.paint).toEqual({ fill: "none", stroke: "border", strokeWidth: 2 })
      expect(outline?.outline.contours[0]?.closed).toBe(true)
    }))

  it.effect("is 18 by 18 at the top of its box when it is a dot", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ shape: "cross-circ" })
      expect(roundOf(...linesOf(scene, KEY, "node"))).toEqual([111, 119, 18, 18])
      expect(linesOf(scene, KEY, "decoration")).toHaveLength(2)
    }))

  it.effect("is as large as a figure is told, over its words, whatever its shape", () =>
    Effect.gen(function*() {
      // 30 by 74, or 42 wide for the longer label, from 103 down: the figure is in the middle, and at the top.
      const figure = [30, 50] as const
      const drawnAs = (own: Partial<Kit.NodeSpec>) =>
        Effect.map(draw({ figure, ...own }), (scene) => roundOf(...drawnBy(scene, KEY, "node")))
      expect(yield* drawnAs({ label: "abcdef", shape: "left" })).toEqual([105, 103, 30, 50])
      expect(yield* drawnAs({ label: "ab", shape: "circle" })).toEqual([105, 103, 30, 50])
      expect(yield* drawnAs({ label: "ab", shape: "round" })).toEqual([105, 103, 30, 50])
    }))
})

describe("a node painted by a look rule", () => {
  it.effect("takes the rule's fill, border and its width, and sets its words to read on that fill", () =>
    Effect.gen(function*() {
      const scene = yield* draw({}, styled({ fill: "accent", stroke: "danger", strokeWidth: "emphasis" }))
      expect(boxOf(scene, KEY).paint).toEqual({ fill: "accent", stroke: "danger", strokeWidth: 4 })
      expect(wordsOf(scene, KEY).paint).toEqual({ fill: "ink" })
    }))

  it.effect("sets its words in the rule's colour, over any fill", () =>
    Effect.gen(function*() {
      const scene = yield* draw({}, styled({ fill: "accent", color: "danger" }))
      expect(wordsOf(scene, KEY).paint).toEqual({ fill: "danger" })
    }))

  it.effect("sets its words in the look's text without a fill, or in the rail form, where no fill is behind them", () =>
    Effect.gen(function*() {
      const plain = yield* draw({}, styled({ stroke: "danger" }))
      const railed = yield* draw({}, { ...rail, ...styled({ fill: "accent" }) })
      expect([wordsOf(plain, KEY).paint, wordsOf(railed, KEY).paint]).toEqual([{ fill: "text" }, { fill: "text" }])
    }))

  it.effect("is not drawn when the rule hides it, but keeps its point", () =>
    Effect.gen(function*() {
      const scene = yield* draw({}, styled({ hidden: true }))
      expect(Array.filter(scene.marks, (m) => m.part === KEY)).toEqual([])
      expect(scene.points[KEY]).toEqual({ x: 120, y: 140 })
    }))
})

describe("a node's compartments", () => {
  // Columns of 42 and 28 with an em between, 112 wide from 64; 40, 48, 8 and 28 high, 124 from 78 down.
  const sections = [[["int", "x"], ["string", "name"]], [], [["f()"]]]

  it.effect("have a rule above each, from side to side, in the paint of the border", () =>
    Effect.gen(function*() {
      const rules = linesOf(yield* draw({ label: "ab", sections }), KEY, "decoration")
      expect(Array.map(rules, (r) => roundOf(r))).toEqual([[64, 118, 112, 0], [64, 166, 112, 0], [64, 174, 112, 0]])
      expect(rules[0]?.paint).toEqual({ fill: "none", stroke: "border", strokeWidth: 2 })
    }))

  it.effect("have their cells in columns, from the left, a row under the other", () =>
    Effect.gen(function*() {
      const words = Array.filter(drawnBy(yield* draw({ label: "ab", sections }), KEY, "label"), isText)
      expect(Array.map(words, (w) => [w.lines[0], ...placeOf(w)])).toEqual([
        ["ab", "middle", 120, 88],
        ["int", "start", 78, 122],
        ["x", "start", 78 + 42 + 14, 122],
        ["string", "start", 78, 142],
        ["name", "start", 78 + 42 + 14, 142],
        ["f()", "start", 78, 178]
      ])
    }))

  it.effect("are 6 in from both sides where the graph is narrow", () =>
    Effect.gen(function*() {
      const rows = { label: "ab", sections: [[["string", "name"]]] }
      const scene = yield* drawn({ narrow: 60, nodes: [node("a", rows)] }, { nodes: { a: [100, 80] } })
      // Columns of 42 and 28 with an em between, and 6 at each side: 96 wide, from 72 to 168.
      expect(Array.map(linesOf(scene, KEY, "decoration"), (r) => [roundOf(r)[0], roundOf(r)[2]])).toEqual([[72, 96]])
      const [, first, last] = Array.filter(drawnBy(scene, KEY, "label"), isText)
      expect([first?.x, (last?.x ?? 0) + 28]).toEqual([72 + 6, 168 - 6])
    }))

  it.effect("take the rule's border and colour with the node", () =>
    Effect.gen(function*() {
      const scene = yield* draw(
        { sections: [[["int"]]] },
        styled({ stroke: "danger", strokeWidth: 1.5, color: "accent" })
      )
      expect(linesOf(scene, KEY, "decoration")[0]?.paint).toEqual({ fill: "none", stroke: "danger", strokeWidth: 1.5 })
      expect(Array.map(drawnBy(scene, KEY, "label"), (m) => m.paint)).toEqual([{ fill: "accent" }, { fill: "accent" }])
    }))
})
