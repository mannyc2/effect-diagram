/**
 * The rail: one column of stops in reading order, the longest path flush left and branches indented, groups as cards,
 * labels above the stop they lead to, and the lines: straight down, a step in or out, or on a lane left of what they pass.
 *
 * Stops are 60 by 20 unless a test says so, 20 px apart, so 40 px from one to the next; a branch is 20 px further in. A
 * line runs through a stop's dot, 10 px in from its left and top edges, and keeps 6 px clear of it.
 */
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { box } from "./fixtures.ts"
import {
  crossed,
  graph,
  labelAt,
  middles,
  type More,
  type Pair,
  places,
  placesFrom,
  points,
  run,
  stops
} from "./smallGraphs.ts"

type By<A> = Record.ReadonlyRecord<string, A>

const { rail } = Layout
const page = (parts: string, lines = "", more: More = {}) => graph("TB", parts, lines, more)

describe("the order and the indent of a rail's stops", () => {
  const order = (targets: ReadonlyArray<string>): Layout.Rule => ({ _tag: "Order", targets })
  const cases: ReadonlyArray<readonly [string, Layout.Graph, By<Pair>]> = [
    ["a chain one under another", page("a b c", "a>b b>c"), { a: [30, 10], b: [30, 50], c: [30, 90] }],
    ["stops with no line in the order written", page("a b"), { a: [30, 10], b: [30, 50] }],
    ["a branch, indented, before the longest path goes on", page("a b c d", "a>b a>c c>d"), {
      a: [30, 10],
      b: [50, 50],
      c: [30, 90],
      d: [30, 130]
    }],
    ["the later of two paths as long as each other as the branch", page("a b c d e", "a>b a>c b>d c>e"), {
      a: [30, 10],
      c: [50, 50],
      e: [50, 90],
      b: [30, 130],
      d: [30, 170]
    }],
    ["stops that all end there each as a branch", page("a b c", "a>b a>c"), { a: [30, 10], b: [50, 50], c: [50, 90] }],
    ["a branch of a branch further in", page("a b p q r y z w x", "a>b a>y y>z z>w w>x b>p b>q q>r"), {
      a: [30, 10],
      b: [50, 50],
      p: [70, 90],
      q: [50, 130],
      r: [50, 170],
      y: [30, 210],
      z: [30, 250],
      w: [30, 290],
      x: [30, 330]
    }],
    ["one path to its end before the next begins", page("a b c d", "a>c b>d"), {
      a: [30, 10],
      c: [30, 50],
      b: [30, 90],
      d: [30, 130]
    }],
    [
      "stops in the places an order gives them, the others where they were",
      page("a b c", "", { rules: [order(["c", "a"])] }),
      {
        c: [30, 10],
        b: [30, 50],
        a: [30, 90]
      }
    ],
    ["stops of any size flush left, each a gap under the one before", page("a b", "", { sizes: { a: [100, 40] } }), {
      a: [50, 20],
      b: [30, 70]
    }]
  ]
  for (const [name, graph, want] of cases) {
    it.effect(`put ${name}`, () =>
      Effect.map(places(rail, graph), (got) => {
        expect(got).toEqual(want)
      }))
  }

  // Here a line on a lane moves the whole column to the right, so the stops are read from the first.
  const seen: ReadonlyArray<readonly [string, Layout.Graph, By<Pair>]> = [
    ["a stop after all that lead to it", page("a b c", "a>c b>c"), { a: [0, 0], b: [0, 40], c: [0, 80] }],
    ["a loop as the chain it is until it closes", page("a b c", "a>b b>c c>a"), { a: [0, 0], b: [0, 40], c: [0, 80] }],
    ["a stop with a line to itself as if it had none", page("a b", "a>a a>b"), { a: [0, 0], b: [0, 40] }]
  ]
  for (const [name, graph, want] of seen) {
    it.effect(`put ${name}`, () =>
      Effect.map(placesFrom(rail, graph, "a"), (got) => {
        expect(got).toEqual(want)
      }))
  }

  it.effect("are never closer than 12 px, nor a branch less than 16 px in, however tight the spacing", () =>
    Effect.gen(function*() {
      const branch = page("a b c d", "a>b a>c c>d")
      const placed = yield* run(rail, branch, { node: 20, rank: 10, edge: 4 })
      expect(middles(branch, placed)).toEqual({ a: [30, 10], b: [46, 42], c: [30, 74], d: [30, 106] })
    }))

  it.effect("make it as wide and as high as they reach", () =>
    Effect.gen(function*() {
      const { height, width } = yield* run(rail, page("a b c d", "a>b a>c c>d"))
      expect([width, height]).toEqual([80, 140])
    }))
})

describe("the labels of a rail", () => {
  const labelled = (graph: Layout.Graph) =>
    Effect.map(run(rail, graph), (placed) => ({
      at: middles(graph, placed),
      size: [placed.width, placed.height],
      label: (id: string) => labelAt(graph, placed, id)
    }))

  it.effect("stand above the stop they lead to, 24 px in from its edge, with 4 px of room besides", () =>
    Effect.gen(function*() {
      // b's room starts at 40: 14 px for the label, then b.
      const { at, label, size } = yield* labelled(page("a b", "a>b", { labels: { "a>b": [40, 10] } }))
      expect([at, label("a>b"), size]).toEqual([{ a: [30, 10], b: [30, 64] }, [44, 47], [64, 74]])
    }))

  it.effect("stand one under another above a stop that two lines lead to", () =>
    Effect.gen(function*() {
      const labels: By<Pair> = { "a>c": [40, 10], "b>c": [20, 30] }
      const { at, label } = yield* labelled(page("a b c", "a>c b>c", { labels }))
      // c's room starts at 80: 14 px, 34 px, then c.
      expect([at["c"]?.[1], label("a>c")[1], label("b>c")[1]]).toEqual([138, 87, 111])
      expect([label("a>c")[0] - 20, label("b>c")[0] - 10]).toEqual([
        (at["c"]?.[0] ?? NaN) - 6,
        (at["c"]?.[0] ?? NaN) - 6
      ])
    }))

  it.effect("widen the drawing when they reach further than its stops", () =>
    Effect.gen(function*() {
      const { size } = yield* labelled(page("a b", "a>b", { labels: { "a>b": [100, 10] } }))
      expect(size[0]).toBe(124)
    }))

  it.effect("take no room when they have no height, or lead nowhere", () =>
    Effect.gen(function*() {
      const labels: By<Pair> = { "a>b": [40, 0], "a>nobody": [40, 10], "a>a": [40, 10] }
      const { at, label } = yield* labelled(page("a b", "a>b a>nobody a>a", { labels }))
      expect((at["b"]?.[1] ?? NaN) - (at["a"]?.[1] ?? NaN)).toBe(40)
      expect(Array.map(["a>b", "a>nobody", "a>a"], label)).toEqual([[NaN, NaN], [NaN, NaN], [NaN, NaN]])
    }))
})

describe("the cards of a rail", () => {
  const cards = (graph: Layout.Graph) =>
    Effect.map(run(rail, graph), (placed) => ({
      at: middles(graph, placed),
      card: (id: string) => {
        const { height, width, x, y } = box(graph, placed, id)
        return [x, y, width, height]
      }
    }))
  const label = (width: number) => ({ width, height: 10 })

  it.effect("hold a group's stops with its padding round them", () =>
    Effect.gen(function*() {
      const { at, card } = yield* cards(page("a b c d", "a>b b>c c>d", {
        inside: { b: "g", c: "g" },
        groups: [{ id: "g", padding: 10 }]
      }))
      expect(at).toEqual({ a: [30, 10], b: [40, 60], c: [40, 100], d: [30, 150] })
      expect(card("g")).toEqual([0, 40, 80, 80])
    }))

  it.effect("have a caption above the stops, 4 px clear, and room for the whole of it", () =>
    Effect.gen(function*() {
      const captioned = (width: number) =>
        cards(page("a b", "a>b", { inside: { b: "g" }, groups: [{ id: "g", padding: 10, label: label(width) }] }))
      const narrow = yield* captioned(40)
      expect([narrow.at["b"], narrow.card("g")]).toEqual([[40, 74], [0, 40, 80, 54]])
      expect((yield* captioned(100)).card("g")[2]).toBeGreaterThanOrEqual(10 + 100 + 10)
    }))

  it.effect("bring a group's stops together where the first of them is", () =>
    Effect.gen(function*() {
      const { at, card } = yield* cards(
        page("a b c d", "", { inside: { b: "g", d: "g" }, groups: [{ id: "g", padding: 10 }] })
      )
      expect(at).toEqual({ a: [30, 10], b: [40, 60], d: [40, 100], c: [30, 150] })
      expect(card("g")).toEqual([0, 40, 80, 80])
    }))

  it.effect("stand inside one another by their padding", () =>
    Effect.gen(function*() {
      const { at, card } = yield* cards(page("a b c", "a>b b>c", {
        inside: { b: "in", c: "out" },
        groups: [{ id: "out", padding: 10 }, { id: "in", padding: 15, parent: "out" }]
      }))
      // The outer card from 40; the inner from 50, b from 65 to 85, its end at 100; c from 120 to 140, the end at 150.
      // Across, b from 25 to 85, the inner card from 10 to 100 and the outer from 0 to 110.
      expect(at).toEqual({ a: [30, 10], b: [55, 75], c: [40, 130] })
      expect([card("out"), card("in")]).toEqual([[0, 40, 110, 110], [10, 50, 90, 50]])
    }))

  it.effect("reach round a card inside whose caption is wider than its stops", () =>
    Effect.gen(function*() {
      const { card } = yield* cards(page("a b", "a>b", {
        inside: { a: "in", b: "out" },
        groups: [{ id: "out", padding: 10 }, { id: "in", padding: 10, parent: "out", label: label(200) }]
      }))
      const [left = NaN, , width = NaN] = card("in")
      expect(left).toBe(10)
      expect(width).toBeGreaterThanOrEqual(10 + 200 + 10)
      expect(card("out")[2]).toBe(10 + width + 10)
    }))
})

describe("the lines of a rail", () => {
  it.effect("run straight down from one dot to the next", () =>
    Effect.gen(function*() {
      const two = page("a b", "a>b")
      expect(stops(two, yield* run(rail, two), "a>b")).toEqual([[10, 16], [10, 44]])
    }))

  it.effect("turn into a stop that is further in, and step over to one that is further out", () =>
    Effect.gen(function*() {
      // b is in a card, 10 px in: its dot is at 20, 60, and c's at 10, 110.
      const card = page("a b c", "a>b b>c", { inside: { b: "g" }, groups: [{ id: "g", padding: 10 }] })
      const placed = yield* run(rail, card)
      expect(points(card, placed, "a>b")).toEqual([[10, 16], [10, 60], [10, 60], [14, 60]])
      expect(points(card, placed, "b>c")).toEqual([[20, 66], [20, 85], [10, 85], [10, 104]])
    }))

  it.effect("pass a branch on its left, straight down", () =>
    Effect.gen(function*() {
      const branch = page("a b c d", "a>b a>c c>d")
      expect(stops(branch, yield* run(rail, branch), "a>c")).toEqual([[10, 16], [10, 84]])
    }))

  it.effect("take a lane 14 px left of the dots they pass, from under one stop to the side of the other", () =>
    Effect.gen(function*() {
      // The lane is at 0, so the stops start at 4 and their dots are at 14. Corners are 4 px round.
      const past = page("a b c", "a>c b>c")
      const placed = yield* run(rail, past)
      expect(middles(past, placed)).toEqual({ a: [34, 10], b: [34, 50], c: [34, 90] })
      expect(stops(past, placed, "a>c")).toEqual([[14, 16], [14, 20], [10, 24], [4, 24], [0, 28], [0, 86], [4, 90], [
        8,
        90
      ]])
      expect(crossed(past, placed, "a>c")).toEqual([])
    }))

  it.effect("take a lane back up to a stop before", () =>
    Effect.gen(function*() {
      const back = page("a b", "a>b b>a")
      const way = stops(back, yield* run(rail, back), "b>a")
      expect([way[0], way.at(-1)]).toEqual([[14, 56], [8, 10]])
      expect(Array.filter(way, ([x]) => x === 0)).toEqual([[0, 60], [0, 14]])
    }))

  /** How far left each line goes. */
  const lanes = (graph: Layout.Graph, ids: ReadonlyArray<string>) =>
    Effect.map(
      run(rail, graph),
      (placed) => Array.map(ids, (id) => Number.ReducerMin.combineAll(Array.map(points(graph, placed, id), ([x]) => x)))
    )

  /** Stops from top to bottom as they are written, whatever lines there are. */
  const inOrder = (parts: string, lines: string) =>
    page(parts, lines, { rules: [{ _tag: "Order", targets: String.split(parts, " ") }] })

  it.effect("share one lane to the same stop", () =>
    Effect.gen(function*() {
      expect(yield* lanes(page("a b c d", "a>d b>d c>d"), ["a>d", "b>d"])).toEqual([0, 0])
    }))

  it.effect("take a lane 6 px further out beside a shorter one", () =>
    Effect.gen(function*() {
      expect(yield* lanes(inOrder("a b c y d x", "a>x b>y"), ["a>x", "b>y"])).toEqual([0, 6])
      expect(yield* lanes(inOrder("a b c d z y x", "a>x b>y c>z"), ["a>x", "b>y", "c>z"])).toEqual([0, 6, 12])
      // Of two as long as each other the lower one is further out.
      expect(yield* lanes(inOrder("a b c d", "b>d a>c"), ["a>c", "b>d"])).toEqual([6, 0])
    }))

  it.effect("take the same lane where one ends above the other's start", () =>
    Effect.gen(function*() {
      expect(yield* lanes(inOrder("a b c d e f", "a>c d>f"), ["a>c", "d>f"])).toEqual([0, 0])
      expect(yield* lanes(inOrder("a b c d e f g", "a>d e>g"), ["a>d", "e>g"])).toEqual([0, 0])
    }))

  it.effect("take a lane where the way down is clear, but not the way in under it", () =>
    Effect.gen(function*() {
      // a is in a card, its dot at 20. s, 15 px wide, is left of that, and over the way to t's dot, at 10.
      const narrow = page("a s t", "a>t", {
        inside: { a: "g" },
        groups: [{ id: "g", padding: 10 }],
        sizes: { s: [15, 20] },
        rules: [{ _tag: "Order", targets: ["a", "s", "t"] }]
      })
      const placed = yield* run(rail, narrow)
      const [s = NaN] = middles(narrow, placed)["s"] ?? []
      const left = Number.ReducerMin.combineAll(Array.map(points(narrow, placed, "a>t"), ([x]) => x))
      // 14 px left of the dots at 10, so 4 px left of s.
      expect(s - 7.5 - left).toBe(4)
      expect(crossed(narrow, placed, "a>t")).toEqual([])
    }))

  it.effect("take a lane beside a card, which stays round its stops", () =>
    Effect.gen(function*() {
      const past = page("a b c", "a>c b>c", { inside: { b: "g" }, groups: [{ id: "g", padding: 10 }] })
      const placed = yield* run(rail, past)
      const { height, width, x, y } = box(past, placed, "g")
      // The lane moves all of it 4 px to the right.
      expect(middles(past, placed)["b"]).toEqual([44, 60])
      expect([x, y, width, height]).toEqual([4, 40, 80, 40])
    }))

  it.effect("take a lane where a label, though no stop, is in the way", () =>
    Effect.gen(function*() {
      // u is further in, its dot at 30, and s, 20 px wide, ends before that; the label over s goes from 24 to 64.
      const beside = (labels: By<Pair>) => page("a s u t", "a>s a>u u>t s>t", { sizes: { s: [20, 20] }, labels })
      const free = beside({})
      expect(stops(free, yield* run(rail, free), "u>t")).toEqual([[30, 56], [30, 124]])
      const [lane = NaN] = yield* lanes(beside({ "a>s": [40, 10] }), ["u>t"])
      expect(lane).toBe(0)
    }))

  it.effect("leave a stop and come back left of its dot for a line to itself, and are not there for a part that is not", () =>
    Effect.gen(function*() {
      const odd = page("a", "a>a a>nobody")
      const placed = yield* run(rail, odd)
      const [x, y] = middles(odd, placed)["a"] ?? [NaN, NaN]
      // The dot is 20 px left of the middle.
      expect(stops(odd, placed, "a>a")).toEqual([[x - 26, y], [x - 26, y + 4]])
      expect(placed.routes[1]?.length).toBe(0)
      // All of it is in the drawing.
      expect(Number.ReducerMin.combineAll(Array.map(points(odd, placed, "a>a"), ([x]) => x))).toBe(0)
    }))
})
