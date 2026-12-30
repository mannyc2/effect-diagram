/**
 * `DragTarget.make` and `DragTarget.generate` under a pointer: where a part let go somewhere lands, on the drawing of
 * `parts.ts`, whose places are counted by hand. A pointer pressed in the middle of a part has the middle of each place
 * it may go to as its target, so the border of two places is half way between those middles. And what a target says of a
 * choice: the model it leaves, the key its part has then, two choices as one.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTarget from "@effect-diagram/core/DragTarget"
import * as Part from "@effect-diagram/doc/Part"
import * as Drag from "@effect-diagram/drag/Drag"
import * as Manner from "@effect-diagram/motion/Manner"
import * as Script from "@effect-diagram/motion/Script"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import { describe, expect, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { measured } from "./fixtures.ts"
import { AT, middle, type Model, Parts, partsWith, picture, type Way } from "./parts.ts"

const ref = (key: string): Part.Ref => Option.getOrThrow(Part.fromKey(key))
const at = (x: number, y: number): Scene.Point => ({ x, y })

/** What a drag of `key` along `path` lands, every drawing behind it done. */
const dragged = (
  model: Model,
  key: string,
  path: ReadonlyArray<Scene.Point>,
  { drawn = {}, type = Parts, way }: {
    readonly drawn?: Partial<Scene.Scene>
    readonly type?: typeof Parts
    readonly way?: Way | undefined
  } = {}
) =>
  Effect.map(
    Stream.runCollect(Drag.play(DragTarget.make(type), model, { ...picture(model, way), ...drawn }, key, path)),
    (previews) => Option.getOrUndefined(Option.flatMap(Array.last(Array.fromIterable(previews)), (p) => p.choice))
  )
const lands = (...args: Parameters<typeof dragged>) => Effect.map(dragged(...args), (c) => c?.label ?? "back")

/** The type with no step put into another: its steps' places alone. */
const flat = (way: Way = "down") =>
  partsWith({ placeless: (_, part, c) => part.collection === "steps" && c.gesture === "into" }, way)
const steps: Model = { steps: [{ id: "one" }, { id: "two", size: 30 }, { id: "three", size: 50 }] }

layer(measured)("a part let go", (it) => {
  /**
   * The steps stand from 10 on, 10 apart: one 10 to 30, two 40 to 70, three 80 to 130. With `one` before three, two
   * stands at 10 to 40 and one at 50 to 70, its middle at 60; after three, at 110 to 130, its middle at 120. So the
   * border is at 90. In the way of the list, from 0 at its start; 600 is the other end.
   */
  const ways: ReadonlyArray<readonly [Way, (along: number) => Scene.Point]> = [
    ["down", (v) => at(50, v)],
    ["right", (v) => at(v, 52)]
  ]
  for (const [way, point] of ways) {
    it.effect(`among steps that go ${way} lands in the nearest place, either side of the border`, () =>
      Effect.gen(function*() {
        const drop = (key: string, ...along: ReadonlyArray<number>) =>
          lands(steps, key, Array.map(along, point), { way, type: flat(way) })
        expect(yield* drop("steps/one", 20, 89)).toBe("Put one before three")
        expect(yield* drop("steps/one", 20, 91)).toBe("Put one after three")
        expect(yield* drop("steps/one", 20, 23)).toBe("back")
        // Three goes before one (its middle at 35, from 105; first looked for at the list's start, so by way of it) or
        // before two (at 65). The place it is in holds it until
        // the other is 8 px nearer, so past the border at 50 by 4.
        expect(yield* drop("steps/three", 105, 5, 35, 53)).toBe("Put three before one")
        expect(yield* drop("steps/three", 105, 5, 35, 55)).toBe("Put three before two")
        // Pressed 8 past its middle, it is held 8 past each place's.
        expect(yield* drop("steps/three", 113, 13, 43, 61)).toBe("Put three before one")
        expect(yield* drop("steps/three", 113, 13, 43, 63)).toBe("Put three before two")
      }))
  }

  it.effect("far from every place goes back, and nearer takes the nearest", () =>
    Effect.gen(function*() {
      // One's last place has its middle at 50, 120; far is more than 48 px from it.
      expect(yield* lands(steps, "steps/one", [at(50, 20), at(50, 120), at(50, 167)], { type: flat() })).toBe(
        "Put one after three"
      )
      expect(yield* lands(steps, "steps/one", [at(50, 20), at(50, 120), at(50, 169)], { type: flat() })).toBe("back")
    }))

  it.effect("is far by the feel in effect", () =>
    Effect.gen(function*() {
      const drop = lands(steps, "steps/one", [at(50, 20), at(50, 120), at(50, 169)], { type: flat() })
      expect(yield* drop.pipe(Effect.provide(Drag.layerFeel({ farPx: Units.ScreenPx.set(60) })))).toBe(
        "Put one after three"
      )
    }))

  it.effect("over a group lands in it, wherever over it, and outside it does not", () =>
    Effect.gen(function*() {
      const model: Model = { nodes: [{ id: "d" }], groups: [{ id: "g" }, { id: "h" }] }
      const drop = (x: number, y: number) => lands(model, "nodes/d", [middle(AT.d), at(x, y)])
      // g is 500 to 620 by 200 to 290, h 700 to 780 by 200 to 260.
      expect(yield* drop(505, 285)).toBe("Move d into g")
      expect(yield* drop(615, 205)).toBe("Move d into g")
      expect(yield* drop(775, 255)).toBe("Move d into h")
      expect(yield* drop(430, 350)).toBe("back")
    }))

  it.effect("over a group inside another lands in the inner, and beside that in the outer", () =>
    Effect.gen(function*() {
      const model: Model = { nodes: [{ id: "d" }], groups: [{ id: "g" }, { id: "k", parent: "g" }] }
      const drop = (x: number, y: number) => lands(model, "nodes/d", [middle(AT.d), at(x, y)])
      // k is 520 to 590 by 215 to 251.
      expect(yield* drop(523, 218)).toBe("Move d into k")
      expect(yield* drop(610, 280)).toBe("Move d into g")
    }))

  it.effect("out of its group, or in one round its own, lands by where that draws it, not over all of the group", () =>
    Effect.gen(function*() {
      const model: Model = {
        nodes: [{ id: "u", group: "k" }],
        groups: [{ id: "g" }, { id: "k", parent: "g" }]
      }
      // u stands in the middle of k, at 555, 233; in g it is in g's, 560, 245, and out of both at its own, 555, 287.
      const drop = (x: number, y: number) => lands(model, "nodes/u", [at(555, 233), at(x, y)])
      expect(yield* drop(557, 235)).toBe("back")
      expect(yield* drop(540, 222)).toBe("back")
      expect(yield* drop(562, 255)).toBe("Move u into g")
      expect(yield* drop(556, 285)).toBe("Move u out of k")
    }))

  it.effect("by a line's end lands on the nearest part, from whichever side the line starts", () =>
    Effect.gen(function*() {
      // Middles: a 220, 35, b 330, 35, c 225, 130, d 415, 130. Between a and c the border is 82.5 in the middle.
      const model: Model = {
        nodes: Array.map(["a", "b", "c", "d"], (id) => ({ id })),
        lines: [{ id: "l", from: "b", to: "a" }]
      }
      const from = [at(330, 35), at(415, 128)]
      expect(yield* lands(model, "lines/l", from)).toBe("Connect l from d")
      expect(yield* lands(model, "lines/l", [at(220, 35), at(226, 131)])).toBe("Connect l to c")
      // Pressed off its middle, it is the nearer end that is held.
      expect(yield* lands(model, "lines/l", [at(280, 35), at(365, 128)])).toBe("Connect l from d")
      expect(yield* lands(model, "lines/l", [at(270, 35), at(275, 129)])).toBe("Connect l to c")
    }))

  it.effect("by a line's body moves it in its order; within 12 px of an end, by that end", () =>
    Effect.gen(function*() {
      const model: Model = {
        nodes: [{ id: "a" }, { id: "b" }, { id: "e" }],
        steps: [{ id: "m", from: "a", to: "b" }, { id: "n", from: "a", to: "b" }, { id: "o", from: "b", to: "a" }]
      }
      // m runs from 220 to 330 at 20; after o it is at 80. The middle of e is at 442, 25.
      expect(yield* lands(model, "steps/m", [at(275, 20), at(275, 79)], { type: flat() })).toBe("Put m after o")
      expect(yield* lands(model, "steps/m", [at(233, 20), at(233, 79)], { type: flat() })).toBe("Put m after o")
      expect(yield* lands(model, "steps/m", [at(319, 20), at(431, 21)])).toBe("Connect m to e")
    }))

  it.effect("anywhere on a free engine's drawing is a pin there, to a tenth", () =>
    Effect.gen(function*() {
      const model: Model = { nodes: [{ id: "a" }, { id: "b" }] }
      const drop = (to: Scene.Point, points: Scene.Scene["points"] = {}) =>
        Effect.map(dragged(model, "nodes/a", [at(215, 30), to], { drawn: { engine: "manual", points } }), (c) =>
          c?.layout)
      // Pressed 5 left of and 5 above its middle.
      expect(yield* drop(at(95.14, 210.46))).toEqual([{ _tag: "Pin", part: "a", x: 100.1, y: 215.5 }])
      // It stays whole: 40 by 30, so no nearer to the edges than 20 and 15.
      expect(yield* drop(at(2, 210))).toEqual([{ _tag: "Pin", part: "a", x: 20, y: 215 }])
      expect(yield* drop(at(95, 1))).toEqual([{ _tag: "Pin", part: "a", x: 100, y: 15 }])
    }))

  it.effect("by a bar's top is as tall as the pointer says, and no taller than a hundred times all the bars", () =>
    Effect.gen(function*() {
      // A bar stands on 600, 20 wide from 300; p is 24 tall, and is held by the middle of its top edge.
      const model: Model = { bars: [{ id: "p", value: 24 }, { id: "q", value: 10 }] }
      const drop = (y: number) => Effect.map(dragged(model, "bars/p", [at(310, 576), at(310, y)]), (c) => c?.patch)
      expect(yield* drop(550)).toEqual([{ op: "replace", path: "/bars/p/value", value: 50 }])
      expect(yield* drop(563.332)).toEqual([{ op: "replace", path: "/bars/p/value", value: 36.67 }])
      expect(yield* drop(576)).toBeUndefined()
    }))

  it.effect("on a spot goes along both its scales at once", () =>
    Effect.gen(function*() {
      // A unit is 10 px right along x and 5 px up along y: 30 right and 20 up is 3 and 4 more.
      const model: Model = { spots: [{ id: "s", x: 2, y: 7 }] }
      const from = at(520, 465)
      expect((yield* dragged(model, "spots/s", [from, at(from.x + 30, from.y - 20)]))?.label).toBe("Set s to 5, 11")
    }))
})

/** The parts a rule names one by one. */
const namesIn = (u: unknown) => (Array.isArray(u) ? Array.filter(u, Predicate.isString) : [])

/** Nodes where an order puts them: `at` gives each its middle, from its place in the order. */
const ordered = (at: (place: number, ranked: boolean) => Scene.Point) =>
  partsWith({
    drawing: (model) =>
      Effect.sync(() => {
        const rules = model.layout?.rules ?? []
        const order = Array.flatMap(rules, (r) => ("targets" in r && !("rank" in r) ? namesIn(r.targets) : []))
        const ranked = Array.some(rules, (r) => "rank" in r)
        const scene = picture(model)
        const marks = Array.map(scene.marks, (m) => {
          const id = Array.findFirst(["a", "b", "c", "d"] as const, (id) => m.part === `nodes/${id}`)
          return Option.match(Option.filter(id, (id) => order.includes(id)), {
            onNone: () => m,
            onSome: (id) => {
              const place = order.indexOf(id)
              const { height, width } = AT[id]
              const c = at(place, ranked)
              return "width" in m ? { ...m, x: c.x - width / 2, y: c.y - height / 2 } : m
            }
          })
        })
        return { ...scene, marks }
      })
  })

layer(measured)("a node let go on a drawing with an order", (it) => {
  const model: Model = { nodes: Array.map(["a", "b", "c", "d"], (id) => ({ id })) }

  it.effect("goes to the place in its row or a later one that is nearest", () =>
    Effect.gen(function*() {
      // Each row is drawn from 230 on, 100 apart. A place at a row's start is first looked for 12 px and half the node
      // before the first there: b's at 158, which 200 is within 48 of, and at 472 after d, the last.
      const type = ordered((place, ranked) => at(230 + 100 * place, ranked ? 130 : 35))
      const drop = (x: number, y: number) =>
        lands(model, "nodes/b", [middle(AT.b), at(x, y)], { type, drawn: { engine: "layered" } })
      expect(yield* drop(200, 35)).toBe("Move b before a")
      expect(yield* drop(200, 128)).toBe("Move b to the rank of c, before c")
      expect(yield* drop(455, 131)).toBe("Move b to the rank of c, after d")
    }))

  it.effect("goes by columns where the layout runs right", () =>
    Effect.gen(function*() {
      // a in b's column stands at 330, 35; it is first looked for 12 px and half its height above b, at 330, -7.
      const type = ordered((place) => at(330, 35 + 60 * place))
      const right: Model = { ...model, layout: { direction: "LR" } }
      expect(yield* lands(right, "nodes/a", [middle(AT.a), at(330, 10)], { type, drawn: { engine: "layered" } }))
        .toBe("Move a to the rank of b, before b")
    }))

  it.effect("goes to the cell of a grid it is let go in", () =>
    Effect.gen(function*() {
      const cells = [middle(AT.a), middle(AT.b), middle(AT.c), middle(AT.d)]
      const type = ordered((place) => cells[place] ?? at(0, 0))
      const drop = (to: Scene.Point) => lands(model, "nodes/a", [middle(AT.a), to], { type, drawn: { engine: "grid" } })
      expect(yield* drop(at(326, 38))).toBe("Move a before c")
      expect(yield* drop(at(221, 126))).toBe("Move a before d")
      expect(yield* drop(at(411, 133))).toBe("Move a after d")
    }))
})

layer(measured)("a value of a type's own", (it) => {
  const target = (axes: ReadonlyArray<DragTarget.ValueAxis>, options?: Parameters<typeof DragTarget.valueSpec>[2]) =>
    DragTarget.valueSpec<Model>(
      axes,
      (shown) => `Set it to ${Array.join(Array.map(shown, (v) => `${v}`), " and ")}`,
      options
    )
  const axis = { path: "/bars/p/value", value: 24, step: 5 }
  const nudges = (...args: Parameters<typeof target>) => Array.map(Drag.reach(target(...args)), (c) => c.key)

  it.effect.each<readonly [string, Parameters<typeof target>, ReadonlyArray<string>]>([
    ["a step each way", [[axis]], ["value:19", "value:29"]],
    ["not past either end", [[{ ...axis, min: 20, max: 28 }]], []],
    ["as far as an end that is a step off", [[{ ...axis, min: 19, max: 29 }]], ["value:19", "value:29"]],
    ["each number on its own", [[axis, { ...axis, value: 1, step: 2, min: 0 }]], [
      "value:19,1",
      "value:29,1",
      "value:24,3"
    ]],
    ["by whole units of what a drop rounds to", [[{ ...axis, step: 2.6 }], { precision: 1 }], ["value:21", "value:27"]],
    ["by one of those at least", [[{ ...axis, step: 0.2 }], { precision: 1 }], ["value:23", "value:25"]],
    ["by hundredths where nothing says how fine", [[{ ...axis, step: 0.004 }]], ["value:23.99", "value:24.01"]]
  ])("is nudged by the keys %s", ([, args, keys]) => Effect.sync(() => expect(nudges(...args)).toEqual(keys)))

  it.effect("is shown rounded and drawn as it is, and dropped rounded: each number at its path", () =>
    Effect.sync(() => {
      const value = target([{ ...axis, value: 1.2345 }, { path: "/cap", value: 7, step: 1 }], { precision: 10 })
      const choice = (v: number): Diagram.Choice => ({
        key: "value:6.2,7",
        gesture: "value",
        label: "Set it to 6.2 and 7",
        patch: [{ op: "replace", path: "/bars/p/value", value: v }, { op: "replace", path: "/cap", value: 7 }],
        layout: []
      })
      // A step of 5 on from 1.2345; a step back is below 0, which the Schema refuses.
      expect(Drag.reach(value)[1]).toEqual(choice(6.2345))
      const model: Model = { cap: 7, bars: [{ id: "p", value: 1.2345 }] }
      expect(DragTarget.moves(Parts, model, picture(model), ref("bars/p"), { drag: () => value })[0]).toEqual(
        choice(6.2)
      )
      const [fine] = Drag.reach(target([{ ...axis, value: 1.23456, step: 0.5 }], { fine: 1000 }))
      expect(fine?.patch).toEqual([{ op: "replace", path: "/bars/p/value", value: 0.735 }])
    }))

  it.effect("stops at each end of its range however far the pointer goes", () =>
    Effect.gen(function*() {
      const type = partsWith({
        drag: (generated) => generated.valueSpec([{ ...axis, min: 20, max: 60 }], ([v]) => `To ${v}`)
      })
      const model: Model = { bars: [{ id: "p", value: 24 }] }
      const drop = (y: number) => lands(model, "bars/p", [at(310, 576), at(310, y)], { type })
      expect(yield* drop(550)).toBe("To 50")
      expect(yield* drop(500)).toBe("To 60")
      expect(yield* drop(590)).toBe("To 20")
      expect(yield* drop(576)).toBe("back")
    }))
})

layer(measured)("a target", (it) => {
  const target = DragTarget.make(Parts)
  const set = (path: string, value: number, more: Partial<Diagram.Choice> = {}): Diagram.Choice => ({
    key: "k",
    gesture: "value",
    label: "",
    patch: [{ op: "replace", path, value }],
    layout: [],
    ...more
  })

  it.effect("takes a value up to a hundred times all of its collection's at that field, or a hundred where they are less than 1", () =>
    Effect.sync(() => {
      const model: Model = {
        bars: [{ id: "p", value: 2 }, { id: "q", value: 3 }],
        spots: [{ id: "s", x: -4, y: 1 }, { id: "t", x: 2 }],
        rows: [{ name: "R", values: [0.2, 9] }, { name: "S", values: [0.3] }],
        steps: [{ id: "a", size: 1 }]
      }
      const takes = (choice: Diagram.Choice) => Option.isSome(target.apply(model, choice))
      const both = (path: string, most: number) => [takes(set(path, most)), takes(set(path, most + 0.01))]
      expect(both("/bars/p/value", 500)).toEqual([true, false])
      expect(both("/spots/s/x", 600)).toEqual([true, false])
      expect(both("/spots/s/y", 100)).toEqual([true, false])
      expect(both("/rows/R/values/0", 100)).toEqual([true, false])
      // Fields no value names, and a choice that is no value's, are the type's own business.
      expect(both("/rows/R/values/1", 1e6)).toEqual([true, true])
      expect(both("/steps/a/size", 1e6)).toEqual([true, true])
      expect(takes(set("/bars/p/value", 1e6, { gesture: "custom" }))).toBe(true)
    }))

  it.effect("refuses what the Schema does, and what no longer applies", () =>
    Effect.sync(() => {
      const model: Model = { bars: [{ id: "p", value: 2 }] }
      expect(target.apply(model, set("/bars/p/value", 7))).toEqual(Option.some({ bars: [{ id: "p", value: 7 }] }))
      expect(target.apply(model, set("/bars/p/value", -1))).toEqual(Option.none())
      expect(target.apply({}, set("/bars/p/value", 7))).toEqual(Option.none())
    }))

  it.effect("has two choices as one: both edits in turn, the later's words", () =>
    Effect.sync(() => {
      const rule = { _tag: "Pin", part: "a", x: 1, y: 2 } as const
      const a = set("/cap", 1, { key: "a", label: "A", layout: [rule] })
      const b = set("/cap", 2, { key: "b", label: "B", gesture: "end" })
      const both = target.chain?.(a, b)
      expect(both).toEqual({ key: "a>b", gesture: "end", label: "B", patch: [...a.patch, ...b.patch], layout: [] })
      expect([target.keyOf?.(a), target.labelOf?.(a)]).toEqual(["a", "A"])
    }))

  it.effect("draws a state as the type does, at the width the drag's scene was given, unless told another", () =>
    Effect.gen(function*() {
      const widths: Array<number | undefined> = []
      const type = partsWith({ drawing: (model, { width }) => Effect.sync(() => (widths.push(width), picture(model))) })
      const model: Model = { nodes: [{ id: "a" }] }
      const from = picture(model)
      const given = { ...from, fit: { ...from.fit, given: 1234 } }
      const scene = yield* DragTarget.make(type).render(model, given)
      expect(scene.marks).toEqual(from.marks)
      yield* type.pipe(DragTarget.make({ width: 1500 }), (t) => t.render(model, given))
      expect(Array.dedupe(widths)).toEqual([1234, 1500])
    }))

  /** A choice of any edits, and the key a part has once they are made. */
  const heldBy = (model: Model, key: string, ...patch: Diagram.Choice["patch"]) =>
    target.heldAfter?.(
      key,
      { key: "", gesture: "custom", label: "", patch, layout: [] },
      { _tag: "Body", u: 0, v: 0 },
      model
    )

  it.effect("knows a part by the key it has after a choice, wherever its edits put it", () =>
    Effect.sync(() => {
      const model: Model = {
        nodes: Array.map(["a", "b", "c"], (id) => ({ id })),
        lines: [{ from: "a", to: "b" }, { from: "c", to: "b" }, { id: "l", from: "a", to: "c" }],
        steps: [{ name: "S" }, { name: "T" }, { name: "U" }]
      }
      const twice: Model = { lines: [{ from: "a", to: "b", label: "one" }, { from: "a", to: "b", label: "two" }] }
      const cases: ReadonlyArray<readonly [string, string | undefined, string]> = [
        [
          "an end moved",
          heldBy(model, "lines/a->b", { op: "replace", path: "/lines/a->b/to", value: "a" }),
          "lines/a->a"
        ],
        [
          "an end moved onto another line's: the second",
          heldBy(model, "lines/c->b", { op: "replace", path: "/lines/c->b/from", value: "a" }),
          "lines/a->b#2"
        ],
        [
          "both ends, one after the other",
          heldBy(model, "lines/a->b", { op: "replace", path: "/lines/a->b/to", value: "c" }, {
            op: "replace",
            path: "/lines/a->c/from",
            value: "b"
          }),
          "lines/b->c"
        ],
        ["one with an id", heldBy(model, "lines/l", { op: "replace", path: "/lines/l/to", value: "b" }), "lines/l"],
        [
          "another line's end",
          heldBy(model, "lines/c->b", { op: "replace", path: "/lines/a->b/to", value: "a" }),
          "lines/c->b"
        ],
        [
          "put past another with its ends",
          heldBy(twice, "lines/a->b", { op: "remove", path: "/lines/0" }, {
            op: "add",
            path: "/lines/1",
            value: { from: "a", to: "b", label: "one" }
          }),
          "lines/a->b#2"
        ],
        [
          "one before it that loses its id for the same ends",
          heldBy(twice, "lines/a->b", { op: "add", path: "/lines/0", value: { id: "z", from: "a", to: "b" } }, {
            op: "remove",
            path: "/lines/z/id"
          }),
          "lines/a->b#2"
        ],
        [
          "taken out and put at the end",
          heldBy(model, "steps/#0", { op: "remove", path: "/steps/0" }, {
            op: "add",
            path: "/steps/-",
            value: { name: "S" }
          }),
          "steps/#2"
        ],
        [
          "taken out and put between",
          heldBy(model, "steps/#0", { op: "remove", path: "/steps/##0" }, {
            op: "add",
            path: "/steps/1",
            value: { name: "S" }
          }),
          "steps/#1"
        ],
        [
          "another put before it",
          heldBy(model, "steps/#1", { op: "add", path: "/steps/0", value: { name: "R" } }),
          "steps/#2"
        ],
        [
          "another put before it once it was back",
          heldBy(model, "steps/#1", { op: "remove", path: "/steps/1" }, {
            op: "add",
            path: "/steps/0",
            value: { name: "T" }
          }, { op: "add", path: "/steps/0", value: { name: "R" } }),
          "steps/#1"
        ],
        ["another taken out", heldBy(model, "steps/#2", { op: "remove", path: "/steps/0" }), "steps/#1"],
        [
          "replaced whole",
          heldBy(model, "steps/#1", { op: "replace", path: "/steps/1", value: { id: "n" } }),
          "steps/n"
        ],
        ["named by an edit", heldBy(model, "steps/#1", { op: "add", path: "/steps/1/id", value: "n" }), "steps/n"],
        ["taken out for good", heldBy(model, "steps/#1", { op: "remove", path: "/steps/1" }), "steps/#1"],
        ["another collection's edit", heldBy(model, "steps/#1", { op: "remove", path: "/lines/0" }), "steps/#1"],
        [
          "a list written whole",
          heldBy(model, "lines/a->b", { op: "replace", path: "/lines", value: [{ from: "b", to: "b" }] }),
          "lines/a->b"
        ],
        [
          "a place past the list",
          heldBy(model, "steps/#1", { op: "add", path: "/steps/0", value: {} }, { op: "remove", path: "/steps/9" }),
          "steps/#1"
        ]
      ]
      for (const [name, got, key] of cases) expect(got, name).toBe(key)
    }))
})

layer(measured)("a type that moves by a manner", (it) => {
  /** A number, which mixes, and words, which don't. A field that may be left out does not mix either. */
  const Dot = Schema.Struct({ x: Schema.Finite, name: Schema.String })
  const still = Diagram.make(Dot, {
    name: "dot",
    drawing: () => Effect.succeed(picture({})),
    guide: { use: "A dot.", avoid: "Anything else.", example: { x: 0, name: "O" } }
  })
  const moving = still.pipe(
    Diagram.moving({ facts: Script.Fact, manner: Manner.blend<typeof Dot.Type>({ length: 300 }) })
  )
  const dot = (x: number, name: string) => ({ x, name })
  const { join } = DragTarget.generate(moving, dot(1, "One"), picture({}), ref("nodes/a"))
  const from = dot(1, "One")
  /** The blend's edits, applied; its key and words. */
  const joined = (...weighted: ReadonlyArray<readonly [typeof Dot.Type, number]>) => {
    const choice = join?.(from, weighted)
    const next = choice && Option.getOrThrow(DragTarget.make(moving).apply(from, choice))
    return [choice?.key, choice?.label, next?.x, next?.name]
  }

  it.effect("blends states by their weights: a number is their mean, words are the heaviest's", () =>
    Effect.sync(() => {
      // 0.2 of 10, 0.5 of 20 and 0.3 of 40 are 2 + 10 + 12.
      expect(joined([dot(10, "A"), 0.2], [dot(20, "B"), 0.5], [dot(40, "C"), 0.3])).toEqual([
        "join:0.2+0.5+0.3",
        "Blend 20%, 50%, 30%",
        24,
        "B"
      ])
      // Of two as heavy the first; the shares are shown as whole hundredths.
      expect(joined([dot(10, "A"), 0], [dot(20, "B"), 0])).toEqual(["join:0+0", "Blend 0%, 0%", 10, "A"])
      expect(joined([dot(12, "A"), 1 / 3], [dot(12, "B"), 2 / 3])).toEqual([
        "join:0.3333+0.6667",
        "Blend 33%, 67%",
        12,
        "B"
      ])
      expect(joined()).toEqual(["join:", "Blend ", 1, "One"])
    }))

  it.effect("plays a change of state as that, over its time; a type with none has neither", () =>
    Effect.gen(function*() {
      const played = yield* DragTarget.make(moving).move?.(from, dot(21, "Two")) ?? Effect.die("no move")
      expect(Duration.toMillis(played.duration)).toBe(300)
      expect(yield* played.at(0)).toEqual(from)
      expect(yield* played.at(played.duration)).toEqual(dot(21, "Two"))
      const half = (yield* played.at(150)).x
      expect(half).toBeGreaterThan(1)
      expect(half).toBeLessThan(21)
      expect(DragTarget.make(still).move).toBeUndefined()
      expect(DragTarget.generate(still, from, picture({}), ref("nodes/a")).join).toBeUndefined()
    }))
})

describe("what a part's drags are", () => {
  layer(measured)((it) => {
    const model: Model = {
      nodes: [{ id: "a" }, { id: "b" }],
      groups: [{ id: "g" }],
      lines: [{ from: "a", to: "b" }],
      steps: [{ id: "s" }, { id: "t" }],
      bars: [{ id: "p", value: 5 }]
    }
    const GESTURES = ["into", "order", "move", "value", "end"] as const
    const having = (key: string, grab?: Drag.Grab, engine = "") => {
      const press = grab && { at: at(0, 0), grab }
      const generated = DragTarget.generate(Parts, model, { ...picture(model), engine }, ref(key), press)
      return Array.filter(GESTURES, (g) => generated[g] !== undefined)
    }

    it.effect("one for each gesture it has, and none it has not", () =>
      Effect.sync(() => {
        expect(having("nodes/a")).toEqual(["into"])
        expect(having("nodes/a", undefined, "layered")).toEqual(["into", "move"])
        expect(having("nodes/a", undefined, "manual")).toEqual(["into", "move"])
        expect(having("steps/s")).toEqual(["into", "order"])
        expect(having("bars/p")).toEqual(["value"])
        expect(having("lines/a->b")).toEqual([])
        expect(having("lines/a->b", { _tag: "End", end: "to" })).toEqual(["end"])
        expect(having("nodes/none")).toEqual([])
      }))

    it.effect("told the press by which the type's own are chosen: the point, and the end or place it holds", () =>
      Effect.sync(() => {
        const told: Array<Drag.Press> = []
        const type = partsWith({ drag: (generated, _, __, press) => (told.push(press), generated.all) })
        const { specAt } = DragTarget.make(type)
        const scene = picture(model)
        // a is 40 by 30 from 200, 20: 210, 26 is a quarter across and a fifth down.
        specAt(model, scene, "nodes/a", at(210, 26))
        specAt(model, scene, "lines/a->b", at(320, 36))
        expect(told).toEqual([
          { at: at(210, 26), grab: { _tag: "Body", u: 0.25, v: 0.2 } },
          { at: at(320, 36), grab: { _tag: "End", end: "to" } }
        ])
        expect(Drag.reach(specAt(model, scene, "no key", at(0, 0)))).toEqual([])
      }))

    it.effect("a free engine's pin is solved for the point that is held", () =>
      Effect.gen(function*() {
        const press = { at: at(210, 26), grab: { _tag: "Body", u: 0.25, v: 0.2 } } as const
        const scene = { ...picture(model), engine: "manual", points: { origin: at(7, 3) } }
        const { move } = Parts.pipe(DragTarget.generate(model, scene, ref("nodes/a"), press))
        // Held 10 left of and 9 above its middle: at 300, 200 its middle is at 310, 209, 303 and 206 from the origin.
        const [x, y] = yield* Drag.solve(move ?? Drag.closest<Model, Diagram.Choice>([]), at(300, 200))
        expect(x).toBeCloseTo(303, 1)
        expect(y).toBeCloseTo(206, 1)
      }))
  })
})
