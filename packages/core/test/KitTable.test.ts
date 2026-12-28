/**
 * A `kit/Table` type as a whole: the words it says of a model, the forms and engines it is drawn in, and what its table
 * changes in the drawing. The type is the shop floor of `tables.ts`. A box is its words, 7 a character and 20 a line, with
 * 14 at each side and 10 above and below; two side by side are 24 apart, and the margin is 20.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Table from "@effect-diagram/core/kit/Table"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { isPath, measure, measured } from "./fixtures.ts"
import { attempt, boxOf, look, wordsOf } from "./sheets.ts"
import { draw, type Draws, type Floor, floor, isIn, machines, said, table } from "./tables.ts"

const ONE = { concurrency: 1 } as const
/** An attempt at the drawing of a type, with its engines. */
const given = (type: Diagram.Drawable<Floor>, settings: Layout.Settings = {}, width = 1000): Diagram.DrawAttempt => ({
  ...attempt(width, settings),
  engines: type.engines
})
/** What the first form of a type needs for a model. */
const needOf = (model: Floor, draws?: Draws, settings?: Layout.Settings) => {
  const type = floor(draws)
  return type.forms[0]?.needs?.(model, given(type, settings))
}
const sizeOf = (scene: Scene.Scene, id: string) => {
  const { height, width } = boxOf(scene, `machines/${id}`)
  return [width, height]
}

describe("the words of a table", () => {
  const model: Floor = {
    title: "Plant",
    machines: [{ id: "a", label: "Press" }, { id: "b" }, { label: "Saw" }],
    rooms: [{ id: "r" }, { id: "s" }],
    belts: [{ from: "a", to: "b" }],
    notes: [{ id: "n", text: "mind this" }]
  }
  const rooms = (draws: Partial<Table.Table<Floor>> = {}): Partial<Table.Table<Floor>> => ({
    draws: (m) => ({
      ...table().draws(m),
      rooms: Table.within(["room", "rooms"], m.rooms)
    }),
    ...draws
  })
  const cases: ReadonlyArray<readonly [string, Floor, Draws | undefined, expected: string]> = [
    [
      "count what has words, and name the parts of the first, by label or else by id",
      model,
      undefined,
      "Plant: a floor plan of 3 machines and 1 belt: Press; b; Saw."
    ],
    [
      "name no part with neither a label nor an id",
      { machines: [{ id: "a" }, {}] },
      undefined,
      "A floor plan of 2 machines and 0 belts: a."
    ],
    [
      "say what the rest is in, where the table has words for that",
      model,
      rooms(),
      "Plant: a floor plan of 3 machines and 1 belt in 2 rooms: Press; b; Saw."
    ],
    [
      "say it for one",
      { machines: [{ id: "a" }], rooms: [{ id: "r" }] },
      rooms(),
      "A floor plan of 1 machine and 0 belts in 1 room: a."
    ],
    [
      "do not say it where there is none",
      { machines: [{ id: "a" }] },
      rooms(),
      "A floor plan of 1 machine and 0 belts: a."
    ],
    [
      "name the parts the table says instead",
      model,
      { names: ({ rooms = [] }) => Array.append(rooms, { id: "t", label: "Tower" }) },
      "Plant: a floor plan of 3 machines and 1 belt: r; s; Tower."
    ],
    [
      "say the kind the table makes of the model",
      model,
      { kind: ({ machines = [] }) => `${machines.length}-machine plan` },
      "Plant: a 3-machine plan of 3 machines and 1 belt: Press; b; Saw."
    ],
    ["are the table's own where it has any", model, { describe: ({ title }) => `all of ${title}` }, "all of Plant"]
  ]
  for (const [name, of, draws, expected] of cases) {
    it(name, () => {
      expect(floor(draws).describe?.(of)).toBe(expected)
    })
  }

  it("count and name those a collection says, though it draws them all", () => {
    const type = floor({
      draws: (m) => ({
        ...table().draws(m),
        machines: Table.parts(["machine", "machines"], m.machines, () => ({}), m.machines?.slice(1))
      })
    })
    expect(type.describe?.(model)).toBe("Plant: a floor plan of 2 machines and 1 belt: b; Saw.")
  })

  it("are the kind alone for a model with no collections", () => {
    const type = Table.graph<{ readonly title?: string }>({ name: "blank", kind: "empty page", draws: () => ({}) })
    expect(type.describe?.({ title: "Plan" })).toBe("Plan: an empty page.")
  })

  it.effect("are the drawing's", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ machines: machines("a") })
      expect([scene.type, scene.description]).toEqual(["floor", "A floor plan of 1 machine and 0 belts: a."])
    }))
})

describe("what the forms of a table need", () => {
  const three = { machines: machines("abcdef", "b") }

  it("is the room of its parts side by side, in every form but the last", () => {
    const type = floor()
    const wide = 6 * 7 + 28 + 24 + (7 + 28) + 2 * 20
    const needs = Array.map(type.forms, (f) => f.needs?.(three, given(type)))
    expect(Array.map(needs, (n) => n && [n.width, n.smallestText])).toEqual([
      ...Array.replicate([wide, 14], type.forms.length - 1),
      undefined
    ])
    expect(Array.map(type.forms, (f) => f.name)).toEqual(["tall", "wide", "narrow", "stacked"])
  })

  it("is the room of the title where that is wider", () => {
    expect(needOf({ ...three, title: "a title of twenty three" })?.width).toBe(23 * 10 + 2 * 20)
  })

  it("is what the table says instead, of its measured parts", () => {
    const needs = (model: Floor, p: { readonly nodes: ReadonlyArray<{ readonly w: number }> }) => ({
      width: (model.machines?.length ?? 0) * 1000 + (p.nodes[0]?.w ?? 0),
      smallestText: 9
    })
    const need = needOf(three, { needs })
    expect([need?.width, need?.smallestText]).toEqual([2070, 9])
  })

  const never: ReadonlyArray<readonly [string, Draws]> = [
    ["the table arranges them itself", { arrange: () => ({}) }],
    ["layered is not its first engine", { engines: [Layout.manual, Layout.layered] }]
  ]
  for (const [name, draws] of never) {
    it(`is not asked where ${name}`, () => {
      expect(Array.map(floor(draws).forms, (f) => f.needs)).toEqual(Array.replicate(undefined, 4))
    })
  }

  it("is asked of the table's own forms, all but the last", () => {
    const type = floor({ forms: [{ name: "one" }, { name: "two", tight: false }, { name: "three" }] })
    expect(Array.map(type.forms, (f) => [f.name, f.tight, f.needs === undefined])).toEqual([
      ["one", undefined, false],
      ["two", false, false],
      ["three", undefined, true]
    ])
  })

  it("is what a form of the table's own says, where the table arranges its parts", () => {
    const own = () => ({ width: 500, smallestText: 12 })
    const type = floor({ arrange: () => ({}), forms: [{ name: "one", needs: own }, { name: "two" }] })
    expect(Array.map(type.forms, (f) => f.needs)).toEqual([own, undefined])
  })

  it.effect("is measured once for the form and its drawing", () =>
    Effect.gen(function*() {
      let asked = 0
      const counting: Text.Measure = (run) => {
        asked++
        return measure(run)
      }
      const type = floor()
      const at = { ...given(type), measure: counting }
      const prepared = type.forms[0]?.needs?.(three, at).prepared
      expect(asked).toBeGreaterThan(0)
      asked = 0
      yield* type.drawing(three, { ...at, prepared })
      expect(asked).toBe(0)
    }))

  it.effect("is measured anew for a drawing in another look, or another model", () =>
    Effect.gen(function*() {
      const type = floor()
      const at = given(type)
      const prepared = type.forms[0]?.needs?.(three, at).prepared
      const large = Look.merge(look, { metrics: { type: { body: { size: 28, line: 40, weight: 400 } } } })
      const drawn = (model: Floor, over: Partial<Diagram.DrawAttempt>) => type.drawing(model, { ...at, ...over })
      const other = { machines: machines("abcdefgh", "b") }
      for (const [model, over] of [[three, { look: large }], [other, {}], [three, { width: 300 }]] as const) {
        expect(yield* drawn(model, { ...over, prepared })).toEqual(yield* drawn(model, over))
      }
      expect(yield* drawn(three, { look: large })).not.toEqual(yield* drawn(three, {}))
    }))
})

describe("the engines of a table", () => {
  it("are layered, then manual, unless told", () => {
    expect([floor().engines, floor({ engines: [Layout.grid] }).engines]).toEqual([
      [Layout.layered, Layout.manual],
      [Layout.grid]
    ])
  })

  it.effect("include one the host offers for a model that names it, and it is said where none does", () =>
    Effect.gen(function*() {
      const model = { machines: machines("a", "b") }
      const layout = { engine: "grid" } as const
      const alone = yield* draw(model, {}, { layout })
      expect([alone.scene.engine, Array.map(said(alone), ([code, at]) => [code, at])]).toEqual([
        "layered",
        [["unknown-engine", "/layout/engine"]]
      ])
      const offered = yield* Effect.provide(draw(model, {}, { layout }), Layout.register([Layout.grid]))
      expect([offered.scene.engine, said(offered)]).toEqual(["grid", []])
    }))

  it.effect("place a drawing as its direction runs", () =>
    Effect.gen(function*() {
      const model = { machines: machines("a", "b"), belts: [{ from: "a", to: "b" }] }
      const at = (direction: "TB" | "LR") =>
        Effect.map(draw(model, {}, { layout: { direction } }), ({ scene }) => {
          const a = boxOf(scene, "machines/a")
          const b = boxOf(scene, "machines/b")
          return [b.x >= a.x + a.width, b.y >= a.y + a.height]
        })
      expect(yield* Effect.all([at("LR"), at("TB")], ONE)).toEqual([[true, false], [false, true]])
    }))
})

describe("what a table changes in its drawing", () => {
  const two = { machines: machines("abcdef", "b") }

  it.effect("the places of its parts, where it arranges them", () =>
    Effect.gen(function*() {
      const arrange: Draws["arrange"] = (model, p) => ({
        rules: Array.map(p.nodes, (n, i) => ({
          _tag: "Pin",
          part: n.key,
          x: 200 * i,
          y: 100 * i * (model.machines?.length ?? 0),
          pointer: Layout.OWN
        }))
      })
      const { scene } = yield* draw(two, { arrange, engines: [Layout.manual] })
      const a = boxOf(scene, "machines/abcdef")
      const b = boxOf(scene, "machines/b")
      expect([Geometry.center(b).x - Geometry.center(a).x, b.y - a.y]).toEqual([200, 200])
    }))

  it.effect("the look's measures, by the model", () =>
    Effect.gen(function*() {
      const metrics: Draws["metrics"] = (m, { machines = [] }) => ({
        ...m,
        space: { ...m.space, nodePadding: [machines.length, 5] }
      })
      const { scene } = yield* draw(two, { metrics })
      expect([sizeOf(scene, "abcdef"), sizeOf(scene, "b")]).toEqual([[42 + 10, 20 + 4], [7 + 10, 24]])
    }))

  it.effect("how wide words run, in the forms with labels in notes alone", () =>
    Effect.gen(function*() {
      const model = { machines: [{ id: "a", label: "one two six" }] }
      // Three characters are 21 wide, and a narrow box pads its words 6 at the sides.
      const narrow: Draws["narrow"] = ({ machines = [] }, { width = 0 }) => machines.length * (width === 900 ? 21 : 0)
      const lines = (edgeLabels: "notes" | "inline") =>
        Effect.map(
          draw(model, { narrow }, { layout: { edgeLabels }, width: 900 }),
          ({ scene }) => [wordsOf(scene, "machines/a").lines, sizeOf(scene, "a")]
        )
      expect(yield* Effect.all([lines("notes"), lines("inline")], ONE)).toEqual([
        [["one", "two", "six"], [21 + 12, 80]],
        [["one two six"], [77 + 28, 40]]
      ])
    }))

  // A triangle; and a flag at a line's end.
  const shape = { path: "M0 0L1 0L0.5 1Z" }
  const shapes: ReadonlyArray<readonly [string, Draws["shapes"]]> = [
    ["given", { wedge: shape }],
    ["made of the model", ({ machines = [] }) => (machines.length === 2 ? { wedge: shape } : {})]
  ]
  for (const [name, given] of shapes) {
    it.effect(`the shapes there are, ${name}`, () =>
      Effect.gen(function*() {
        const made = yield* draw(two, { shapes: given, machine: () => ({ shape: "wedge" }) })
        expect([said(made), Array.filter(made.scene.marks, isPath).length]).toEqual([[], 2])
        const without = yield* draw(two, { machine: () => ({ shape: "wedge" }) })
        expect(Array.map(said(without), ([code]) => code)).toEqual(["unknown-shape", "unknown-shape"])
      }))
  }

  it.effect("the ends of lines there are", () =>
    Effect.gen(function*() {
      const model = { ...two, belts: [{ from: "abcdef", to: "b" }] }
      const belt = () => ({ head: "flag" })
      const markers = { flag: { path: "M0 0L1 0.5L0 1Z", size: 9 } }
      const codes = yield* Effect.forEach([{ belt, markers }, { belt }], (draws) =>
        Effect.map(draw(model, draws), (made) => Array.map(said(made), ([code]) => code)), ONE)
      expect(codes).toEqual([[], ["unknown-marker"]])
    }))

  it.effect("what the look's rules see of the model", () =>
    Effect.gen(function*() {
      const last = Look.merge(look, { rules: [Look.rule({ where: { last: { is: true } } }, { fill: "accent" })] })
      const derive = (model: Floor): Floor => ({
        ...model,
        machines: Array.map(model.machines ?? [], (m, i) => ({ ...m, last: i === 1 }))
      })
      const { scene } = yield* draw(two, { derive }, { look: last })
      expect([boxOf(scene, "machines/abcdef").paint?.fill, boxOf(scene, "machines/b").paint?.fill]).toEqual([
        "surface",
        "accent"
      ])
    }))

  it.effect("whether it is handed on as a visual of its parts, which is the same drawing", () =>
    Effect.gen(function*() {
      const model = { ...two, belts: [{ id: "k", from: "abcdef", to: "b" }] }
      const pictures = yield* Effect.forEach(
        [floor({ visual: true }), floor()],
        (type) => type.drawing(model, given(type)),
        ONE
      )
      expect(Array.map(pictures, Visual.isVisual)).toEqual([true, false])
      const [whole, plain] = yield* Effect.all([draw(model, { visual: true }), draw(model)], ONE)
      expect(whole.scene.marks).toEqual(plain.scene.marks)
      // Each part is bound to its key: its leaf is its box, out to whole pixels.
      const { height, width, x, y } = boxOf(whole.scene, "machines/b")
      expect(Option.getOrThrow(whole.prepared.boxOf("machines/b"))).toEqual({
        x: Math.floor(x),
        y: Math.floor(y),
        width: Math.ceil(x + width) - Math.floor(x),
        height: Math.ceil(y + height) - Math.floor(y)
      })
    }))

  it("the styles of its parts, each by its key", () => {
    const type = floor({ machine: ({ id }) => (id === "b" ? { style: { fill: "accent" } } : {}) })
    expect(Array.fromIterable(type.styles?.(two) ?? [])).toEqual([["machines/b", { fill: "accent" }]])
  })
})

describe("a table from another's", () => {
  it.effect("has all of that, but for what it changes", () =>
    Effect.gen(function*() {
      const base = table({ kind: "floor plan", engines: [Layout.grid], notesInside: true })
      const own = Table.graph(base, { name: "yard", kind: "yard plan" })
      expect([own.name, own.describe?.({ machines: machines("a") }), own.engines]).toEqual([
        "yard",
        "A yard plan of 1 machine and 0 belts: a.",
        [Layout.grid]
      ])
      const drawn = yield* Effect.provide(
        Diagram.draw(own, {
          machines: [{ id: "a", parent: "r" }],
          rooms: [{ id: "r" }],
          notes: [{ id: "n", text: "mind", for: "r" }]
        }, { look }),
        measured
      )
      const note = Scene.bounds(Array.filter(drawn.scene.marks, (m) => m.part === "notes/n" && m.role === "node"))
      expect([drawn.scene.type, isIn(note, boxOf(drawn.scene, "rooms/r", "group"))]).toEqual(["yard", true])
    }))
})
