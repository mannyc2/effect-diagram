/**
 * The ids a visual's marks and groups are drawn with (`Visual`'s naming): a mark numbered under the nearest id above
 * it, no id drawn twice.
 */
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { isPath } from "./fixtures.ts"
import { draw } from "./visuals.ts"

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
    }).pipe(Effect.provide(Text.layerBuiltin)))
})

describe("the id a mark is drawn under", () => {
  const leaf = Visual.rect({ width: 5, height: 5 })
  const named = (id: string) => leaf.pipe(Visual.withId(id))
  const mark = (id: string): Scene.Mark => ({ _tag: "Rect", id, role: "node", x: 0, y: 0, width: 1, height: 1 })
  const scene = (id: string, group?: string): Visual.Visual =>
    Visual.fromScene({
      ...Scene.empty(5, 5),
      marks: [group === undefined ? mark(id) : { ...mark(id), group }],
      groups: group === undefined ? [] : [{ id: group }]
    })
  const own = Visual.customLayout({
    key: "k",
    version: 1,
    children: [{ id: "x", visual: leaf }],
    solve: () => ({
      size: { width: 9, height: 9 },
      positions: new Map([["x", { x: 0, y: 0 }]]),
      routes: new Map([["r", [{ x: 0, y: 0 }, { x: 9, y: 0 }]]])
    })
  })
  const bulk = Visual.marks({ key: "k", version: 1, size: { width: 5, height: 5 }, data: ["d"], encode: mark })
  const a = Visual.ref("a")
  const cases: ReadonlyArray<readonly [string, Visual.Visual, ReadonlyArray<string>]> = [
    // The first would be numbered v.0 under the root.
    ["a number gives way to an id given after it", Visual.row([leaf, named("v.0")]), ["v.0#2", "v.0"]],
    ["an id given again skips one that is given", Visual.row([named("a"), named("a"), named("a#2")]), [
      "a",
      "a#3",
      "a#2"
    ]],
    ["an id given a third time is the third", Visual.row([named("a"), named("a"), named("a")]), ["a", "a#2", "a#3"]],
    ["a scene's one mark, brought in twice", Visual.row([scene("m"), scene("m")]), ["m", "m#2"]],
    // The row is v.0 under the relations, with its frame or without.
    [
      "a frame, drawn first, takes no number from what it frames",
      Visual.row([leaf.pipe(Visual.bind(a)), leaf]).pipe(Visual.withRelations([Visual.surround([a])])),
      ["surround(a)", "a", "v.0.1"]
    ],
    ["a route of a layout of one's own, under that layout", own.pipe(Visual.withId("k")), ["k.0/r", "k.1"]],
    ["a datum's mark under a prefix", Visual.qualify(bulk, "p"), ["p.d"]]
  ]
  for (const [name, visual, ids] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        expect(Array.map((yield* draw(visual)).marks, (m) => m.id)).toEqual(ids)
      }))
  }

  it.effect("stays a scene's own though its group's is taken", () =>
    Effect.gen(function*() {
      const { groups = [], marks } = yield* draw(Visual.row([scene("m", "g"), scene("n", "g")]))
      expect(Array.map(marks, (m) => [m.id, m.group])).toEqual([["m", "g"], ["n", "g#2"]])
      expect(Array.map(groups, (g) => g.id)).toEqual(["g", "g#2"])
    }))
})

describe("Visual: what a scene brought in is drawn with", () => {
  it.effect("keeps what a scene's groups do to its marks where it is laid: their maps, clips and the points they turn about", () =>
    Effect.gen(function*() {
      const mark = (id: string, x: number, y: number, width: number, height: number, group?: string): Scene.Rect => ({
        _tag: "Rect",
        id,
        part: id,
        role: "node",
        x,
        y,
        width,
        height,
        ...(group !== undefined && { group })
      })
      const clip: Scene.ClipShape = { _tag: "Rect", x: 0, y: 0, width: 8, height: 8 }
      const arm: Scene.Group = { id: "arm", parent: "large", pose: { rotate: 90, origin: { x: 4, y: 4 } } }
      const scene: Scene.Scene = {
        ...Scene.empty(100, 60),
        groups: [{ id: "large", transform: [2, 0, 0, 2, 0, 0], clip }, arm],
        marks: [mark("body", 0, 0, 10, 10, "large"), mark("hand", 4, 4, 3, 1, "arm"), mark("loose", 50, 10, 10, 10)]
      }
      // After a box 20 px wide and a gap of 8: all of it 28 px to the right.
      const row = yield* sync(Visual.row([Visual.rect({ width: 20, height: 10 }), Visual.fromScene(scene)], { gap: 8 }))
      expect(row.groups).toEqual([{ id: "large", transform: [2, 0, 0, 2, 28, 0], clip }, arm])
      // The hand turned about 4, 4 is 1 by 3 from 3, 4 there, and all in the group twice as large.
      expect(Array.map(["body", "hand", "loose"], (part) => Scene.boundsOf(row, [part]))).toEqual([
        { x: 28, y: 0, width: 20, height: 20 },
        { x: 34, y: 8, width: 2, height: 6 },
        { x: 78, y: 10, width: 10, height: 10 }
      ])
    }))

  it.effect("brings the colours a scene names itself, and paints those the look names as the look does", () =>
    Effect.gen(function*() {
      const mark: Scene.Rect = { _tag: "Rect", id: "m", role: "node", x: 0, y: 0, width: 10, height: 10 }
      const scene: Scene.Scene = {
        ...Scene.empty(10, 10),
        palette: { mine: { light: "#ff0000" }, text: { light: "#00ff00" } },
        marks: [{ ...mark, paint: { fill: "mine", stroke: "text" } }]
      }
      const { text } = Scene.repaint(Scene.empty(1, 1), Look.standard).palette
      const beside = yield* sync(
        Visual.row([Visual.fromScene(scene), Visual.rect({ width: 5, height: 5 })], { gap: 8 })
      )
      expect(beside.palette).toMatchObject({ mine: { light: "#ff0000" }, text })
      // Behind a whole scene, whose own colours the drawing keeps.
      const host: Scene.Scene = { ...Scene.empty(10, 10), palette: { text: { light: "#0000ff" } } }
      expect((yield* sync(Visual.withBackdrop(Visual.fromScene(host), Visual.fromScene(scene)))).palette)
        .toEqual({ mine: { light: "#ff0000" }, text: { light: "#0000ff" } })
    }))

  it.effect("brings a scene's gradients and effects, one another scene names alike apart, and one they share once", () =>
    Effect.gen(function*() {
      const fading = (color: string): Scene.FillDef => ({
        _tag: "LinearGradient",
        angle: 90,
        stops: [{ offset: 0, color }, { offset: 1, color: "#ffffff" }]
      })
      const soft = (radius: number): Scene.EffectDef => ({ _tag: "Blur", radius })
      const square: Scene.Rect = { _tag: "Rect", id: "m", role: "node", x: 0, y: 0, width: 10, height: 10, group: "g" }
      const letter: Scene.Text = {
        _tag: "Text",
        id: "t",
        role: "label",
        x: 0,
        y: 9,
        lines: ["a"],
        widths: [5],
        pieces: [[{ text: "a", width: 5, span: 0, fill: "paint-0" }]],
        font: { family: "Geist ED", size: 9 },
        anchor: "start"
      }
      /** A square and a letter in a gradient of the name a pen gives its first. */
      const drawn = (color: string, radius: number): Scene.Scene => ({
        ...Scene.empty(10, 10),
        groups: [{ id: "g", effect: "soft" }],
        marks: [{ ...square, paint: { fill: "paint-0", stroke: "paint-0", effect: ["soft"] } }, letter],
        defs: { fills: { "paint-0": fading(color) }, effects: { soft: soft(radius) } }
      })
      const red = Visual.fromScene(drawn("#ff0000", 1))
      const blue = Visual.fromScene(drawn("#0000ff", 2))
      const { defs, groups = [], marks } = yield* sync(Visual.row([red, blue, red], { gap: 8 }))
      const both = {
        fills: { "paint-0": fading("#ff0000"), "paint-0#2": fading("#0000ff") },
        effects: { soft: soft(1), "soft#2": soft(2) }
      }
      expect(defs).toEqual(both)
      expect(Array.map(groups, (g) => g.effect)).toEqual(["soft", "soft#2", "soft"])
      const inks = Array.map(
        marks,
        (m) => Scene.isText(m) ? m.pieces?.[0]?.[0]?.fill : [m.paint?.fill, m.paint?.stroke, m.paint?.effect]
      )
      const inked = (again: string) => [[`paint-0${again}`, `paint-0${again}`, [`soft${again}`]], `paint-0${again}`]
      expect(inks).toEqual([...inked(""), ...inked("#2"), ...inked("")])
      // One of the look's own name is the look's in every scene.
      const lifted = (radius: number) =>
        Visual.fromScene({
          ...Scene.empty(10, 10),
          marks: [{ ...square, paint: { effect: "shadow-md" } }],
          defs: { effects: { "shadow-md": soft(radius) } }
        })
      const shadows = yield* sync(Visual.row([lifted(1), lifted(2)], { gap: 8 }))
      expect(Array.map(shadows.marks, (m) => m.paint?.effect)).toEqual(["shadow-md", "shadow-md"])
      expect(shadows.defs?.effects?.["shadow-md"]).toEqual(Look.standard.defs?.effects?.["shadow-md"])
      // Behind a whole scene, whose own fields the drawing keeps.
      expect((yield* sync(Visual.withBackdrop(blue, red))).defs).toEqual(both)
    }))
})
