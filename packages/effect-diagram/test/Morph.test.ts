/**
 * A text mixed by `Morph.between` (`effect-diagram/Morph`): a mix is continuous. Two texts whose words or face differ
 * are both drawn, laid in the box their boxes mix to, their opacities crossing; the one drawn most keeps the id, the
 * other is `id~1`. The same words in the same face at another anchor or size are one text, its drawn box mixed, so it
 * slides and grows and is drawn once (an anchor that lays two lines out otherwise crossfades too). Either end is that
 * end's text exactly.
 *
 * Every box is Scene's (`Scene.bounds`), worked by hand: as wide as the widest line, placed by the anchor (start at x,
 * middle about it, end at it), from 0.95 of the size above the first baseline, 1.2 of the size tall for one line and
 * 1.25 of it more for each further line. A mixed box is the weighted mean of the two.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Morph from "effect-diagram/Morph"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"

/** A number to a millionth, so a box worked by hand compares with one summed in floating point. */
const r = Number.round(6)

const text = (id: string, more: Partial<Scene.Text>): Scene.Text => ({
  _tag: "Text",
  id,
  role: "label",
  part: `nodes/${id}`,
  x: 10,
  y: 20,
  lines: [],
  widths: [],
  font: { family: "sans-serif", size: 10 },
  anchor: "start",
  ...more
})
const scene = (mark: Scene.Text) => Scene.overlay(Scene.empty(200, 100), [mark])

/** Each text a blend draws, in drawing order: its id, words, opacity and box (x, y, width, height). */
const drawn = (s: Scene.Scene) =>
  Array.map(s.marks, (m) => {
    const b = Scene.bounds([m])
    return [m.id, m._tag === "Text" ? m.lines : [], r(m.paint?.opacity ?? 1), [r(b.x), r(b.y), r(b.width), r(b.height)]]
  })

/** Each text a blend draws: its id, anchor, x and part. */
const placed = (s: Scene.Scene) =>
  Array.map(s.marks, (m) => [m.id, m._tag === "Text" ? m.anchor : undefined, m._tag === "Text" ? r(m.x) : NaN, m.part])

describe("Morph.between, a text", () => {
  // "Draft", 30 wide, into "Final review", 70: both at x 10, from 20 − 9.5 = 10.5, 12 tall (one line at 10).
  const draft = text("title", { lines: ["Draft"], widths: [30] })
  const review = text("title", { lines: ["Final review"], widths: [70] })

  it("whose words change: both drawn in the box the two mix to, their opacities crossing at the middle", () => {
    // Width 30 + 40t; the heavier keeps the id ("Draft" at 0.5, the earlier of two alike), drawn first throughout.
    expect(drawn(Morph.between(scene(draft), scene(review), 0.25))).toEqual([
      ["title", ["Draft"], 0.75, [10, 10.5, 40, 12]],
      ["title~1", ["Final review"], 0.25, [10, 10.5, 40, 12]]
    ])
    expect(drawn(Morph.between(scene(draft), scene(review), 0.5))).toEqual([
      ["title", ["Draft"], 0.5, [10, 10.5, 50, 12]],
      ["title~1", ["Final review"], 0.5, [10, 10.5, 50, 12]]
    ])
    expect(drawn(Morph.between(scene(draft), scene(review), 0.75))).toEqual([
      ["title~1", ["Draft"], 0.25, [10, 10.5, 60, 12]],
      ["title", ["Final review"], 0.75, [10, 10.5, 60, 12]]
    ])
    // The copy is drawn, not pressed: only the one holding the id draws the part.
    expect(placed(Morph.between(scene(draft), scene(review), 0.75))).toEqual([
      ["title~1", "start", 10, undefined],
      ["title", "start", 10, "nodes/title"]
    ])
  })

  it("is each end's text exactly at 0 and 1", () => {
    expect(Morph.between(scene(draft), scene(review), 0).marks).toEqual([{ ...draft, paint: { opacity: 1 } }])
    expect(Morph.between(scene(draft), scene(review), 1).marks).toEqual([{ ...review, paint: { opacity: 1 } }])
  })

  it("rewrapped: each copy laid in the mixed box, its lines stretched across it and its size filling it", () => {
    // Two lines, 50 and 25 wide, about x 100: from 75, 24.5 tall (12.5 + 12). One line of 80: from 60, 12 tall.
    const two = text("card", { lines: ["Write the", "docs"], widths: [50, 25], anchor: "middle", x: 100, y: 40 })
    const one = text("card", { lines: ["Write the docs"], widths: [80], anchor: "middle", x: 100, y: 40 })
    const [a, b] = [scene(two), scene(one)]
    expect(drawn(Morph.between(a, b, 0.25))).toEqual([
      ["card", ["Write the", "docs"], 0.75, [71.25, 30.5, 57.5, 21.375]],
      ["card~1", ["Write the docs"], 0.25, [71.25, 30.5, 57.5, 21.375]]
    ])
    expect(drawn(Morph.between(a, b, 0.5))).toEqual([
      ["card", ["Write the", "docs"], 0.5, [67.5, 30.5, 65, 18.25]],
      ["card~1", ["Write the docs"], 0.5, [67.5, 30.5, 65, 18.25]]
    ])
    expect(drawn(Morph.between(a, b, 0.75))).toEqual([
      ["card~1", ["Write the", "docs"], 0.25, [63.75, 30.5, 72.5, 15.125]],
      ["card", ["Write the docs"], 0.75, [63.75, 30.5, 72.5, 15.125]]
    ])
    // At the middle the box is 65 by 18.25: two lines of 65 and 32.5 at 18.25 / 2.45, one of 65 at 18.25 / 1.2.
    const half = Morph.between(a, b, 0.5).marks
    expect(Array.map(half, (m) => (m._tag === "Text" ? [m.widths, r(m.font.size)] : []))).toEqual([
      [[65, 32.5], r(18.25 / 2.45)],
      [[65], r(18.25 / 1.2)]
    ])
    expect(Morph.between(a, b, 0).marks).toEqual([{ ...two, paint: { opacity: 1 } }])
    expect(Morph.between(a, b, 1).marks).toEqual([{ ...one, paint: { opacity: 1 } }])
  })

  it("at another anchor and size, the same words: one text, its drawn box mixed, anchored as the heavier", () => {
    // "Total" at 12, 40 wide from x 10 (38.6 down, 14.4 tall); at 18, 60 wide, ending at 130 (from 70, 32.9, 21.6).
    const left = text("total", {
      lines: ["Total"],
      widths: [40],
      x: 10,
      y: 50,
      font: { family: "sans-serif", size: 12 }
    })
    const right = { ...left, widths: [60], anchor: "end" as const, x: 130, font: { family: "sans-serif", size: 18 } }
    const [a, b] = [scene(left), scene(right)]
    expect(drawn(Morph.between(a, b, 0.25))).toEqual([["total", ["Total"], 1, [25, 37.175, 45, 16.2]]])
    expect(drawn(Morph.between(a, b, 0.5))).toEqual([["total", ["Total"], 1, [40, 35.75, 50, 18]]])
    expect(drawn(Morph.between(a, b, 0.75))).toEqual([["total", ["Total"], 1, [55, 34.325, 55, 19.8]]])
    // Its start at the box's left while the start-anchored side is heavier, its end at the box's right after.
    expect(placed(Morph.between(a, b, 0.25))).toEqual([["total", "start", 25, "nodes/total"]])
    expect(placed(Morph.between(a, b, 0.5))).toEqual([["total", "start", 40, "nodes/total"]])
    expect(placed(Morph.between(a, b, 0.75))).toEqual([["total", "end", 110, "nodes/total"]])
  })

  it("of two lines at another anchor: crossfaded, each copy's lines laid out by its own anchor in the mixed box", () => {
    // Moved by its anchor, a short second line would jump across the box at the middle; two copies slide instead.
    const start = text("note", { lines: ["Write the", "docs"], widths: [50, 25], x: 20, y: 40 })
    const end = { ...start, anchor: "end" as const, x: 180 }
    const [a, b] = [scene(start), scene(end)]
    expect(drawn(Morph.between(a, b, 0.25))).toEqual([
      ["note", ["Write the", "docs"], 0.75, [47.5, 30.5, 50, 24.5]],
      ["note~1", ["Write the", "docs"], 0.25, [47.5, 30.5, 50, 24.5]]
    ])
    expect(placed(Morph.between(a, b, 0.25))).toEqual([
      ["note", "start", 47.5, "nodes/note"],
      ["note~1", "end", 97.5, undefined]
    ])
    expect(placed(Morph.between(a, b, 0.75))).toEqual([
      ["note~1", "start", 102.5, undefined],
      ["note", "end", 152.5, "nodes/note"]
    ])
  })

  it("from a blend that already crossfades it: the copy drawn most keeps the id, a new copy takes an unused name", () => {
    // The middle of "Draft" into "Final review": both 0.5, 50 wide. Into "Done", 26 wide, at 0.5: "Draft" at
    // 0.5 × 0.5 = 0.25 and "Done" at 0.5 share the box 38 wide; "title~1" is taken, so "Draft" is "title~2".
    const mid = Morph.between(scene(draft), scene(review), 0.5)
    const done = text("title", { lines: ["Done"], widths: [26] })
    expect(drawn(Morph.between(mid, scene(done), 0.5))).toEqual([
      ["title~2", ["Draft"], 0.25, [10, 10.5, 38, 12]],
      ["title", ["Done"], 0.5, [10, 10.5, 38, 12]],
      ["title~1", ["Final review"], 0.25, [10, 10.5, 50, 12]]
    ])
  })
})
