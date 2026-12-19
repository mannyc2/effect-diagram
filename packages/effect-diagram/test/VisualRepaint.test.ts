/**
 * `Visual.sameLayout` and `Visual.repaint`: a visual that differs from a prepared one only in its paint's values is
 * drawn at the prepared layout, each mark under the id Stage 1 gave it, as preparing it afresh draws it; anything
 * more (a scene brought in, a bulk leaf's data, a relation's options, a callback) is a new layout. And
 * `Motion.visualSignal`, which repaints through them, keeps every frame as the visual draws it.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Signal from "effect-diagram/Signal"
import * as Text from "effect-diagram/Text"
import * as Visual from "effect-diagram/Visual"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import { isRect } from "./tags.ts"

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

describe("Visual.repaint", () => {
  const a = Visual.ref("a")
  const b = Visual.ref("b")
  /** Backdrops, text, an opacity, a connector with a head and a surround: one each of what a repaint redraws. */
  const card = (fill: string, ink: string, opacity: number) =>
    Visual.row([
      Visual.withBackdrop(Visual.text("A", { fill: ink }), Visual.rect({ fill })).pipe(Visual.bind(a)),
      Visual.withOpacity(Visual.column([box(fill), box(fill)], { gap: 4 }), opacity).pipe(Visual.bind(b)),
      Visual.icon("star", { color: ink }),
      Visual.line({ x: 0, y: 0 }, { x: 20, y: 10 }, { stroke: ink, head: "arrow" })
    ], { gap: 30 }).pipe(
      Visual.withOverlay([Visual.connect(a.right, b.left, { arrow: "end", stroke: ink, label: "go" })]),
      Visual.withRelations([Visual.surround([a, b], { label: "both" })])
    )

  it.effect("draws a paint-only change at the prepared layout as preparing it afresh draws it", () =>
    Effect.gen(function*() {
      const next = card("#3050d0", "#d03030", 0.25)
      const out = Visual.repaint(yield* prepared(card("#ffffff", "#000000", 1)), next)
      expect(Option.getOrThrow(out)).toEqual((yield* prepared(next)).scene)
    }))

  it.effect("gives None for a change that lays out anew, or a preparation not made by prepare", () =>
    Effect.gen(function*() {
      const base = yield* prepared(card("#ffffff", "#000000", 1))
      expect(Option.isNone(Visual.repaint(base, Visual.pad(card("#ffffff", "#000000", 1), 2)))).toBe(true)
      // A preparation no Stage 1 made: a scene standing as one, as a diagram's drawing stands.
      const plain: Visual.PreparedVisual = {
        [Visual.PreparedTypeId]: Visual.PreparedTypeId,
        scene: base.scene,
        size: base.size,
        boxOf: base.boxOf,
        toJSON: () => ({ _id: "PreparedVisual" }),
        [Inspectable.NodeInspectSymbol]: () => ({ _id: "PreparedVisual" })
      }
      expect(Option.isNone(Visual.repaint(plain, card("#3050d0", "#000000", 1)))).toBe(true)
    }))

  it.effect("repaints a backdrop's host and its backdrop by the numbers layout gives them, the backdrop first", () =>
    Effect.gen(function*() {
      const backed = (host: string, back: string) => Visual.withBackdrop(box(host), Visual.rect({ fill: back }))
      const out = Visual.repaint(yield* prepared(backed("#ff0000", "#ffffff")), backed("#0000ff", "#eeeeee"))
      expect(fills(Option.getOrThrow(out))).toEqual([["v.0", "#eeeeee"], ["v.1", "#0000ff"]])
    }))

  it.effect("does not mutate prepared extra surround frames or their targets across repaints", () =>
    Effect.gen(function*() {
      const x = Visual.ref("x")
      const y = Visual.ref("y")
      const labelVisual = Visual.withOverlay(
        Visual.text("grp"),
        [Visual.connect(x.right, y.left, { stroke: "edge" })]
      )
      const make = (fill: string) =>
        Visual.row([box(fill).pipe(Visual.bind(x)), box(fill).pipe(Visual.bind(y))], { gap: 20 }).pipe(
          Visual.withRelations([Visual.surround([x, y], { label: labelVisual })])
        )
      const base = yield* prepared(make("#ff0000"))
      // Deeply freeze the prepared object tree (including internal Laid nodes and their targets) to prove zero mutation.
      const seen = new Set<unknown>()
      const deepFreeze = (u: unknown): void => {
        if (typeof u !== "object" || u === null || seen.has(u)) return
        seen.add(u)
        if (!(u instanceof Map) && !(u instanceof Set) && !ArrayBuffer.isView(u)) {
          Object.freeze(u)
          for (const k of Reflect.ownKeys(u)) deepFreeze(Reflect.get(u, k))
        }
      }
      deepFreeze(base)
      const r1 = Option.getOrThrow(Visual.repaint(base, make("#00ff00")))
      const r2 = Option.getOrThrow(Visual.repaint(base, make("#0000ff")))
      expect(r1).toEqual((yield* prepared(make("#00ff00"))).scene)
      expect(r2).toEqual((yield* prepared(make("#0000ff"))).scene)
    }))
})

describe("Visual.sameLayout", () => {
  it("is alike for paint's values, not for paint given or taken away, nor a stroke's width", () => {
    expect(Visual.sameLayout(box("#ff0000"), box("#0000ff"))).toBe(true)
    expect(Visual.sameLayout(box("#ff0000").pipe(Visual.withOpacity(1)), box("#ff0000"))).toBe(false)
    expect(Visual.sameLayout(box("#ff0000"), Visual.rect({ width: 20, height: 10 }))).toBe(false)
    const stroked = (strokeWidth: number) => Visual.rect({ width: 20, height: 10, stroke: "edge", strokeWidth })
    expect(Visual.sameLayout(stroked(1), stroked(2))).toBe(false)
  })

  it("compares a relation by every field: a distribute's spacing, an align's guide, a surround's options", () => {
    const a = Visual.ref("a")
    const b = Visual.ref("b")
    const pair = (relation: Visual.Relation) =>
      Visual.canvas([box("#ff0000").pipe(Visual.bind(a)), box("#ff0000").pipe(Visual.bind(b))]).pipe(
        Visual.withRelations([relation])
      )
    const spaced = (spacing: number) => pair(Visual.distribute("horizontal", [a, b], { spacing }))
    expect(Visual.sameLayout(spaced(10), spaced(10))).toBe(true)
    expect(Visual.sameLayout(spaced(10), spaced(40))).toBe(false)
    const aligned = (guide: "min" | "max") => pair(Visual.align("top", [a, b], { guide }))
    expect(Visual.sameLayout(aligned("min"), aligned("max"))).toBe(false)
    const framed = (padding: number) => pair(Visual.surround([a, b], { padding }))
    expect(Visual.sameLayout(framed(4), framed(16))).toBe(false)
  })

  it("compares a custom layout's solve and a bulk leaf's encoder by reference, whatever (key, version) says", () => {
    const solve = () => ({ size: { width: 20, height: 10 }, positions: new Map([["x", { x: 0, y: 0 }]]) })
    const custom = (f: typeof solve) =>
      Visual.customLayout({
        key: "k",
        version: 1,
        children: [{ id: "x", visual: box("#f00") }],
        solve: f
      })
    expect(Visual.sameLayout(custom(solve), custom(solve))).toBe(true)
    expect(Visual.sameLayout(custom(solve), custom(() => solve()))).toBe(false)
    const encode = (d: number): Scene.Mark => ({
      _tag: "Rect",
      id: `m${d}`,
      role: "node",
      x: d,
      y: 0,
      width: 4,
      height: 4
    })
    const bulk = (f: (d: number, i: number) => Scene.Mark) =>
      Visual.marks({ key: "k", version: 1, size: { width: 20, height: 4 }, data: [0, 8], encode: f })
    expect(Visual.sameLayout(bulk(encode), bulk(encode))).toBe(true)
    expect(Visual.sameLayout(bulk(encode), bulk((d, i) => encode(d + i)))).toBe(false)
  })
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
