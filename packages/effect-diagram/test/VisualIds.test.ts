/**
 * The ids a visual's marks and groups are drawn with (`Visual`'s naming): a mark numbered under the nearest id above
 * it, no id drawn twice; and a paint-only `Motion.visualSignal`, which finds each node's marks by naming them as
 * `Visual` does.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Signal from "effect-diagram/Signal"
import * as Testing from "effect-diagram/testing"
import * as Text from "effect-diagram/Text"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"

const sync = (v: Visual.Visual<"sync">) => Result.getOrThrow(Visual.compileSync(v, { measure: Text.measureBuiltin }))

describe("Visual: ids (a mark numbered under the id above it, no id drawn twice)", () => {
  const box = () => Visual.rect({ width: 20, height: 10, fill: "surface" })
  const named = (id: string) => box().pipe(Visual.withId(id))
  /** A card: two boxes in a column, given an id. */
  const card = (id: string) => Visual.column([box(), box()], { gap: 4 }).pipe(Visual.withId(id))
  const ids = (scene: Scene.Scene) => [Array.map(scene.marks, (m) => m.id), Array.map(scene.groups ?? [], (g) => g.id)]

  it("numbers a node's marks under its id, so cards reordered keep their marks' ids; with no id above, the root's", () => {
    expect(ids(sync(Visual.row([card("a"), card("b")], { gap: 8 })))).toEqual([["a.0", "a.1", "b.0", "b.1"], [
      "a",
      "b"
    ]])
    expect(ids(sync(Visual.row([card("b"), card("a")], { gap: 8 })))).toEqual([["b.0", "b.1", "a.0", "a.1"], [
      "b",
      "a"
    ]])
    expect(ids(sync(Visual.row([box(), box()], { gap: 8 })))).toEqual([["v.0", "v.1"], []])
  })

  it("draws an id given twice, and a number an id given spells, apart: each the first #n nothing holds", () => {
    expect(ids(sync(Visual.row([card("a"), card("a")], { gap: 8 })))).toEqual([
      ["a.0", "a.1", "a#2.0", "a#2.1"],
      ["a", "a#2"]
    ])
    // The second box is numbered v.1 under the root, which the first box was given.
    expect(ids(sync(Visual.row([named("v.1"), box()], { gap: 8 })))).toEqual([["v.1", "v.1#2"], []])
  })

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
      const [p, q, r] = [Visual.ref("p"), Visual.ref("q"), Visual.ref("r")]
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
          (m) => (m._tag === "Path" ? [[m.id, m.paint?.stroke]] : [])
        )
      expect([stroked("c"), stroked("c#2")]).toEqual([
        [["c", "accent"], ["c#2", "accent"]],
        [["c", "border"], ["c#2", "accent"]]
      ])
    }).pipe(Effect.provide(Testing.fixedText())))
})

describe("Motion.visualSignal: the ids it repaints by are Visual's", () => {
  it("a signal that only repaints repaints the marks inside a node given an id, and inside one given it again", () => {
    const box = (fill: string) => Visual.rect({ width: 20, height: 10, fill })
    const card = (fill: string) => Visual.column([box(fill), box(fill)], { gap: 4 }).pipe(Visual.withId("card"))
    const clip = Motion.visualSignal(
      Signal.color("#d03030", "#3050d0", { duration: 400 }),
      (fill) => Visual.row([box(fill), card(fill), card(fill)], { gap: 8 }),
      { props: "paint-only" }
    )
    const timeline = Motion.gen(function*() {
      yield Motion.show(Scene.empty(200, 100))
      yield clip
    })
    const fills = (t: number) =>
      Array.flatMap(timeline.sample(t).marks, (m) => (m._tag === "Rect" ? [[m.id, m.paint?.fill]] : []))
    const all = (fill: string) => Array.map(["v.0", "card.0", "card.1", "card#2.0", "card#2.1"], (id) => [id, fill])
    expect(fills(0)).toEqual(all("#d03030"))
    expect(fills(timeline.durationMs)).toEqual(all("#3050d0"))
  })
})
