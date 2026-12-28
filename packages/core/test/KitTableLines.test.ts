/**
 * The lines of a `kit/Table` type: where each starts and ends, how it is drawn, and what is said of one that cannot be; the
 * line to a part from the one it hangs from; and notes, joined to what they are for. The type is the shop floor of
 * `tables.ts`: belts are its lines.
 */
import type * as Table from "@effect-diagram/core/kit/Table"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { isText } from "./fixtures.ts"
import { boxOf, drawnBy, wordsOf } from "./sheets.ts"
import { type Belt, draw, type Draws, isIn, joined, lineOf, type Machine, machines, partsOf, said } from "./tables.ts"

/** What the marks of a line are of it: `head`, `tail`, and nothing for the line itself. */
const marksOf = (scene: Scene.Scene, id: string) => Array.map(lineOf(scene, id), (m) => String.replace(m.id, id, ""))
const dashOf = (scene: Scene.Scene, id: string) => lineOf(scene, id)[0]?.paint?.dash
/** How far down the page a machine's box begins. */
const topOf = (scene: Scene.Scene, id: string) => boxOf(scene, `machines/${id}`).y

describe("a line of a table", () => {
  it.effect("runs from the part it starts at to the one it ends at, solid, an arrow at its end alone", () =>
    Effect.gen(function*() {
      const { problems, scene } = yield* draw({
        machines: machines("a", "b", "c"),
        belts: [{ id: "k", from: "c", to: "a", label: "scrap" }]
      })
      expect(joined(scene, "belts/k")).toEqual(["machines/c", "machines/a"])
      expect([marksOf(scene, "belts/k"), dashOf(scene, "belts/k")]).toEqual([["", "#head0"], undefined])
      expect(wordsOf(scene, "belts/k").lines).toEqual(["scrap"])
      expect(problems).toEqual([])
    }))

  it.effect("is named by its id, else by its ends, and counted where two have the same", () =>
    Effect.gen(function*() {
      const belts: ReadonlyArray<Belt> = [{ id: "k", from: "a", to: "b" }, { from: "a", to: "b" }, {
        from: "a",
        to: "b"
      }]
      const { scene } = yield* draw({ machines: machines("a", "b"), belts })
      expect(Array.filter(partsOf(scene), (part) => String.startsWith(part, "belts/"))).toEqual([
        "belts/a->b",
        "belts/a->b#2",
        "belts/k"
      ])
    }))

  it.effect("goes between groups as between parts", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({
        machines: [{ id: "a", parent: "r" }, { id: "b", parent: "s" }],
        rooms: [{ id: "r" }, { id: "s" }],
        belts: [{ id: "k", from: "s", to: "r" }]
      })
      expect(joined(scene, "belts/k")).toEqual(["rooms/s", "rooms/r"])
    }))

  it.effect("goes from a part to itself", () =>
    Effect.gen(function*() {
      const made = yield* draw({ machines: machines("a", "b"), belts: [{ id: "k", from: "a", to: "a" }] })
      expect([joined(made.scene, "belts/k"), said(made)]).toEqual([["machines/a", "machines/a"], []])
    }))

  it.effect("is what its entry says before what it is by itself", () =>
    Effect.gen(function*() {
      const belt = ({ from, to }: Belt): Table.Line => ({
        from: to,
        to: from,
        label: "back",
        line: "dotted",
        head: "none",
        tail: "arrow"
      })
      const { scene } = yield* draw({
        machines: machines("a", "b"),
        belts: [{ id: "k", from: "a", to: "b", label: "forth" }]
      }, { belt })
      expect(joined(scene, "belts/k")).toEqual(["machines/b", "machines/a"])
      expect(marksOf(scene, "belts/k")).toEqual(["", "#tail0"])
      expect(dashOf(scene, "belts/k")).toHaveLength(2)
      expect(wordsOf(scene, "belts/k").lines).toEqual(["back"])
    }))
})

describe("a line of a table that cannot be drawn", () => {
  // Of the machines a, b, c, d and e: b and d are inside a, drawn closed, and e is not drawn at all.
  const machine = ({ id }: Machine) => (id === "b" || id === "d" ? "a" : id === "e" ? undefined : {})
  const cases: ReadonlyArray<readonly [string, from: string, to: string, at: string, message: string]> = [
    ["its end, where that is no part", "a", "zebra", "/belts/k/to", "the belt k names zebra, which is no part"],
    ["its start, where that is no part", "zebra", "a", "/belts/k/from", "the belt k names zebra, which is no part"],
    [
      "its start, where neither end is a part",
      "zebra",
      "yak",
      "/belts/k/from",
      "the belt k names zebra, which is no part"
    ],
    ["that an end is not drawn", "a", "e", "/belts/k", "the belt k ends at e, which is not drawn"],
    ["that a start is not drawn", "e", "a", "/belts/k", "the belt k ends at e, which is not drawn"],
    ["that both ends are inside one part", "b", "d", "/belts/k", "the belt k is inside a"],
    ["that it runs from inside a part to that part", "b", "a", "/belts/k", "the belt k is inside a"],
    ["that it runs from a part to inside it", "a", "d", "/belts/k", "the belt k is inside a"]
  ]
  for (const [name, from, to, at, message] of cases) {
    it.effect(`is left out, and says ${name}`, () =>
      Effect.gen(function*() {
        const made = yield* draw({ machines: machines("a", "b", "c", "d", "e"), belts: [{ id: "k", from, to }] }, {
          machine
        })
        // What is said of b and d themselves comes first.
        expect(said(made).slice(2)).toEqual([["omitted", at, message]])
        expect(partsOf(made.scene)).toEqual(["machines/a", "machines/c"])
      }))
  }

  for (const [from, to, ends] of [["b", "c", ["a", "c"]], ["c", "d", ["c", "a"]]] as const) {
    it.effect(`goes to the part drawn closed instead, from ${from} to ${to}`, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw({ machines: machines("a", "b", "c", "d"), belts: [{ id: "k", from, to }] }, {
          machine
        })
        expect(joined(scene, "belts/k")).toEqual(Array.map(ends, (id) => `machines/${id}`))
      }))
  }

  it.effect("names the ends its entry gives, not those of its own", () =>
    Effect.gen(function*() {
      const made = yield* draw({ machines: machines("a", "b"), belts: [{ from: "a", to: "b" }] }, {
        belt: () => ({ from: "yak" })
      })
      expect(said(made)).toEqual([["omitted", "/belts/a->b/from", "the belt a->b names yak, which is no part"]])
    }))
})

describe("how many ranks a line of a table spans", () => {
  /** How far apart two machines with a line of this length are down the page, and what is said. */
  const spans = (length: number | undefined) =>
    Effect.map(
      draw({ machines: machines("a", "b"), belts: [{ id: "k", from: "a", to: "b", ...(length && { length }) }] }),
      (made) => ({ far: topOf(made.scene, "b") - topOf(made.scene, "a"), said: said(made) })
    )

  it.effect("is one unless told, and moves its ends apart where it is more", () =>
    Effect.gen(function*() {
      const [none, one, two] = yield* Effect.all([spans(undefined), spans(1), spans(2)], { concurrency: 1 })
      expect([none.far, two.far > one.far]).toEqual([one.far, true])
      expect([one.said, two.said]).toEqual([[], []])
    }))

  it.effect("is sixteen at most, and says so past that", () =>
    Effect.gen(function*() {
      const [most, over] = yield* Effect.all([spans(16), spans(17)], { concurrency: 1 })
      expect([over.far, most.said]).toEqual([most.far, []])
      expect(over.said).toEqual([["unhonored", "/belts/k/length", "the belt k spans 16 ranks, not 17"]])
    }))

  it.effect("is one at least, and says so under that", () =>
    Effect.gen(function*() {
      const [least, under] = yield* Effect.all([spans(1), spans(-3)], { concurrency: 1 })
      expect(under.far).toBe(least.far)
      expect(under.said).toEqual([["unhonored", "/belts/k/length", "the belt k spans 1 ranks, not -3"]])
    }))
})

describe("a part of a table that hangs from another", () => {
  const hung = (under: string | undefined) =>
    draw({ machines: machines("a", "b") }, { machine: ({ id }) => (id === "b" ? { under } : {}) })

  it.effect("has a line to it with nothing at its ends, which is drawn as its own", () =>
    Effect.gen(function*() {
      const { scene } = yield* hung("a")
      expect(joined(scene, "lines/b")).toEqual(["machines/a", "machines/b"])
      expect([marksOf(scene, "lines/b"), dashOf(scene, "lines/b")]).toEqual([[""], undefined])
      expect(partsOf(scene)).toEqual(["machines/a", "machines/b"])
    }))

  for (const [name, under] of [["none", undefined], ["itself", "b"], ["what is no part", "zebra"]] as const) {
    it.effect(`has no line where that is ${name}`, () =>
      Effect.gen(function*() {
        const made = yield* hung(under)
        expect([lineOf(made.scene, "lines/b"), said(made)]).toEqual([[], []])
        expect(partsOf(made.scene)).toEqual(["machines/a", "machines/b"])
      }))
  }
})

describe("a note of a table", () => {
  const rooms = [{ id: "r" }]
  const model = { machines: [{ id: "a", parent: "r" }, { id: "b" }], rooms }

  it.effect("is a part of its own, a dotted line from it to what it is for", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ ...model, notes: [{ id: "n", text: "mind the gap", for: "b" }] })
      expect(joined(scene, "notes/n#for")).toEqual(["notes/n", "machines/b"])
      expect([marksOf(scene, "notes/n#for"), dashOf(scene, "notes/n#for")?.length]).toEqual([[""], 2])
      expect(Array.map(lineOf(scene, "notes/n#for"), (m) => m.part)).toEqual(["notes/n"])
      expect(Array.map(Array.filter(drawnBy(scene, "notes/n", "label"), isText), (m) => m.lines)).toEqual([
        ["mind the gap"]
      ])
    }))

  it.effect("has no line where it is for nothing, or for what is no part", () =>
    Effect.gen(function*() {
      const made = yield* draw({ ...model, notes: [{ id: "n", text: "one" }, { id: "o", text: "two", for: "zebra" }] })
      expect(Array.map(["notes/n#for", "notes/o#for"], (id) => lineOf(made.scene, id))).toEqual([[], []])
      expect([wordsOf(made.scene, "notes/n").lines, wordsOf(made.scene, "notes/o").lines]).toEqual([["one"], ["two"]])
      expect(said(made)).toEqual([])
    }))

  it.effect("leads to the part drawn closed that what it is for is inside", () =>
    Effect.gen(function*() {
      const { scene } = yield* draw({ machines: machines("a", "b"), notes: [{ id: "n", text: "one", for: "b" }] }, {
        machine: ({ id }) => (id === "b" ? "a" : {})
      })
      expect(joined(scene, "notes/n#for")).toEqual(["notes/n", "machines/a"])
    }))

  const places: ReadonlyArray<readonly [string, Draws, target: string, boolean]> = [
    ["outside the group it is for", {}, "r", false],
    ["inside it where the type draws notes so", { notesInside: true }, "r", true],
    ["outside for a part that is no group, though the type draws notes inside", { notesInside: true }, "b", false]
  ]
  for (const [name, draws, target, expected] of places) {
    it.effect(`stands ${name}`, () =>
      Effect.gen(function*() {
        const { scene } = yield* draw({ ...model, notes: [{ id: "n", text: "one", for: target }] }, draws)
        const note = Scene.bounds(drawnBy(scene, "notes/n", "node"))
        expect(isIn(note, boxOf(scene, "rooms/r", "group"))).toBe(expected)
      }))
  }
})
