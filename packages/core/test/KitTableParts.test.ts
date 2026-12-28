/**
 * The parts of a `kit/Table` type: what each is named and drawn as, the box it is in, what is said of one that is left
 * out, and the room round them by the look's density. The type is the shop floor of `tables.ts`: machines are its parts,
 * rooms the boxes round them.
 */
import type * as Table from "@effect-diagram/core/kit/Table"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { isEllipse, isText } from "./fixtures.ts"
import { boxOf, drawnBy, look } from "./sheets.ts"
import { draw, type Draws, type Floor, isIn, joined, type Machine, machines, partsOf, said } from "./tables.ts"

const OWN = "https://example.test/own"

/** The words of a part, in lines: none when it has none. */
const words = (scene: Scene.Scene, part: string) => {
  const texts = Array.filter(drawnBy(scene, part, "label"), isText)
  return Array.flatMap(texts, (m) => m.lines)
}
/** What a machine is drawn as: `b` as told, any other as it is. */
const only = (drawn: Table.Drawn | string | undefined) => ({ id }: Machine) => (id === "b" ? drawn : {})
/** Which of these machines are within a room's box. */
const inside = (scene: Scene.Scene, room: string, ids: ReadonlyArray<string>) =>
  Array.filter(ids, (id) => isIn(boxOf(scene, `machines/${id}`), boxOf(scene, room, "group")))

describe("a part of a table", () => {
  it.effect("is a box round its label, or its id, named by its collection and id", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({ machines: [{ id: "press", label: "Big press" }, { id: "saw" }] })
      expect(partsOf(scene)).toEqual(["machines/press", "machines/saw"])
      expect([words(scene, "machines/press"), words(scene, "machines/saw")]).toEqual([["Big press"], ["saw"]])
      expect(problems).toEqual([])
    }))

  it.effect("is named by its place in the collection where it has no id", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ machines: [{ id: "a" }, { label: "Second" }, {}] })
      expect(partsOf(scene)).toEqual(["machines/#1", "machines/#2", "machines/a"])
      expect([words(scene, "machines/#1"), words(scene, "machines/#2")]).toEqual([["Second"], ["#2"]])
    }))

  it.effect("opens its own link", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ machines: [{ id: "a", link: "https://example.test/a" }, { id: "b" }] })
      expect([boxOf(scene, "machines/a").link, boxOf(scene, "machines/b").link]).toEqual([
        "https://example.test/a",
        undefined
      ])
    }))

  it.effect("is what its entry says before what it is by itself", () =>
    Effect.gen(function*() {
      const machine = only({ label: "Mixer", shape: "circle", link: OWN })
      const { scene } = yield* draw({ machines: [{ id: "b", label: "B", link: "https://example.test/b" }] }, {
        machine
      })
      expect(Array.map(Array.filter(drawnBy(scene, "machines/b", "node"), isEllipse), (m) => m.link)).toEqual([OWN])
      expect(words(scene, "machines/b")).toEqual(["Mixer"])
    }))

  it.effect("has no words where its entry takes them away", () =>
    Effect.gen(function*() {
      const model = { machines: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }
      const { scene } = yield* draw(model, { machine: only({ label: undefined }) })
      expect([words(scene, "machines/a"), words(scene, "machines/b")]).toEqual([["A"], []])
    }))

  it.effect("is painted as its entry says, the look's rules over that", () =>
    Effect.gen(function*() {
      const ruled = Look.merge(look, { rules: [Look.rule({ ids: ["b"] }, { fill: "muted" })] })
      const machine = ({ id }: Machine) => (id === "c" ? {} : { style: { fill: "accent", stroke: "strong" } })
      const { scene } = yield* draw({ machines: machines("a", "b", "c") }, { machine }, { look: ruled })
      const paints = Array.map(["a", "b", "c"], (id) => boxOf(scene, `machines/${id}`).paint)
      expect(Array.map(paints, (p) => [p?.fill, p?.stroke])).toEqual([
        ["accent", "strong"],
        ["muted", "strong"],
        ["surface", "border"]
      ])
    }))
})

describe("the box a part of a table is in", () => {
  const four = [{ id: "a", parent: "r" }, { id: "b", parent: "r" }, { id: "c", parent: "s" }, { id: "d" }]
  const ids = Array.map(four, (m) => m.id)

  it.effect("is that of the group it names, and none where it names none", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ machines: four, rooms: [{ id: "s", label: "Store" }, { id: "r" }] })
      expect([inside(scene, "rooms/r", ids), inside(scene, "rooms/s", ids)]).toEqual([["a", "b"], ["c"]])
      expect([words(scene, "rooms/s"), words(scene, "rooms/r")]).toEqual([["Store"], ["r"]])
    }))

  it.effect("is the one its entry says before the one it names", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ machines: four, rooms: [{ id: "r" }, { id: "s" }] }, {
        machine: only({ in: "s" })
      })
      expect([inside(scene, "rooms/r", ids), inside(scene, "rooms/s", ids)]).toEqual([["a"], ["b", "c"]])
    }))

  it.effect("is none where what it names is no group, or not there", () =>
    Effect.gen(function*() {
      const model = { machines: [{ id: "a", parent: "b" }, { id: "b", parent: "nowhere" }], rooms: [{ id: "r" }] }
      const { scene } = yield* draw({ ...model, machines: [...model.machines, { id: "c", parent: "r" }] })
      expect(inside(scene, "rooms/r", ["a", "b", "c"])).toEqual(["c"])
      expect(isIn(boxOf(scene, "machines/a"), boxOf(scene, "machines/b"))).toBe(false)
    }))

  it.effect("is any part's that says it holds others, with no words where it takes them away", () =>
    Effect.gen(function*() {
      const model = { machines: [{ id: "a", parent: "b" }, { id: "b", label: "Line" }, { id: "c" }] }
      const [named, bare] = yield* Effect.all([
        draw(model, { machine: only({ holds: true }) }),
        draw(model, { machine: only({ holds: true, label: undefined }) })
      ], { concurrency: 1 })
      expect(inside(named.scene, "machines/b", ["a", "c"])).toEqual(["a"])
      expect([words(named.scene, "machines/b"), words(bare.scene, "machines/b")]).toEqual([["Line"], []])
      expect(inside(bare.scene, "machines/b", ["a", "c"])).toEqual(["a"])
    }))

  const nested: ReadonlyArray<readonly [string, NonNullable<Floor["rooms"]>, outer: string, inner: string]> = [
    ["is in the box of the group it names, a group's too", [{ id: "s", parent: "r" }, { id: "r" }], "r", "s"],
    [
      "is in none for the first of two groups in each other, and in it for the second",
      [{ id: "s", parent: "r" }, { id: "r", parent: "s" }],
      "s",
      "r"
    ]
  ]
  for (const [name, rooms, outer, inner] of nested) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw({ machines: [{ id: "a", parent: "r" }, { id: "b", parent: "s" }], rooms })
        const out = boxOf(scene, `rooms/${outer}`, "group")
        const into = boxOf(scene, `rooms/${inner}`, "group")
        expect([isIn(into, out), isIn(out, into)]).toEqual([true, false])
      }))
  }

  it.effect("is the group's of that id, though a part before it has the same", () =>
    Effect.gen(function*() {
      const model = { machines: [{ id: "x" }, { id: "a", parent: "x" }], rooms: [{ id: "x" }] }
      const { scene } = yield* draw({ ...model, belts: [{ id: "k", from: "a", to: "x" }] })
      expect(inside(scene, "rooms/x", ["a", "x"])).toEqual(["a"])
      // A line goes to the first part of the id.
      expect(joined(scene, "belts/k")).toEqual(["machines/a", "machines/x"])
    }))
})

describe("a part of a table that is left out", () => {
  const cases: ReadonlyArray<readonly [string, Draws["machine"], ReadonlyArray<ReadonlyArray<string>>, boolean]> = [
    ["with nothing said, where its entry gives nothing", only(undefined), [], false],
    ["with its entry's reason", only({ undrawn: "it is out of order" }), [
      ["omitted", "/machines/b", "it is out of order"]
    ], false],
    ["with the part it is hidden in, where its entry gives that", only("a"), [
      ["omitted", "/machines/b", "b is inside a, drawn closed; it is not drawn"]
    ], false],
    ["not at all, but for the field its entry omits", only({ omits: ["photo", "photos are not drawn"] }), [
      ["omitted", "/machines/b/photo", "photos are not drawn"]
    ], true]
  ]
  for (const [name, machine, expected, drawn] of cases) {
    it.effect(`is so ${name}`, () =>
      Effect.gen(function*() {
        const made = yield* draw({ machines: machines("a", "b", "c") }, { machine })
        expect(said(made)).toEqual(expected)
        expect(partsOf(made.scene)).toEqual([...(drawn ? ["machines/a", "machines/b"] : ["machines/a"]), "machines/c"])
      }))
  }

  it.effect("says where it is by its place, with no id", () =>
    Effect.gen(function*() {
      const machine = ({ id }: Machine) => (id === undefined ? { undrawn: "it has no id" } : {})
      const made = yield* draw({ machines: [{ id: "a" }, { label: "Second" }] }, { machine })
      expect(said(made)).toEqual([["omitted", "/machines/#1", "it has no id"]])
    }))

  // A Nudge of `a` and of one other: a name the model has is no slip, though nothing of it is drawn.
  const names: ReadonlyArray<readonly [string, string, ReadonlyArray<string>]> = [
    ["its id", "b", []],
    ["its name", "machines/b", []],
    ["a left out line's id", "k", []],
    ["a left out line's name", "belts/k", []],
    ["another that is no part's", "zebra", ["dangling-ref"]]
  ]
  for (const [name, target, expected] of names) {
    it.effect(`may still be named by a layout rule: ${name}`, () =>
      Effect.gen(function*() {
        const model = { machines: machines("a", "b"), belts: [{ id: "k", from: "a", to: "b" }] }
        const rules = [{ _tag: "Nudge", targets: ["a", target], dx: 1 }] as const
        const { problems } = yield* draw(model, { machine: only(undefined) }, { layout: { rules } })
        expect(Array.flatMap(problems, (p) => (p.at === "/belts/k" ? [] : [p.code]))).toEqual(expected)
      }))
  }
})

/** One machine over two, the two in a room. Each name is ten letters, 70 wide and 20 high. */
const floor: Floor = {
  machines: [{ id: "first-one-" }, { id: "second-one", parent: "hall" }, { id: "third-one-", parent: "hall" }],
  rooms: [{ id: "hall" }],
  belts: [{ from: "first-one-", to: "second-one" }, { from: "first-one-", to: "third-one-" }]
}
const loose: Floor = { ...floor, rooms: [], machines: Array.map(floor.machines ?? [], ({ id = "" }) => ({ id })) }

const drawnIn = (model: Floor, metrics: Look.Override["metrics"], spacing = {}, width?: number) =>
  Effect.map(
    draw(model, {}, { look: Look.merge(look, { metrics }), layout: { direction: "TB", spacing }, width }),
    ({ scene }) => scene
  )
/** The first machine, and how far the two under it are from each other and from it. */
const measuredIn = (scene: Scene.Scene) => {
  const first = boxOf(scene, "machines/first-one-")
  const second = boxOf(scene, "machines/second-one")
  const third = boxOf(scene, "machines/third-one-")
  return {
    size: [first.width, first.height],
    gap: third.x - second.x - second.width,
    rank: second.y - first.y - first.height
  }
}

describe("a look's density", () => {
  type Density = Look.Metrics["density"]
  const cases: ReadonlyArray<readonly [Density, size: readonly [number, number], gap: number, rank: number]> = [
    // A machine's words with 14 and 10 on each side, 24 to the next and 48 to the one under.
    ["regular", [70 + 28, 20 + 20], 24, 48],
    // 10.5 and 7.5 round up.
    ["compact", [70 + 22, 20 + 16], 18, 36],
    // 18.2, 13, 31.2 and 62.4.
    ["airy", [70 + 36, 20 + 26], 31, 62]
  ]
  for (const [density, size, gap, rank] of cases) {
    it.effect(`sets the room round words and between machines, where it is ${density}`, () =>
      Effect.gen(function*() {
        expect(measuredIn(yield* drawnIn(loose, { density }))).toEqual({ size, gap, rank })
      }))
  }

  // The look of `sheets.ts` has a grid of 4, 20 in a group, and margins of 40 wide and 10 narrow.
  const spaces: ReadonlyArray<readonly [Density, Look.Metrics["space"], node: number, rank: number]> = [
    ["compact", { grid: 3, nodePadding: [8, 11], groupPadding: 15, margin: { wide: 30, narrow: 8 } }, 18, 36],
    ["airy", { grid: 5, nodePadding: [13, 18], groupPadding: 26, margin: { wide: 52, narrow: 13 } }, 31, 62]
  ]
  for (const [density, space, node, rank] of spaces) {
    it.effect(`draws as a look with each of its spaces so, where it is ${density}`, () =>
      Effect.gen(function*() {
        for (const width of [undefined, 300]) {
          expect(yield* drawnIn(floor, { density }, {}, width)).toEqual(
            yield* drawnIn(floor, { space }, { node, rank }, width)
          )
        }
      }))
  }

  it.effect("leaves the room a layout asks for as it is", () =>
    Effect.gen(function*() {
      const { gap, rank } = measuredIn(yield* drawnIn(loose, { density: "compact" }, { node: 30, rank: 60 }))
      expect([gap, rank]).toEqual([30, 60])
    }))
})
