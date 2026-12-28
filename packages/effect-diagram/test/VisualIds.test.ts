/**
 * The ids a visual's marks and groups are drawn with (`Visual`'s naming): a mark numbered under the nearest id above
 * it, no id drawn twice; and a paint-only `Motion.visualSignal`, which finds each node's marks by naming them as
 * `Visual` does.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Signal from "effect-diagram/Signal"
import * as Testing from "effect-diagram/testing/text"
import * as Text from "effect-diagram/Text"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { isPath, isRect } from "./tags.ts"

const sync = (v: Visual.Visual) => Visual.compile(v, { measure: Text.measureBuiltin })

describe("Visual: ids (a mark numbered under the id above it, no id drawn twice)", () => {
  const box = () => Visual.rect({ width: 20, height: 10, fill: "surface" })
  const named = (id: string) => box().pipe(Visual.withId(id))
  /** A card: two boxes in a column, given an id. */
  const card = (id: string) => Visual.column([box(), box()], { gap: 4 }).pipe(Visual.withId(id))
  const ids = (scene: Scene.Scene) => [Array.map(scene.marks, (m) => m.id), Array.map(scene.groups ?? [], (g) => g.id)]

  it.effect("numbers a node's marks under its id, so cards reordered keep their marks' ids; with no id above, the root's", () =>
    Effect.gen(function*() {
      expect(ids(yield* sync(Visual.row([card("a"), card("b")], { gap: 8 })))).toEqual([["a.0", "a.1", "b.0", "b.1"], [
        "a",
        "b"
      ]])
      expect(ids(yield* sync(Visual.row([card("b"), card("a")], { gap: 8 })))).toEqual([["b.0", "b.1", "a.0", "a.1"], [
        "b",
        "a"
      ]])
      expect(ids(yield* sync(Visual.row([box(), box()], { gap: 8 })))).toEqual([["v.0", "v.1"], []])
    }))

  it.effect("draws an id given twice, and a number an id given spells, apart: each the first #n nothing holds", () =>
    Effect.gen(function*() {
      expect(ids(yield* sync(Visual.row([card("a"), card("a")], { gap: 8 })))).toEqual([
        ["a.0", "a.1", "a#2.0", "a#2.1"],
        ["a", "a#2"]
      ])
      // The second box is numbered v.1 under the root, which the first box was given.
      expect(ids(yield* sync(Visual.row([named("v.1"), box()], { gap: 8 })))).toEqual([["v.1", "v.1#2"], []])
    }))

  it.effect("keeps the root's number v: a node given v is drawn apart, the numbers under the root unchanged", () =>
    Effect.gen(function*() {
      // The box given v is drawn v#2, as the root held v first; the other box is v.1 as it is with no id given.
      expect(ids(yield* sync(Visual.row([named("v"), box()], { gap: 8 })))).toEqual([["v#2", "v.1"], []])
      // A card given v: its group and its boxes numbered under v#2.
      expect(ids(yield* sync(Visual.row([card("v"), box()], { gap: 8 })))).toEqual([["v#2.0", "v#2.1", "v.1"], ["v#2"]])
    }))

  it.effect("draws the marks a connector or a line draws beside its own apart from an id given that spells one", () =>
    Effect.gen(function*() {
      // Boxes p and q joined by the connector c, its label on the line and a gap under it, across three boxes given the
      // ids of the gap, the head and the label's backing it draws: those keep them, the connector's take #2. In
      // drawing order: the boxes, then the gap, the line, its head, the label's backing and the label.
      const p = Visual.ref("p")
      const q = Visual.ref("q")
      const joined = Visual.row([
        box().pipe(Visual.bind(p)),
        named("c.gap"),
        named("c.head0"),
        named("c.label-bg"),
        box().pipe(Visual.bind(q))
      ], { gap: 30 }).pipe(Visual.withOverlay([
        Visual.connect(p.right, q.left, { id: "c", label: "to", labelSide: "center", crossing: "gap", arrow: "end" })
      ]))
      expect(ids(yield* sync(joined))).toEqual([[
        "p",
        "c.gap",
        "c.head0",
        "c.label-bg",
        "q",
        "c.gap#2",
        "c",
        "c.head0#2",
        "c.label-bg#2",
        "c.0"
      ], []])
      // A line given a, its arrowhead drawn right after it, before the box given that head's id.
      const headed = Visual.line({ x: 0, y: 5 }, { x: 20, y: 5 }, { head: "arrow" }).pipe(Visual.withId("a"))
      expect(ids(yield* sync(Visual.row([headed, named("a.head0")], { gap: 8 })))).toEqual([[
        "a",
        "a.head0#2",
        "a.head0"
      ], []])
    }))

  /** A scene to bring in: m in the group g, and n in none. */
  const brought: Scene.Scene = {
    ...Scene.empty(20, 10),
    groups: [{ id: "g" }],
    marks: [
      { _tag: "Rect", id: "m", role: "node", x: 0, y: 0, width: 10, height: 10, group: "g" },
      { _tag: "Rect", id: "n", role: "node", x: 10, y: 0, width: 10, height: 10 }
    ]
  }
  /** Each mark's id and group, each group's id and parent. */
  const hung = (scene: Scene.Scene) => [
    Array.map(scene.marks, (m) => [m.id, m.group]),
    Array.map(scene.groups ?? [], (g) => [g.id, g.parent])
  ]

  it.effect("brings a scene in twice: the first keeps its ids, the second's take #2, its marks in its own groups", () =>
    Effect.gen(function*() {
      const twice = Visual.row([Visual.fromScene(brought), Visual.fromScene(brought)], { gap: 8 })
      expect(hung(yield* sync(twice))).toEqual([
        [["m", "g"], ["n", undefined], ["m#2", "g#2"], ["n#2", undefined]],
        [["g", undefined], ["g#2", undefined]]
      ])
      // Under one id given twice: the second is drawn x#2, and its marks and groups take that as their prefix.
      const as = Visual.row([Visual.fromScene(brought, { id: "x" }), Visual.fromScene(brought, { id: "x" })], {
        gap: 8
      })
      expect(hung(yield* sync(as))).toEqual([
        [["x/m", "x/g"], ["x/n", "x"], ["x#2/m", "x#2/g"], ["x#2/n", "x#2"]],
        [["x", undefined], ["x/g", "x"], ["x#2", undefined], ["x#2/g", "x#2"]]
      ])
    }))

  it.effect("draws no id twice where a node's id spells a scene's id drawn apart: the scene's gives way again", () =>
    Effect.gen(function*() {
      // Two scenes brought in under x: the second is drawn x#2, its marks x#2/m and x#2/n. A box given x#2/m spells one of
      // them, which only the scene brought in first holds as laid (x/m): the box keeps its id, and the second scene's m,
      // drawn apart already, takes the first #n nothing holds.
      const as = Visual.row(
        [Visual.fromScene(brought, { id: "x" }), Visual.fromScene(brought, { id: "x" }), named("x#2/m")],
        { gap: 8 }
      )
      expect(ids(yield* sync(as))).toEqual([["x/m", "x/n", "x#2/m#2", "x#2/n", "x#2/m"], ["x", "x/g", "x#2", "x#2/g"]])
    }))

  it.effect("keeps a scene's ids: a mark's number, or an id given a mark, that spells one is drawn apart", () =>
    Effect.gen(function*() {
      /** A scene of marks v.0 and a: the number of a row's first child, and an id. */
      const spelled: Scene.Scene = {
        ...Scene.empty(20, 10),
        marks: [
          { _tag: "Rect", id: "v.0", role: "node", x: 0, y: 0, width: 10, height: 10 },
          { _tag: "Rect", id: "a", role: "node", x: 10, y: 0, width: 10, height: 10 }
        ]
      }
      expect(ids(yield* sync(Visual.row([box(), named("a"), Visual.fromScene(spelled)], { gap: 8 })))).toEqual([
        ["v.0#2", "a#2", "v.0", "a"],
        []
      ])
      // A card given a draws the group a, and a scene leaf bound to the name v.0 draws at most a group: neither is a
      // mark, so the scene's marks keep their ids and so do they (a drawing taken apart into scene leaves bound to its
      // parts' keys compiles back to itself).
      const parts = Visual.row([card("a"), Visual.fromScene(spelled).pipe(Visual.bind(Visual.ref("v.0")))], { gap: 8 })
      expect(ids(yield* sync(parts))).toEqual([["a.0", "a.1", "v.0", "a"], ["a"]])
    }))

  it.effect("a live pose or paint given by an id given twice reaches both; by the id one is drawn with, that one", () =>
    Effect.gen(function*() {
      const cards = yield* Visual.prepare(Visual.row([card("a"), card("a")], { gap: 8 }))
      const posed = (key: string) =>
        Array.map(
          Visual.evaluate(cards, { poses: new Map([[key, { x: 5 }]]) }).groups ?? [],
          (g) => [g.id, g.pose !== undefined]
        )
      expect([posed("a"), posed("a#2")]).toEqual([[["a", true], ["a#2", true]], [["a", false], ["a#2", true]]])
      const boxes = yield* Visual.prepare(Visual.row([named("a"), named("a")], { gap: 8 }))
      const painted = (key: string) =>
        Array.map(
          Visual.evaluate(boxes, { paints: new Map([[key, { fill: "accent" }]]) }).marks,
          (m) => [m.id, m.paint?.fill]
        )
      expect([painted("a"), painted("a#2")]).toEqual([
        [["a", "accent"], ["a#2", "accent"]],
        [["a", "surface"], ["a#2", "accent"]]
      ])
      // Two connectors given one id, between three boxes in a row.
      const p = Visual.ref("p")
      const q = Visual.ref("q")
      const r = Visual.ref("r")
      const lines = yield* Visual.prepare(
        Visual.row([box().pipe(Visual.bind(p)), box().pipe(Visual.bind(q)), box().pipe(Visual.bind(r))], { gap: 30 })
          .pipe(Visual.withOverlay([
            Visual.connect(p.right, q.left, { id: "c", stroke: "border", arrow: "none" }),
            Visual.connect(q.right, r.left, { id: "c", stroke: "border", arrow: "none" })
          ]))
      )
      const stroked = (key: string) =>
        Array.flatMap(
          Visual.evaluate(lines, { paints: new Map([[key, { stroke: "accent" }]]) }).marks,
          (m) => (isPath(m) ? [[m.id, m.paint?.stroke]] : [])
        )
      expect([stroked("c"), stroked("c#2")]).toEqual([
        [["c", "accent"], ["c#2", "accent"]],
        [["c", "border"], ["c#2", "accent"]]
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})

describe("Motion.visualSignal: the ids it repaints by are Visual's", () => {
  it.effect("a signal that only repaints repaints the marks inside a node given an id, and inside one given it again", () =>
    Effect.gen(function*() {
      const box = (fill: string) => Visual.rect({ width: 20, height: 10, fill })
      const card = (fill: string) => Visual.column([box(fill), box(fill)], { gap: 4 }).pipe(Visual.withId("card"))
      const clip = yield* Motion.visualSignal(
        Signal.color("#d03030", "#3050d0", { duration: 400 }),
        (fill) => Visual.row([box(fill), card(fill), card(fill)], { gap: 8 }),
        { props: "paint-only" }
      )
      const timeline = Motion.gen(function*() {
        yield Motion.show(Scene.empty(200, 100))
        yield clip
      })
      const fills = (t: number) =>
        Array.flatMap(timeline.sample(t).marks, (m) => (isRect(m) ? [[m.id, m.paint?.fill]] : []))
      const all = (fill: string) => Array.map(["v.0", "card.0", "card.1", "card#2.0", "card#2.1"], (id) => [id, fill])
      expect(fills(0)).toEqual(all("#d03030"))
      expect(fills(timeline.durationMs)).toEqual(all("#3050d0"))
    }))

  it.effect("repaints a box under the id Visual draws it with beside a scene that brings its number, and one given v", () =>
    Effect.gen(function*() {
      const box = (fill: string) => Visual.rect({ width: 20, height: 10, fill })
      /** A scene of one black mark, v.0: the number of the row's first box. */
      const spelled: Scene.Scene = {
        ...Scene.empty(20, 10),
        marks: [{
          _tag: "Rect",
          id: "v.0",
          role: "node",
          x: 0,
          y: 0,
          width: 20,
          height: 10,
          paint: { fill: "#000000" }
        }]
      }
      const clip = yield* Motion.visualSignal(
        Signal.color("#d03030", "#3050d0", { duration: 400 }),
        (fill) => Visual.row([box(fill), box(fill).pipe(Visual.withId("v")), Visual.fromScene(spelled)], { gap: 8 }),
        { props: "paint-only" }
      )
      const timeline = Motion.gen(function*() {
        yield Motion.show(Scene.empty(200, 100))
        yield clip
      })
      const fills = (t: number) =>
        Array.flatMap(timeline.sample(t).marks, (m) => (isRect(m) ? [[m.id, m.paint?.fill]] : []))
      // The first box is drawn v.0#2, the scene keeping v.0; the box given v is v#2, the root keeping v.
      expect(fills(timeline.durationMs)).toEqual([["v.0#2", "#3050d0"], ["v#2", "#3050d0"], ["v.0", "#000000"]])
    }))
})
