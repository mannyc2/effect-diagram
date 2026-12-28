/**
 * `kit/Sectioned`: where the cards of a timeline or a journey go, the heads of their sections over them (or before them,
 * where they run down), and what is past each card. Every card here is 100 wide, 12 from the next across and 30 down. A
 * head is its name's line, 20, and four of the grid of 4: 36 high.
 */
import { sectioned, widthOf } from "@effect-diagram/core/kit/Sectioned"
import * as Sheet from "@effect-diagram/core/kit/Sheet"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as String from "effect/String"
import { measure } from "./fixtures.ts"
import { attempt, collections, items as model, markOf, sheet, topOf, wordsOf } from "./sheets.ts"

type Sections = ReadonlyArray<{ readonly id: string; readonly name: string }>
type Past = readonly [width: number, height: number]

const card = (id: string, section: string | undefined, height: number, past: Past) => ({
  part: `items/${id}`,
  section,
  height,
  past
})
/** Two cards in `s`, one in `t`, one in none and one more in `s`. The highest card is 52, and the widest past one 80. */
const five = [
  card("a", "s", 40, [60, 25]),
  card("b", "s", 52, [20, 35]),
  card("c", "t", 44, [80, 15]),
  card("d", undefined, 30, [0, 0]),
  card("e", "s", 48, [40, 45])
]
/** Not in the order of the cards. */
const named: Sections = [{ id: "t", name: "Later" }, { id: "s", name: "Sooner" }]

/** The cards laid out, across unless `stacked`. */
const laid = (
  { cards = five, rules = [], sections = named, stacked = false }: {
    readonly cards?: typeof five
    readonly rules?: ReadonlyArray<Layout.Rule>
    readonly sections?: Sections | undefined
    readonly stacked?: boolean
  } = {}
) => {
  const s = sheet(model("a", "b", "c", "d", "e"), { honors: ["Order", "Size", "Gap"], rules })
  const made = sectioned(s, cards, sections, { gap: { x: 12, y: 30 }, stacked, width: 100 })
  return { ...made, scene: s.done() }
}
const parts = Array.map(five, (c) => c.part)
/** A head's box, from where the drawing starts: the scene's margin of 40 is taken off. */
const headOf = (scene: Scene.Scene, id: string): Sheet.Box => {
  const box = Scene.bounds([markOf(scene, `${id}#box`)])
  return [box.x - 40, box.y - 40, box.width, box.height]
}

describe("cards that run across", () => {
  it("stand in one row under their heads, all as wide and as high as the highest", () => {
    const { at, tall } = laid()
    expect(tall).toBe(52)
    expect(Array.map(parts, at)).toEqual([
      [0, 36 + 30, 100, 52],
      [112, 66, 100, 52],
      [224, 66, 100, 52],
      [336, 66, 100, 52],
      [448, 66, 100, 52]
    ])
  })

  it("have what is past each under it, in the middle of it", () => {
    const { at } = laid()
    // 66 and 52 down, and 30 more. A card's middle is 50 from its left.
    expect([at("items/a/past"), at("items/b/past"), at("items/e/past")]).toEqual([
      [50 - 30, 148, 60, 25],
      [112 + 50 - 10, 148, 20, 35],
      [448 + 50 - 20, 148, 40, 45]
    ])
  })

  it("stand further apart where what is past one is wider than it", () => {
    const { at } = laid({ cards: [card("a", "s", 40, [160, 25]), card("b", "s", 40, [20, 35])] })
    // The first is in the middle of 160, and the next 12 from the end of that.
    expect([at("items/a")[0], at("items/b")[0]]).toEqual([30, 160 + 12])
  })

  it.effect("are under a head for each run of a section, from its first card to its last", () =>
    Effect.gen(function*() {
      const scene = yield* laid().scene
      expect(Array.map(["sections/s", "sections/t", "sections/s/4"], (id) => headOf(scene, id))).toEqual([
        [0, 0, 212, 36],
        [224, 0, 100, 36],
        [448, 0, 100, 36]
      ])
      expect(Array.map(scene.marks, (m) => m.part)).toEqual([
        ...Array.replicate("sections/s", 2),
        ...Array.replicate("sections/t", 2),
        ...Array.replicate("sections/s", 2)
      ])
    }))

  it.effect("go where an author's Order has them, and their heads with them", () =>
    Effect.gen(function*() {
      const { at, scene } = laid({ rules: [{ _tag: "Order", targets: ["c", "b", "a"] }] })
      expect(Array.map(parts, (part) => at(part)[0])).toEqual([224, 112, 0, 336, 448])
      const made = yield* scene
      expect([headOf(made, "sections/s"), headOf(made, "sections/t")]).toEqual([[112, 0, 212, 36], [0, 0, 100, 36]])
    }))
})

describe("cards that run down", () => {
  it("stand one under another, the head of each run in a row of its own before them", () => {
    const { at } = laid({ stacked: true })
    const rows = Array.map(["sections/s", ...parts.slice(0, 2), "sections/t", ...parts.slice(2, 4)], (id) => at(id)[1])
    // A head and 30 is 66, a card and 30 is 82.
    expect(rows).toEqual([0, 66, 148, 230, 296, 378])
    expect([at("sections/s/4")[1], at("items/e")]).toEqual([460, [0, 526, 100, 52]])
  })

  it("have what is past each at its right, in the middle of the widest", () => {
    const { at } = laid({ stacked: true })
    // The widest is 80, from 112 to 192.
    expect([at("items/a/past"), at("items/b/past"), at("items/c/past")]).toEqual([
      [152 - 30, 66, 60, 25],
      [152 - 10, 148, 20, 35],
      [112, 296, 80, 15]
    ])
  })

  it.effect("are after heads across the row, what is past them with it", () =>
    Effect.gen(function*() {
      const scene = yield* laid({ stacked: true }).scene
      expect(Array.map(["sections/s", "sections/t", "sections/s/4"], (id) => headOf(scene, id))).toEqual([
        [0, 0, 100 + 12 + 80, 36],
        [0, 230, 192, 36],
        [0, 460, 192, 36]
      ])
    }))
})

describe("the head of a section", () => {
  it.effect("has its name in the middle, in bold, or its id where no section is so named", () =>
    Effect.gen(function*() {
      const scene = yield* laid({ sections: [{ id: "s", name: "Sooner" }] }).scene
      const name = wordsOf(scene, "sections/s")
      expect([name.lines, name.anchor, name.x - 40, name.font.weight]).toEqual([["Sooner"], "middle", 106, 600])
      expect(topOf(name) - 40).toBe(8)
      expect(wordsOf(scene, "sections/t").lines).toEqual(["t"])
    }))

  it.effect("is as high as the highest needs, each name in the middle of its own", () =>
    Effect.gen(function*() {
      // One card leaves 100 less six of the grid: ten characters of 7.
      const long = [{ id: "t", name: "ten chars? eleven" }, { id: "s", name: "Sooner" }]
      const { at, scene } = laid({ sections: long })
      const made = yield* scene
      expect(wordsOf(made, "sections/t").lines).toEqual(["ten chars?", "eleven"])
      expect([headOf(made, "sections/t")[3], headOf(made, "sections/s")[3], at("items/a")[1]]).toEqual([56, 56, 86])
      expect([topOf(wordsOf(made, "sections/t")) - 40, topOf(wordsOf(made, "sections/s")) - 40]).toEqual([8, 18])
    }))

  it.effect("wraps its name in its own room: that of a row, where the cards run down", () =>
    Effect.gen(function*() {
      const long = [{ id: "t", name: "ten chars? eleven" }]
      const scene = yield* laid({ sections: long, stacked: true }).scene
      expect(wordsOf(scene, "sections/t").lines).toEqual(["ten chars? eleven"])
    }))

  it.effect("is outlined in its section's colour, as thick as emphasis", () =>
    Effect.gen(function*() {
      const scene = yield* laid({ sections: [{ id: "t", name: "Later" }] }).scene
      expect([markOf(scene, "sections/t#box").paint, markOf(scene, "sections/s#box").paint]).toEqual([
        { fill: "subtle", stroke: "categorical.0", strokeWidth: 4 },
        { fill: "subtle", stroke: "border", strokeWidth: 4 }
      ])
    }))

  it.effect("is not drawn where the section holds nothing", () =>
    Effect.gen(function*() {
      const scene = yield* laid({ cards: five.slice(2, 4), sections: [...named, { id: "u", name: "Never" }] }).scene
      expect(Array.dedupe(Array.map(scene.marks, (m) => m.part))).toEqual(["sections/t"])
    }))

  it.effect("is not there where there is no card", () =>
    Effect.gen(function*() {
      const { at, scene, tall } = laid({ cards: [], sections: [] })
      expect([tall, at("items/a")]).toEqual([0, [0, 0, 0, 0]])
      expect((yield* scene).marks).toEqual([])
    }))
})

describe("the colour of a card", () => {
  const ten = Array.makeBy(10, (i) => ({ id: `s${i}`, name: `S${i}` }))
  const cases: ReadonlyArray<readonly [string, Sections, section: string | undefined, i: number, string]> = [
    ["is that of its section's place among them", named, "s", 5, "categorical.1"],
    ["is the first for the first section", named, "t", 5, "categorical.0"],
    ["starts again after eight sections", ten, "s9", 3, "categorical.1"],
    ["is the border's in no section, where there are any", named, undefined, 1, "border"],
    ["is the border's in a section that is not among them", named, "u", 1, "border"],
    ["is of its own place where there are no sections", [], undefined, 3, "categorical.3"],
    ["starts again after eight cards", [], undefined, 10, "categorical.2"],
    ["is the border's in a section where there are none", [], "s", 1, "border"]
  ]
  for (const [name, sections, section, i, expected] of cases) {
    it(name, () => {
      expect(laid({ sections }).ink(section, i)).toBe(expected)
    })
  }
})

describe("the width of a card's words", () => {
  // An em is 14: a bold character 7 wide, a caption's 6. The look wraps labels at 14 em, 196.
  const x = (characters: number) => [String.repeat("x", characters)]
  const cases: ReadonlyArray<
    readonly [string, names: ReadonlyArray<string>, small: ReadonlyArray<string>, readonly [number, number], number]
  > = [
    ["is the widest name's", [...x(9), ...x(25), "x"], x(3), [10, 900], 25 * 7],
    ["is the widest caption's, where that is wider", x(25), [...x(30), "x"], [10, 900], 30 * 6],
    ["is the least asked, in em, where all are narrower", x(9), x(9), [10, 900], 140],
    ["is the least asked with no words", [], [], [10, 900], 140],
    ["is at most as wide as labels wrap", x(40), [], [10, 900], 196],
    ["is at most the room", x(25), [], [10, 150], 150],
    ["is six em at least, whatever is asked", x(2), [], [2, 900], 84],
    ["is six em at least, whatever the room", x(25), [], [10, 50], 84]
  ]
  for (const [name, names, small, least, expected] of cases) {
    it(name, () => {
      expect(widthOf(sheet(), names, small, least)).toBe(expected)
    })
  }

  it("is measured as the words are drawn: names bold, captions not", () => {
    // Bold letters twice as wide.
    const bold: Text.Measure = (run) =>
      measure(run.font.weight === 600 ? { ...run, font: { ...run.font, size: 2 * run.font.size } } : run)
    const s = Sheet.sheet("toy", {}, { ...attempt(1000), measure: bold }, { collections })
    expect([widthOf(s, x(11), [], [1, 900]), widthOf(s, [], x(15), [1, 900])]).toEqual([11 * 14, 15 * 6])
  })
})
