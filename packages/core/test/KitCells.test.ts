/**
 * `kit/Grid`'s cells: where each part of a grid goes, and how large one that fills its cells grows. A part here is its
 * label, 7 a character, with 14 at each side and 10 above and below: `wide(6)` is 70 by 40.
 */
import * as Graph from "@effect-diagram/core/kit/Graph"
import * as Grid from "@effect-diagram/core/kit/Grid"
import * as Layout from "@effect-diagram/layout/Layout"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { attempt } from "./sheets.ts"

const wide = (characters: number) => String.repeat("x", characters)

/** A graph's parts by their label, measured, and its groups by their caption. */
const prepared = (
  parts: Readonly<Record<string, string>>,
  groups: Readonly<Record<string, string | undefined>> = {},
  engine = Layout.manual
) => {
  const spec = (id: string, label: string) => ({ key: id, id, element: { id }, label, shape: "box" })
  return Graph.prepare({
    type: "toy",
    title: undefined,
    nodes: Record.values(Record.map(parts, (label, id) => spec(id, label))),
    edges: [],
    groups: Record.values(Record.map(groups, (label, id) => ({ key: id, id, element: { id }, label })))
  }, { ...attempt(undefined, { engine: engine.name }), engines: [engine] })
}

/** The middle of each part's cells, by its key. */
const middles = ({ rules = [] }: Graph.Arranged) =>
  Record.fromEntries(
    Array.map(Array.filter(rules, Layout.isPin), ({ part, x, y }) => [part, [x, y] as const] as const)
  )
const grown = ({ sizes }: Graph.Arranged) => Record.fromEntries(sizes ?? [])

/** Parts of one column each, that keep their size. */
const plain = (...keys: ReadonlyArray<string>) => Array.map(keys, (key) => Grid.item(key, false, false))

const GAPS = [10, 20] as const

describe("Grid.arrange", () => {
  // 70 by 40, 140 by 40, and 70 by 60 with its two lines.
  const three = prepared({ a: wide(6), b: wide(16), c: `${wide(6)}\n${wide(6)}` })

  it("makes every column as wide as the widest part, and each row as tall as its tallest", () => {
    const at = Grid.arrange(new Map([["", plain("a", "b", "c")]]), new Map([["", 2]]), false, three, GAPS)
    // Two columns of 140 with 10 between, and rows of 40 and 60 with 20 between.
    expect(middles(at)).toEqual({ a: [70, 20], b: [220, 20], c: [70, 90] })
  })

  it("makes each column as wide as its own widest when told to fit", () => {
    const at = Grid.arrange(new Map([["", plain("a", "b", "c")]]), new Map([["", 2]]), false, three, GAPS, "fit")
    expect(middles(at)).toEqual({ a: [35, 20], b: [150, 20], c: [35, 90] })
  })

  it("sets all in one row where no columns are given", () => {
    const at = Grid.arrange(new Map([["", plain("a", "b", "c")]]), new Map(), false, three, GAPS)
    // The row is as tall as the tallest, 60, and each part in the middle of it.
    expect(middles(at)).toEqual({ a: [70, 30], b: [220, 30], c: [370, 30] })
  })

  it("keeps the node spacing between both ways, unless told", () => {
    const at = middles(Grid.arrange(new Map([["", plain("a", "b", "c")]]), new Map([["", 2]]), false, three))
    const gap = three.spacing.node
    expect(at).toEqual({ a: [70, 20], b: [210 + gap, 20], c: [70, 70 + gap] })
  })

  it("grows a part to fill its cells when it is one that does", () => {
    const kids = [Grid.item("a", false, true), Grid.item("b", false, false), Grid.item("c", false, true)]
    const at = Grid.arrange(new Map([["", kids]]), new Map([["", 2]]), false, three, GAPS)
    expect(grown(at)).toEqual({ a: [140, 40], c: [140, 60] })
  })

  it("sets a part across the columns it spans, the gaps between them its own", () => {
    const kids = [Grid.item("b", false, true, 2), ...plain("a", "c")]
    const at = Grid.arrange(new Map([["", kids]]), new Map([["", 2]]), false, three, GAPS)
    // Half of the 140 less the gap is 65, so the columns are 70 wide and the row of two 150.
    expect(middles(at)).toEqual({ b: [75, 20], a: [35, 90], c: [115, 90] })
    expect(grown(at)).toEqual({ b: [150, 40] })
  })

  it("puts a part on the next row where too few columns are left for it", () => {
    const kids = [...plain("a"), Grid.item("b", false, false, 2), ...plain("c")]
    const at = Grid.arrange(new Map([["", kids]]), new Map([["", 2]]), false, three, GAPS)
    // Rows of 40, 40 and 60.
    expect(middles(at)).toEqual({ a: [35, 20], b: [75, 80], c: [35, 150] })
  })

  it("holds a span to the columns there are", () => {
    const over = [Grid.item("b", false, true, 5), ...plain("a", "c")]
    const all = [Grid.item("b", false, true, 2), ...plain("a", "c")]
    const [at, same] = Array.map(
      [over, all],
      (kids) => Grid.arrange(new Map([["", kids]]), new Map([["", 2]]), false, three, GAPS)
    )
    expect(at).toEqual(same)
  })

  it("has one column at least", () => {
    const at = Grid.arrange(new Map([["", plain("a", "b")]]), new Map([["", 0]]), false, three, GAPS)
    expect(middles(at)).toEqual({ a: [70, 20], b: [70, 80] })
  })

  it("leaves a cell empty for a key that is no part", () => {
    const at = Grid.arrange(new Map([["", plain("a", "gone", "b")]]), new Map(), false, three, GAPS)
    expect(middles(at)).toEqual({ a: [70, 20], b: [370, 20] })
  })

  it("does nothing for another engine, which places the parts itself", () => {
    const other = prepared({ a: wide(6) }, {}, Layout.layered)
    expect(Grid.arrange(new Map([["", plain("a")]]), new Map(), false, other, GAPS)).toEqual({})
  })

  it("places nothing where the grid is empty", () => {
    expect(middles(Grid.arrange(new Map(), new Map(), false, three, GAPS))).toEqual({})
  })
})

describe("a grid in a grid", () => {
  // A group's box is 14 round its parts, and a caption takes a line of 20 with 4 round it twice: 28.
  const parts = { a: wide(6), b: wide(6), c: wide(16), d: wide(16) }
  const kids = new Map([
    ["", [Grid.item("g", true, true), ...plain("c", "d")]],
    ["g", plain("a", "b")]
  ])
  const columns = new Map([["", 1], ["g", 2]])

  it("is as large as its own parts and its padding", () => {
    const at = Grid.arrange(kids, columns, false, prepared(parts, { g: undefined }), GAPS)
    // 70 and 70 with 10 between, and 14 at each side: 178 by 68, wider than the 140 of the parts under it.
    expect(middles(at)).toEqual({ a: [49, 34], b: [129, 34], c: [89, 108], d: [89, 168] })
  })

  it("leaves room for its caption over its parts", () => {
    const at = Grid.arrange(kids, columns, false, prepared(parts, { g: "Group" }), GAPS)
    expect(middles(at)).toEqual({ a: [49, 62], b: [129, 62], c: [89, 136], d: [89, 196] })
  })

  it("is as wide as its caption where that is wider", () => {
    // 20 characters and 12 round them are 152, wider than the 150 of its parts: 180 with the padding.
    const at = Grid.arrange(kids, columns, false, prepared(parts, { g: wide(20) }), GAPS)
    expect(middles(at)["c"]).toEqual([90, 136])
  })

  describe("in cells larger than it needs", () => {
    // Two rows of two parts of 70 by 40 need 150 by 100, and 178 by 128 with the padding. The wide part under the grid
    // gives it 196 across, and the tall one beside it 220 down: 18 and 92 too much.
    const four = {
      a: wide(6),
      b: wide(6),
      c: wide(6),
      d: wide(6),
      under: wide(24),
      beside: `${String.repeat("x\n", 9)}x`
    }
    const around = new Map([
      ["", [Grid.item("g", true, true), ...plain("beside", "under")]],
      ["g", [Grid.item("a", false, true), ...plain("b", "c", "d")]]
    ])
    const at = (stretch: boolean) =>
      Grid.arrange(around, new Map([["", 2], ["g", 2]]), stretch, prepared(four, { g: undefined }), GAPS, "fit")

    it("stays at their top left", () => {
      expect(Array.map(["a", "b", "c", "d"], (key) => middles(at(false))[key])).toEqual([
        [49, 34],
        [129, 34],
        [49, 94],
        [129, 94]
      ])
    })

    it("shares what is left evenly among its columns and among its rows when it stretches", () => {
      // 9 more for each column and 46 for each row: 79 by 86.
      expect(Array.map(["a", "b", "c", "d"], (key) => middles(at(true))[key])).toEqual([
        [53.5, 57],
        [142.5, 57],
        [53.5, 163],
        [142.5, 163]
      ])
      expect(grown(at(true))).toEqual({ a: [79, 86] })
    })
  })

  it("is laid out once, though it is said to hold itself", () => {
    const round = new Map([["", [Grid.item("g", true, true)]], ["g", [Grid.item("g", true, true), ...plain("a")]]])
    const at = Grid.arrange(round, new Map([["g", 1]]), false, prepared({ a: wide(6) }, { g: undefined }), GAPS)
    // Inside itself it is an empty row, 20 over the part.
    expect(middles(at)).toEqual({ a: [49, 54] })
  })
})
