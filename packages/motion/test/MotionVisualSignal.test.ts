/**
 * `Motion.visualSignal`: a clip whose every frame is a visual. A paint-only one finds each node's marks by the ids
 * `Visual` draws them with, and repaints them there; any other lays out what changed, so that every frame is drawn as
 * its visual draws it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Text from "@effect-diagram/text/Text"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { isRect } from "./fixtures.ts"

const prepared = (v: Visual.Visual) => Visual.prepare(v, { measure: Text.measureBuiltin })
const box = (fill: string) => Visual.rect({ width: 20, height: 10, fill })
const fills = (scene: Scene.Scene) => Array.map(scene.marks, (m) => [m.id, m.paint?.fill])
const markOf = (scene: Scene.Scene, id: string) => Array.findFirst(scene.marks, (m) => m.id === id)
/** A clip's last frame, drawn over an empty scene. */
const last = (clip: Motion.Clip) => {
  const timeline = Motion.empty.pipe(Motion.add(Motion.all([Motion.show(Scene.empty(400, 200)), clip])))
  return timeline.sample(timeline.durationMs)
}
const ms = Signal.computed(1000, (t) => t)

describe("Motion.visualSignal: the ids it repaints by are Visual's", () => {
  it.effect("a signal that only repaints repaints the marks inside a node given an id, and inside one given it again", () =>
    Effect.gen(function*() {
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
      const all = (fill: string) => Array.map(["v.0", "card.0", "card.1", "card#2.0", "card#2.1"], (id) => [id, fill])
      expect(fills(timeline.sample(0))).toEqual(all("#d03030"))
      expect(fills(timeline.sample(timeline.durationMs))).toEqual(all("#3050d0"))
    }))

  it.effect("repaints a box under the id Visual draws it with beside a scene that brings its number, and one given v", () =>
    Effect.gen(function*() {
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
      // The first box is drawn v.0#2, the scene keeping v.0; the box given v is v#2, the root keeping v.
      expect(fills(last(clip))).toEqual([["v.0#2", "#3050d0"], ["v#2", "#3050d0"], ["v.0", "#000000"]])
    }))
})

describe("Motion.visualSignal: every frame drawn as its visual draws it (B1)", () => {
  it.effect("repaints an unnamed node by the id Visual gives it under a surround, which renumbers nothing it frames", () =>
    Effect.gen(function*() {
      const a = Visual.ref("a")
      const b = Visual.ref("b")
      const scoped = (fill: string, relations: ReadonlyArray<Visual.Relation>) =>
        Visual.row([box(fill).pipe(Visual.bind(a)), box(fill).pipe(Visual.bind(b)), box(fill)], { gap: 8 }).pipe(
          Visual.withRelations(relations)
        )
      const framed = (fill: string) => scoped(fill, [Visual.surround([a, b], { label: "pair" })])
      // The unnamed box is the row's third child, the row the scope's first: v.0.2, framed or not.
      expect(Option.isSome(markOf((yield* prepared(framed("#d03030"))).scene, "v.0.2"))).toBe(true)
      expect(Option.isSome(markOf((yield* prepared(scoped("#d03030", []))).scene, "v.0.2"))).toBe(true)
      const clip = yield* Motion.visualSignal(ms, (t) => framed(t < 500 ? "#d03030" : "#3050d0"), {
        props: "paint-only"
      })
      expect(Option.map(markOf(last(clip), "v.0.2"), (m) => m.paint?.fill)).toEqual(Option.some("#3050d0"))
    }))

  it.effect("repaints a node whose number a bulk leaf's mark spells, under the #n Visual draws it apart with", () =>
    Effect.gen(function*() {
      const spelled: Scene.Mark = { _tag: "Rect", id: "v.1", role: "node", x: 0, y: 0, width: 4, height: 4 }
      const bulk = Visual.marks({
        key: "b",
        version: 1,
        size: { width: 4, height: 4 },
        data: [0],
        encode: () => spelled
      })
      const clip = yield* Motion.visualSignal(ms, (t) => Visual.row([bulk, box(t < 500 ? "#d03030" : "#3050d0")]), {
        props: "paint-only"
      })
      expect(fills(last(clip))).toEqual([["v.1", undefined], ["v.1#2", "#3050d0"]])
    }))

  it.effect("draws a scene brought in with the paint each frame gives it", () =>
    Effect.gen(function*() {
      const sceneOf = (fill: string): Scene.Scene => ({
        ...Scene.empty(20, 10),
        marks: [{ _tag: "Rect", id: "s", role: "node", x: 0, y: 0, width: 20, height: 10, paint: { fill } }]
      })
      const clip = yield* Motion.visualSignal(ms, (t) => Visual.fromScene(sceneOf(t < 500 ? "#d03030" : "#3050d0")))
      expect(fills(last(clip))).toEqual([["s", "#3050d0"]])
    }))

  it.effect("draws a bulk leaf's marks from the data each frame gives it, a datum's fill too", () =>
    Effect.gen(function*() {
      const encode = (d: { readonly fill: string }): Scene.Mark => ({
        _tag: "Rect",
        id: "d",
        role: "node",
        x: 0,
        y: 0,
        width: 4,
        height: 4,
        paint: { fill: d.fill }
      })
      const size = { width: 4, height: 4 }
      const clip = yield* Motion.visualSignal(
        ms,
        (t) => Visual.marks({ key: "b", version: 1, size, data: [{ fill: t < 500 ? "#d03030" : "#3050d0" }], encode })
      )
      expect(fills(last(clip))).toEqual([["d", "#3050d0"]])
    }))

  it.effect("lays out a frame whose relation's options change: a distribute's spacing", () =>
    Effect.gen(function*() {
      const a = Visual.ref("a")
      const b = Visual.ref("b")
      const clip = yield* Motion.visualSignal(
        ms,
        (t) =>
          Visual.canvas([box("#d03030").pipe(Visual.withId("a"), Visual.bind(a)), box("#d03030").pipe(Visual.bind(b))])
            .pipe(Visual.withRelations([Visual.distribute("horizontal", [a, b], { spacing: t < 500 ? 10 : 40 })]))
      )
      const x = Option.flatMap(markOf(last(clip), "b"), (m) => (isRect(m) ? Option.some(m.x) : Option.none()))
      expect(x).toEqual(Option.some(60))
    }))

  it.effect("lays out a frame whose custom layout's solve is swapped under the same key and version", () =>
    Effect.gen(function*() {
      const at = (x: number) => () => ({ size: { width: 80, height: 10 }, positions: new Map([["x", { x, y: 0 }]]) })
      const left = at(0)
      const right = at(60)
      const clip = yield* Motion.visualSignal(ms, (t) =>
        Visual.customLayout({
          key: "k",
          version: 1,
          children: [{ id: "x", visual: box("#d03030").pipe(Visual.withId("x")) }],
          solve: t < 500 ? left : right
        }))
      const x = Option.flatMap(markOf(last(clip), "x"), (m) => (isRect(m) ? Option.some(m.x) : Option.none()))
      expect(x).toEqual(Option.some(60))
    }))
})
