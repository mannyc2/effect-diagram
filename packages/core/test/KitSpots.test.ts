/**
 * What `kit/Sheet` has besides its sheet: where a label may go round a box (`round`) and where it does go among others
 * (`dodge`), the box round boxes (`hull`), what is left of a line (`pieces`), neighbours in one section (`runs`), with the
 * sections nobody is in (`unused`), and the two forms of a type that runs across or down (`wideNarrow`).
 */
import * as Sheet from "@effect-diagram/core/kit/Sheet"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { sheet } from "./sheets.ts"

type Box = Sheet.Box

describe("round, a label's spots round a box", () => {
  // From 100 to 160 across, its middle at 130, and from 200 to 240 down, its middle at 220. The label is 30 by 20.
  const box: Box = [100, 200, 60, 40]
  const label = sheet().words("words", "label")
  /** The left and top of each spot, to a thousandth. */
  const spots = (ways?: ReadonlyArray<Sheet.At>) =>
    Array.map(Sheet.round(box, { ...label, width: 30, height: 20 }, 5, ways), ([x, y]) => [
      Number.round(x, 3),
      Number.round(y, 3)
    ])

  it("are 5 under it, over it, right and left of it, then at its corners, seven tenths of the way out", () => {
    // Out to a side is 30 + 5 across and 20 + 5 down; to a corner 24.5 and 17.5.
    expect(spots().slice(0, 8)).toEqual([
      [130 - 15, 245],
      [115, 200 - 5 - 20],
      [165, 220 - 10],
      [100 - 5 - 30, 210],
      [154.5, 237.5],
      [130 - 24.5 - 30, 237.5],
      [154.5, 220 - 17.5 - 20],
      [75.5, 182.5]
    ])
  })

  it("are then the same ways a line and a gap further out", () => {
    // 5 and 20 and 5 out: 30 + 30 across and 20 + 30 down, of which seven tenths are 42 and 35.
    expect(spots().slice(8)).toEqual([
      [115, 270],
      [115, 150],
      [190, 210],
      [40, 210],
      [172, 255],
      [58, 255],
      [172, 165],
      [58, 165]
    ])
  })

  it("are at the corners first where asked, right over left and over before under, then at the sides", () => {
    expect(spots(Sheet.CORNERS_FIRST).slice(0, 8)).toEqual([
      [165, 175],
      [165, 245],
      [65, 175],
      [65, 245],
      [165, 210],
      [65, 210],
      [115, 175],
      [115, 245]
    ])
  })

  it("are as large as the label", () => {
    const sizes = Array.map(Sheet.round(box, { ...label, width: 30, height: 20 }, 5), ([, , w, h]) => `${w} by ${h}`)
    expect(Array.dedupe(sizes)).toEqual(["30 by 20"])
  })
})

describe("dodge, where labels go among others", () => {
  const room: Box = [0, 0, 200, 100]
  /** The spot each label takes, and what it is over there. */
  const placed = (labels: ReadonlyArray<ReadonlyArray<Box>>, others: Parameters<typeof Sheet.dodge>[2] = {}) =>
    Sheet.dodge(labels, room, others)
  const left: Box = [10, 10, 40, 20]
  const right: Box = [110, 10, 40, 20]
  const low: Box = [10, 60, 40, 20]

  it("leaves each at its first spot where nothing is in its way", () => {
    expect(placed([[left, low], [right, low]])).toEqual([[left, 0], [right, 0]])
  })

  it("moves the second of two that meet to its next spot, and the first stays", () => {
    const near: Box = [45, 25, 40, 20]
    expect(placed([[left, low], [near, right]])).toEqual([[left, 0], [right, 0]])
  })

  it("moves none that only touch", () => {
    const beside: Box = [50, 10, 40, 20]
    const under: Box = [10, 30, 40, 20]
    expect(placed([[left, low], [beside, right], [under, right]])).toEqual([[left, 0], [beside, 0], [under, 0]])
  })

  it("moves each spot into the room, but an only one, which stays where it was put", () => {
    const past: Box = [190, -5, 40, 20]
    expect(placed([[past, left]])).toEqual([[[160, 0, 40, 20], 0]])
    expect(placed([[[-30, 95, 40, 20], left]])).toEqual([[[0, 80, 40, 20], 0]])
    expect(placed([[past]])).toEqual([[past, 0]])
  })

  it("measures the room from where it is", () => {
    expect(Sheet.dodge([[[0, 300, 40, 20], left]], [50, 60, 200, 100], {})).toEqual([[[50, 140, 40, 20], 0]])
  })

  const across: Sheet.Box = [0, 15, 200, 15]
  const over = {
    word: [left],
    line: { lines: [across] },
    mark: { marks: [left] }
  }
  it("counts a word as 100, and a line and a mark as 1 each", () => {
    expect(placed([over.word, [left]])[1]).toEqual([left, 100])
    expect(placed([[left]], over.line)).toEqual([[left, 1]])
    expect(placed([[left]], over.mark)).toEqual([[left, 1]])
    expect(placed([over.word, over.word, [left]], { ...over.line, ...over.mark })[2]).toEqual([left, 202])
  })

  it("would rather be over lines and marks than over a word", () => {
    const [, second] = placed([[left], [left, right]], {
      lines: [[100, 12, 200, 12], [100, 20, 200, 20]],
      marks: [right, [120, 0, 10, 100]]
    })
    expect(second).toEqual([right, 4])
  })

  it("takes the spot over the fewest marks, though it is over more of the one", () => {
    // Two marks at the first's corners against one over all of the second.
    const first: Box = [10, 10, 50, 40]
    const second: Box = [110, 10, 50, 40]
    expect(placed([[first, second]], { marks: [[0, 0, 12, 12], [58, 48, 9, 9], second] })).toEqual([[second, 1]])
  })

  it("takes the spot over the least of a mark, where each is over one", () => {
    // 20 of 40 across, then 10 of 40, then 30.
    const marks: ReadonlyArray<Box> = [[30, 0, 20, 50], [140, 0, 30, 50], [10, 55, 30, 45]]
    expect(placed([[left, right, low]], { marks })).toEqual([[right, 1]])
  })

  it("stays at the first of two spots as good as each other", () => {
    expect(placed([[low, left]], { marks: [low, left] })).toEqual([[low, 1]])
  })
})

describe("hull, the least box round boxes", () => {
  it("reaches as far as the furthest on each side", () => {
    // The top is the first's, the left the second's, the right the third's and the bottom the fourth's.
    expect(Sheet.hull([[10, 20, 5, 10], [-4, 30, 9, 8], [3, 25, 20, 4], [5, 40, 2, 30]])).toEqual([-4, 20, 27, 50])
  })

  it("is empty, where the drawing starts, round none", () => {
    expect(Sheet.hull([])).toEqual([0, 0, 0, 0])
  })
})

describe("pieces, what is left of a line once cut", () => {
  type Run = readonly [from: number, to: number]
  const cases: ReadonlyArray<readonly [string, cuts: ReadonlyArray<Run>, ReadonlyArray<Run>]> = [
    ["is all of it with no cuts", [], [[20, 100]]],
    ["is what lies between cuts, in whatever order they come", [[60, 70], [30, 45]], [[20, 30], [45, 60], [70, 100]]],
    ["is without what two cuts have in common", [[30, 50], [40, 65]], [[20, 30], [65, 100]]],
    ["is without a cut inside another", [[30, 80], [40, 50]], [[20, 30], [80, 100]]],
    ["is what is within cuts past its ends", [[0, 35], [90, 120]], [[35, 90]]],
    ["is all of it where the cuts are before and after it", [[0, 10], [110, 120]], [[20, 100]]],
    ["is nothing where a cut is over all of it", [[10, 110]], []],
    ["is nothing past a cut to its very end", [[50, 100], [100, 130]], [[20, 50]]],
    ["is without a piece of half a pixel, and with one a little longer", [[20.5, 50], [50.6, 99.5]], [[50, 50.6]]]
  ]
  for (const [name, cuts, expected] of cases) {
    it(name, () => {
      expect(Sheet.pieces(20, 100, cuts)).toEqual(expected)
    })
  }
})

describe("sections", () => {
  it("run as long as neighbours are in one, a later run of the same by where it starts", () => {
    expect(Sheet.runs(["s", "s", undefined, "s", "t", "t", "t", "s"])).toEqual([
      { section: "s", line: "sections/s", at: [0, 1] },
      { section: "s", line: "sections/s/3", at: [3] },
      { section: "t", line: "sections/t", at: [4, 5, 6] },
      { section: "s", line: "sections/s/7", at: [7] }
    ])
  })

  it("are said to be left out where nobody is in them", () => {
    const sections = [{ id: "s", name: "Sooner" }, { id: "t", name: "Later" }, { id: "u", name: "Never" }]
    const said = Sheet.unused(sections, [{ section: "t" }, {}, { section: "v" }])
    expect(Array.map(said, (p) => [p.code, p.severity, p.at, p.message])).toEqual([
      ["omitted", "warning", "/sections/s", "section Sooner holds nothing, so it is not drawn"],
      ["omitted", "warning", "/sections/u", "section Never holds nothing, so it is not drawn"]
    ])
    expect(Sheet.unused(undefined, [{ section: "t" }])).toEqual([])
  })
})

it("a type that runs across or down is tried across, then down, and neither any tighter", () => {
  const forms = Array.map(Sheet.wideNarrow(), (f) => [f.name, f.settings?.({}, 900), f.tight])
  expect(forms).toEqual([["wide", { direction: "LR" }, false], ["narrow", { direction: "TB" }, false]])
})
