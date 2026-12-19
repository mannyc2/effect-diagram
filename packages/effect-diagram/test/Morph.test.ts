/**
 * A text and a group mixed by `Morph.between` (`effect-diagram/Morph`): a mix is continuous. Two texts whose words or
 * face differ are both drawn, laid in the box their boxes mix to, their opacities crossing; the one drawn most keeps
 * the id, the other is a copy under a name no mark has, `id~1` and on. A text a blend drew is a text of its own when
 * that blend is blended again: it fades where it was drawn, so every text's opacity is continuous, a fade begun over
 * a fade included. The same words in the same face at another anchor or size are one text, its drawn box mixed, so
 * it slides and grows and is drawn once (an anchor that lays two lines out otherwise crossfades too). A group is drawn
 * once, its transform and opacity mixed by the weights of the states that draw it, so a mark it places moves as one
 * its own transform places does. Either end is that end's text and groups exactly. A text the contrast guard keeps
 * legible stands at the contrast its colour reads at in the light palette and in the dark, a palette token's too.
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
import * as Option from "effect/Option"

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

/** The largest of some numbers, 0 for none. */
const largest = (xs: ReadonlyArray<number>): number => Array.reduce(xs, 0, (a, b) => Math.max(a, b))

/** How much of each text's words a drawing shows: the opacities of the marks that draw them, summed. */
const byWords = (s: Scene.Scene): ReadonlyMap<string, number> => {
  const out = new Map<string, number>()
  for (const m of s.marks) {
    const words = m._tag === "Text" ? Array.join(m.lines, "\n") : m.id
    out.set(words, (out.get(words) ?? 0) + (m.paint?.opacity ?? 1))
  }
  return out
}

/** How much of each mark a drawing shows, by its id. */
const byId = (s: Scene.Scene): ReadonlyMap<string, number> =>
  new Map(Array.map(s.marks, (m) => [m.id, m.paint?.opacity ?? 1] as const))

/** The most any one's share moved from one drawing to the next, one a drawing lacks counted as 0 there. */
const most = (a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number =>
  largest(Array.map(Array.dedupe([...a.keys(), ...b.keys()]), (k) => Math.abs((a.get(k) ?? 0) - (b.get(k) ?? 0))))

/** The most any edge of a mark's box moved from one drawing to the next, among the ids both draw. */
const boxMoved = (a: Scene.Scene, b: Scene.Scene): number => {
  const boxes = new Map(Array.map(b.marks, (m) => [m.id, Scene.bounds([m])] as const))
  return largest(Array.flatMap(a.marks, (m) => {
    const p = Scene.bounds([m])
    const q = boxes.get(m.id)
    return q === undefined ? [] : [
      Math.abs(p.x - q.x),
      Math.abs(p.y - q.y),
      Math.abs(p.x + p.width - q.x - q.width),
      Math.abs(p.y + p.height - q.y - q.height)
    ]
  }))
}

// "Draft", 30 wide, into "Final review", 70: both at x 10, from 20 − 9.5 = 10.5, 12 tall (one line at 10).
const draft = text("title", { lines: ["Draft"], widths: [30] })

const review = text("title", { lines: ["Final review"], widths: [70] })

describe("Morph.between, a text", () => {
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

  it("rewrapped: each copy laid in the mixed box, its lines stretched across it, one line sized to fill it", () => {
    // Two lines, 50 and 25 wide, about x 100: from 75, 24.5 tall (12.5 + 12). One line of 80: from 60, 12 tall.
    const two = text("card", { lines: ["Write the", "docs"], widths: [50, 25], anchor: "middle", x: 100, y: 40 })
    const one = text("card", { lines: ["Write the docs"], widths: [80], anchor: "middle", x: 100, y: 40 })
    const a = scene(two)
    const b = scene(one)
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
    // At the middle the box is 65 by 18.25: two lines of 65 and 32.5 at their own size, 10 (not 18.25 / 2.45, a dip
    // to 7.45), closed up to 18.25 / 10 − 1.2 = 0.625 of it apart; one of 65 at 18.25 / 1.2.
    const half = Morph.between(a, b, 0.5).marks
    expect(
      Array.map(half, (m) => (m._tag === "Text"
        ? [m.widths, r(m.font.size), m.font.lineHeight === undefined ? undefined : r(m.font.lineHeight)]
        : []))
    ).toEqual([
      [[65, 32.5], 10, 0.625],
      [[65], r(18.25 / 1.2), undefined]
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
    const a = scene(left)
    const b = scene(right)
    expect(drawn(Morph.between(a, b, 0.25))).toEqual([["total", ["Total"], 1, [25, 37.175, 45, 16.2]]])
    expect(drawn(Morph.between(a, b, 0.5))).toEqual([["total", ["Total"], 1, [40, 35.75, 50, 18]]])
    expect(drawn(Morph.between(a, b, 0.75))).toEqual([["total", ["Total"], 1, [55, 34.325, 55, 19.8]]])
    // Its start at the box's left while the start-anchored side is heavier, its end at the box's right after.
    expect(placed(Morph.between(a, b, 0.25))).toEqual([["total", "start", 25, "nodes/total"]])
    expect(placed(Morph.between(a, b, 0.5))).toEqual([["total", "start", 40, "nodes/total"]])
    expect(placed(Morph.between(a, b, 0.75))).toEqual([["total", "end", 110, "nodes/total"]])
  })

  it("of two lines measured anew: each line's width mixed, its anchor held at its place across the box", () => {
    // Lines 50 and 40 wide into 40 and 50, about x 100: each box from 75, 50 wide. At 0.25 the lines are 47.5 and
    // 42.5, about 100 still, so the box is 47.5 wide from 76.25; neither end's widths whole, nor a middle that drifts.
    const before = text("note", { lines: ["Write the", "docs"], widths: [50, 40], anchor: "middle", x: 100 })
    const after = { ...before, widths: [40, 50] }
    const quarter = Morph.between(scene(before), scene(after), 0.25)
    expect(drawn(quarter)).toEqual([["note", ["Write the", "docs"], 1, [76.25, 10.5, 47.5, 24.5]]])
    expect(Array.map(quarter.marks, (m) => (m._tag === "Text" ? [m.widths, r(m.x)] : []))).toEqual([[
      [47.5, 42.5],
      100
    ]])
  })

  it("of two lines at another anchor: crossfaded, each copy's lines laid out by its own anchor in the mixed box", () => {
    // Moved by its anchor, a short second line would jump across the box at the middle; two copies slide instead.
    const start = text("note", { lines: ["Write the", "docs"], widths: [50, 25], x: 20, y: 40 })
    const end = { ...start, anchor: "end" as const, x: 180 }
    const a = scene(start)
    const b = scene(end)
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

  it("past either end, never under 0 wide nor at a size under 0, as a shape is never under 0 wide", () => {
    // "Total" at 20, 20 wide, into the same words at 10, 40 wide. At −2 (weights 3 and −2) the width runs to
    // 3 × 20 − 2 × 40 = −20, held at 0, and the size to 3 × 20 − 2 × 10 = 40; at 3 (weights −2 and 3) the width runs
    // to −2 × 20 + 3 × 40 = 80 and the size to −2 × 20 + 3 × 10 = −10, held at 0.
    const big = text("total", { lines: ["Total"], widths: [20], font: { family: "sans-serif", size: 20 } })
    const small = { ...big, widths: [40], font: { family: "sans-serif", size: 10 } }
    const at = (t: number) =>
      Array.map(
        Morph.between(scene(big), scene(small), t).marks,
        (m) => (m._tag === "Text" ? [m.widths, m.font.size] : [])
      )
    expect([at(-2), at(3)]).toEqual([[[[0], 40]], [[[80], 0]]])
  })
})

describe("Morph.between, a text", () => {
  it("beside a text an author named as a copy is named, each its own: the copy takes a name no mark has", () => {
    // "foo~1" is a note of its own that draws no part, 20 wide, from y 60 to 80: at 0.25 at 65, its box from 55.5.
    // "foo" says "Draft", then "Final review": its box 30 × 0.75 + 70 × 0.25 = 40 wide, and its copy "foo~2".
    const foo = text("foo", { lines: ["Draft"], widths: [30] })
    const { part: _, ...note } = text("foo~1", { lines: ["note"], widths: [20], y: 60 })
    const a = Scene.overlay(Scene.empty(200, 100), [foo, note])
    const b = Scene.overlay(Scene.empty(200, 100), [{ ...foo, lines: ["Final review"], widths: [70] }, {
      ...note,
      y: 80
    }])
    expect(drawn(Morph.between(a, b, 0.25))).toEqual([
      ["foo", ["Draft"], 0.75, [10, 10.5, 40, 12]],
      ["foo~2", ["Final review"], 0.25, [10, 10.5, 40, 12]],
      ["foo~1", ["note"], 1, [10, 55.5, 20, 12]]
    ])
  })

  describe("from a blend that crossfades it, as a fade begun over a fade is", () => {
    // A quarter of "Draft" into "Final review": "Draft" 0.75 as "title", "Final review" 0.25 as "title~1", 40 wide.
    const quarter = Morph.between(scene(draft), scene(review), 0.25)
    const done = text("title", { lines: ["Done"], widths: [26] })

    it("is that blend exactly at 0, its copy as drawn, and the new text alone at 1", () => {
      expect(Morph.between(quarter, scene(done), 0).marks).toEqual(quarter.marks)
      expect(Morph.between(quarter, scene(done), 1).marks).toEqual([{ ...done, paint: { opacity: 1 } }])
    })

    it("each text that blend drew fades where it was drawn, and the new words come in as a text of their own", () => {
      // Just past 0 each text is as it was: "Draft" 0.75 × 0.99 = 0.7425 keeps the id, "Final review" 0.25 × 0.99 =
      // 0.2475 its copy's name and box, and "Done" comes in at 0.01 under a name no mark has. The box "title" draws in
      // mixes the two texts "title" holds: 40 × 0.99 + 26 × 0.01 = 39.86 wide.
      expect(drawn(Morph.between(quarter, scene(done), 0.01))).toEqual([
        ["title", ["Draft"], 0.7425, [10, 10.5, 39.86, 12]],
        ["title~2", ["Done"], 0.01, [10, 10.5, 39.86, 12]],
        ["title~1", ["Final review"], 0.2475, [10, 10.5, 40, 12]]
      ])
      // At 0.5 "Done", 0.5, is drawn more than "Draft", 0.75 × 0.5 = 0.375, and takes the id; the box is 33 wide.
      expect(drawn(Morph.between(quarter, scene(done), 0.5))).toEqual([
        ["title~2", ["Draft"], 0.375, [10, 10.5, 33, 12]],
        ["title", ["Done"], 0.5, [10, 10.5, 33, 12]],
        ["title~1", ["Final review"], 0.125, [10, 10.5, 40, 12]]
      ])
      expect(placed(Morph.between(quarter, scene(done), 0.5))).toEqual([
        ["title~2", "start", 10, undefined],
        ["title", "start", 10, "nodes/title"],
        ["title~1", "start", 10, undefined]
      ])
    })

    it("toward a third text: every text's opacity continuous in t, interrupted landings included", () => {
      // Half "Hello" (30 wide), half "World" (40): both 35 wide, "Hello" keeping the id as the earlier of two alike.
      // Toward "Gamma" (50) at 0.001: "Hello" 0.5 × 0.999 = 0.4995 in a box 35 × 0.999 + 50 × 0.001 = 35.015 wide,
      // "Gamma" 0.001 in it under a name no mark has, and "World" 0.4995 where it was: neither pops.
      const say = (words: string, width: number) => scene(text("lbl", { lines: [words], widths: [width] }))
      const hello = say("Hello", 30)
      const world = say("World", 40)
      const gamma = say("Gamma", 50)
      const half = Morph.between(hello, world, 0.5)
      expect(drawn(half)).toEqual([
        ["lbl", ["Hello"], 0.5, [10, 10.5, 35, 12]],
        ["lbl~1", ["World"], 0.5, [10, 10.5, 35, 12]]
      ])
      expect(drawn(Morph.between(half, gamma, 0.001))).toEqual([
        ["lbl", ["Hello"], 0.4995, [10, 10.5, 35.015, 12]],
        ["lbl~2", ["Gamma"], 0.001, [10, 10.5, 35.015, 12]],
        ["lbl~1", ["World"], 0.4995, [10, 10.5, 35, 12]]
      ])
      // From 0 to 1 by thousandths: each text's opacity is its state's weight times its own there, so no words' moves
      // more than a thousandth a step; nor does any id's, though "lbl" passes from "Hello" to "Gamma" at 1/3, where
      // both are drawn at 1/3 in one box; and no id's box moves more than that box does, 15 × 0.001 px a step.
      const frames = Array.makeBy(1001, (k) => Morph.between(half, gamma, k / 1000))
      const steps = Array.zip(frames, Array.drop(frames, 1))
      expect(largest(Array.map(steps, ([a, b]) => most(byWords(a), byWords(b))))).toBeLessThanOrEqual(0.001 + 1e-9)
      expect(largest(Array.map(steps, ([a, b]) => most(byId(a), byId(b))))).toBeLessThanOrEqual(0.001 + 1e-9)
      expect(largest(Array.map(steps, ([a, b]) => boxMoved(a, b)))).toBeLessThanOrEqual(0.015 + 1e-9)
    })

    it("over and over, each step's words fading where they were drawn, the newest in a text of their own", () => {
      // Each step 0.3 of the way to new words, all 30 wide, from the step before: every text drawn fades by 0.7 where
      // it is, and the new words come in at 0.3 under a name no mark has. "Draft" keeps the id while it is drawn most,
      // 0.7, 0.49 and 0.343; at the fourth step it is 0.2401 against D's 0.3, and D takes the id.
      const step = (s: Scene.Scene, words: string) =>
        Morph.between(s, scene(text("title", { lines: [words], widths: [30] })), 0.3)
      const s1 = step(scene(draft), "A")
      const s2 = step(s1, "B")
      const s3 = step(s2, "C")
      const s4 = step(s3, "D")
      const box = [10, 10.5, 30, 12]
      expect(drawn(s1)).toEqual([["title", ["Draft"], 0.7, box], ["title~1", ["A"], 0.3, box]])
      expect(drawn(s2)).toEqual([
        ["title", ["Draft"], 0.49, box],
        ["title~2", ["B"], 0.3, box],
        ["title~1", ["A"], 0.21, box]
      ])
      expect(drawn(s3)).toEqual([
        ["title", ["Draft"], 0.343, box],
        ["title~3", ["C"], 0.3, box],
        ["title~2", ["B"], 0.21, box],
        ["title~1", ["A"], 0.147, box]
      ])
      expect(drawn(s4)).toEqual([
        ["title~4", ["Draft"], 0.2401, box],
        ["title", ["D"], 0.3, box],
        ["title~3", ["C"], 0.21, box],
        ["title~2", ["B"], 0.147, box],
        ["title~1", ["A"], 0.1029, box]
      ])
    })

    it("into a blend that crossfades it too, each text drawn with its own key's", () => {
      // The end draws "Done" 0.6 as "title" and "Final review" 0.4 as "title~1", both 26 × 0.6 + 70 × 0.4 = 43.6
      // wide. At 0.99 "Done" 0.6 × 0.99 = 0.594 keeps the id and "Draft" 0.75 × 0.01 = 0.0075 takes a name no mark
      // has, in a box 40 × 0.01 + 43.6 × 0.99 = 43.564 wide; "Final review", "title~1" at both ends, is one text
      // there, 0.25 × 0.01 + 0.4 × 0.99 = 0.3985, its box mixed as one text's is, to the same 43.564.
      const end = Morph.between(scene(done), scene(review), 0.4)
      const box = [10, 10.5, 43.564, 12]
      expect(drawn(Morph.between(quarter, end, 0.99))).toEqual([
        ["title~2", ["Draft"], 0.0075, box],
        ["title", ["Done"], 0.594, box],
        ["title~1", ["Final review"], 0.3985, box]
      ])
    })
  })
})

describe("Morph.between, a group", () => {
  /** A tag, a 10 × 10 box about its group's origin, in group `tags` placed by `transform`; and the groups given. */
  const grouped = (
    tags: Omit<Scene.Group, "id">,
    groups: ReadonlyArray<Scene.Group> = [],
    marks: ReadonlyArray<Scene.Mark> = []
  ): Scene.Scene => ({
    ...Scene.empty(300, 100),
    groups: [{ id: "tags", ...tags }, ...groups],
    marks: [{ _tag: "Rect", id: "tag", role: "node", group: "tags", x: -5, y: -5, width: 10, height: 10 }, ...marks]
  })
  /** The tag's box as drawn, its group's map applied: x, y, width, height. */
  const tag = (s: Scene.Scene) => {
    const b = Scene.boundsOf(s, ["tag"])
    return [r(b.x), r(b.y), r(b.width), r(b.height)]
  }

  it("moved 100 px: the tag it places goes 40 and 60 px of the way at 0.4 and 0.6, as a mark's own move does", () => {
    // The group at (50, 20), then at (150, 20): at 0.4 it is at 90, the tag from (85, 15); at 0.6 at 110, from 105.
    const a = grouped({ transform: [1, 0, 0, 1, 50, 20] })
    const b = grouped({ transform: [1, 0, 0, 1, 150, 20] })
    expect([tag(Morph.between(a, b, 0.4)), tag(Morph.between(a, b, 0.6))]).toEqual([[85, 15, 10, 10], [
      105,
      15,
      10,
      10
    ]])
  })

  it("scaled 1 and 3: a quarter of the way it scales 1.5, the tag 15 px square about the group's origin", () => {
    // Scale and shift each averaged (polar): 1.5 at (75, 20), so the tag's box is from (75 − 7.5, 20 − 7.5), 15 square.
    const a = grouped({ transform: [1, 0, 0, 1, 50, 20] })
    const b = grouped({ transform: [3, 0, 0, 3, 150, 20] })
    expect(tag(Morph.between(a, b, 0.25))).toEqual([67.5, 12.5, 15, 15])
  })

  it("at another opacity: mixed by the weights of the states that draw it; one that one state alone draws keeps its own", () => {
    // `tags` at 1 (unset) and 0.5: 0.6 × 1 + 0.4 × 0.5 = 0.8 at 0.4. `extra`, drawn by the second alone at 0.6, stays
    // at 0.6, its mark fading in by the second's weight, 0.4: the fade is the mark's alone, not the group's as well.
    const more: Scene.Mark = {
      _tag: "Rect",
      id: "more",
      role: "node",
      group: "extra",
      x: 0,
      y: 0,
      width: 10,
      height: 10
    }
    const a = grouped({ transform: [1, 0, 0, 1, 50, 20] })
    const b = grouped({ transform: [1, 0, 0, 1, 50, 20], opacity: 0.5 }, [{ id: "extra", opacity: 0.6 }], [more])
    const mid = Morph.between(a, b, 0.4)
    expect({
      groups: Array.map(mid.groups ?? [], (g) => [g.id, r(g.opacity ?? 1)]),
      more: r(Option.getOrUndefined(Array.findFirst(mid.marks, (m) => m.id === "more"))?.paint?.opacity ?? 1)
    }).toEqual({ groups: [["tags", 0.8], ["extra", 0.6]], more: 0.4 })
  })

  it("is each end's groups exactly at 0 and 1", () => {
    const a = grouped({ transform: [1, 0, 0, 1, 50, 20] })
    const b = grouped({ transform: [2, 0, 0, 2, 150, 20], opacity: 0.5 }, [{ id: "extra", opacity: 0.6 }])
    expect([Morph.between(a, b, 0).groups, Morph.between(a, b, 1).groups]).toEqual([a.groups, b.groups])
  })
})

describe("Morph.between, its ids", () => {
  // Every mix draws each id once (`idsOnce`), whatever its marks are matched by.
  const ids = (s: Scene.Scene) => Array.map(s.marks, (m) => m.id)
  const rect = (id: string, part: string): Scene.Rect => ({
    _tag: "Rect",
    id,
    role: "node",
    part,
    x: 0,
    y: 0,
    width: 10,
    height: 10
  })

  it("a text kept legible by a crossfade draws its second colour under a name no mark has", () => {
    // "title" black, then white, on a grey card (#777777: black reads 4.69 on it and white 4.48, so its floor is
    // 4.48). Halfway it mixes to a grey of OKLab lightness 0.5, which reads 1.34 there, so the guard draws it black
    // and white. At even shares the two read 1.65 together: black, the earlier of two alike, keeps its name and the
    // most of it, the white over it no more than leaves the two at 4.48 (#070707 reads 4.50 and #080808 4.47, so 7 of
    // 255, 0.0275). "title~1" is a subtitle of the author's: the white is "title~2".
    const card: Scene.Mark = { ...rect("card", "nodes/card"), width: 200, height: 100, paint: { fill: "#777777" } }
    const title = (fill: string) => ({ ...text("title", { lines: ["Draft"], widths: [30] }), paint: { fill } })
    const sub = text("title~1", { lines: ["v2"], widths: [12], y: 40 })
    const drawing = (fill: string) => Scene.overlay(Scene.empty(200, 100), [card, title(fill), sub])
    const a = drawing("#000000")
    const b = drawing("#ffffff")
    const mid = Morph.between(a, b, 0.5, { contrast: { min: 4.5, policy: "crossfade" } })
    expect(Array.map(mid.marks, (m) => [m.id, m.paint?.fill])).toEqual([
      ["card", "#777777"],
      ["title", "#000000"],
      ["title~2", "#ffffff"],
      ["title~1", undefined]
    ])
    const white = mid.marks[2]?.paint?.opacity ?? 1
    expect(mid.marks[1]?.paint?.opacity).toBe(1)
    expect(white).toBeGreaterThan(0.02)
    expect(white).toBeLessThan(0.03)
  })

  it("matched by part, a text crossfading from one id to another names its copy past every mark's id", () => {
    // Part P says "Draft" as "a", then "Final review" as "b"; part Q says "Note" as "b" in the first state alone. At
    // 0.25 "a" is drawn most and keeps its id; the copy may not be "b", which Q draws: it is "a~1".
    const say = (id: string, part: string, words: string, y: number) =>
      text(id, { part, lines: [words], widths: [30], y })
    const a = Scene.overlay(Scene.empty(200, 100), [say("a", "p", "Draft", 20), say("b", "q", "Note", 60)])
    const b = Scene.overlay(Scene.empty(200, 100), [say("b", "p", "Final review", 20)])
    expect(ids(Morph.between(a, b, 0.25, { match: "part" }))).toEqual(["a", "a~1", "b"])
  })

  it("matched by part, two parts whose heavier marks share an id draw it once, the later under a new name", () => {
    // "x" draws P in the first state and Q in the second, where "y" draws P. At 0.25 P is drawn as the heavier's
    // "x", and Q, the second's alone, as "x" too: Q's takes a name no mark has, "x~1".
    const a = Scene.overlay(Scene.empty(200, 100), [rect("x", "p")])
    const b = Scene.overlay(Scene.empty(200, 100), [rect("x", "q"), rect("y", "p")])
    expect(ids(Morph.between(a, b, 0.25, { match: "part" }))).toEqual(["x", "x~1"])
  })
})

describe("Morph.between, a paint", () => {
  /** A slice filled by `fill`, drawn with a palette whose `a` is black (white in the dark) and `b` the other way. */
  const slice = (fill: string): Scene.Scene => ({
    ...Scene.empty(100, 100),
    palette: { a: { light: "#000000", dark: "#ffffff" }, b: { light: "#ffffff", dark: "#000000" } },
    marks: [{ _tag: "Rect", id: "slice", role: "node", x: 0, y: 0, width: 10, height: 10, paint: { fill } }]
  })
  /** The slice's fill as each palette reads it. */
  const reads = (s: Scene.Scene) => s.palette[s.marks[0]?.paint?.fill ?? ""]

  it("from one palette token to another: a token of their mix, as the light palette reads them and the dark", () => {
    // At 0.25, light: black 0.75 and white 0.25 mix in OKLab to lightness 0.25, linear 0.25³ = 0.015625, which is
    // 1.055 × 0.015625^(1/2.4) − 0.055 = 0.1315 in sRGB, 33.5 of 255: #222222. Dark: white 0.75, lightness 0.75,
    // linear 0.421875, 0.6813 in sRGB, 173.7: #aeaeae. A written white is white in both: light #222222, dark white.
    expect(reads(Morph.between(slice("a"), slice("b"), 0.25))).toEqual({ light: "#222222", dark: "#aeaeae" })
    expect(reads(Morph.between(slice("a"), slice("#ffffff"), 0.25))).toEqual({ light: "#222222", dark: "#ffffff" })
    // Either end is that end's token.
    expect(Array.map([0, 1], (t) => Morph.between(slice("a"), slice("b"), t).marks[0]?.paint?.fill)).toEqual(["a", "b"])
  })

  it("of a text whose words and colour change: each kind drawn in the colour the two mix to, so its id's is unbroken", () => {
    // "Draft" in black, "Final review" in white: both drawn in their mix, #222222 at 0.25 and #aeaeae at 0.75 (as
    // above), so "title", which passes from "Draft" to "Final review" at 0.5, changes colour only as the mix does.
    const draft = text("title", { lines: ["Draft"], widths: [30], paint: { fill: "#000000" } })
    const review = text("title", { lines: ["Final review"], widths: [70], paint: { fill: "#ffffff" } })
    const fills = (t: number) =>
      Array.map(Morph.between(scene(draft), scene(review), t).marks, (m) => [m.id, m.paint?.fill])
    expect([fills(0.25), fills(0.75)]).toEqual([
      [["title", "#222222"], ["title~1", "#222222"]],
      [["title~1", "#aeaeae"], ["title", "#aeaeae"]]
    ])
  })
})

describe("Morph.between, its contrast guard", () => {
  /** "label" in `fill` on a card filled `card`, drawn with `palette`. */
  const carded = (card: string, fill: string, palette: Scene.Scene["palette"] = {}): Scene.Scene => {
    const rect: Scene.Rect = { _tag: "Rect", id: "card", role: "node", x: 0, y: 0, width: 200, height: 100 }
    const words = text("label", { lines: ["Ready"], widths: [30] })
    return {
      ...Scene.overlay(Scene.empty(200, 100), [{ ...rect, paint: { fill: card } }, { ...words, paint: { fill } }]),
      palette
    }
  }
  /** The label's fill as the blend's palette reads it, light and dark; a written colour as itself. */
  const label = (s: Scene.Scene) => {
    const fill = Option.getOrUndefined(Array.findFirst(s.marks, (m) => m.id === "label"))?.paint?.fill ?? ""
    return s.palette[fill] ?? fill
  }
  const hold = { contrast: { min: 4.5, policy: "hold" } } as const

  it("a text mixed from a written colour and a palette token is read at the contrast its light and its dark colours stand at", () => {
    // Black, then `ink` (#222222, #111111 in the dark), on a white card. Halfway the two mix in OKLab, light: black
    // (lightness 0) and #222222 (linear 0.015996, lightness its cube root, 0.251963) to lightness 0.125982, linear
    // 0.0019995, which sRGB writes as 12.92 × 0.0019995 = 0.025834, 6.59 of 255: #070707. Dark: #111111 (linear
    // 0.0056055, lightness 0.177639) to 0.0888195, linear 0.00070069, 2.31 of 255: #020202. On white #070707 reads
    // 1.05 / 0.052125 = 20.14 and #020202 20.75, past the floor (4.5: black reads 21, #222222 15.91 and #111111
    // 18.88), so the guard keeps the mix: a token whose light is #070707 and whose dark is #020202.
    const ink = { ink: { light: "#222222", dark: "#111111" } }
    expect(label(Morph.between(carded("#ffffff", "#000000"), carded("#ffffff", "ink", ink), 0.5, hold))).toEqual({
      light: "#070707",
      dark: "#020202"
    })
  })

  it("a palette token under its floor in one palette is taken toward black or white in that one, as far as it falls short", () => {
    // Black, then `ink` (black, white in the dark), on a grey card, #777777 (linear 0.184474): black reads 4.69 on it
    // and white 4.48, so the light floor is 4.5 and the dark one 4.48, the dark end's own. Halfway the light mix is
    // black (4.69); the dark mixes black and white to lightness 0.5, linear 0.125, sRGB 0.388573, 99.09 of 255:
    // #636363, which reads 0.234474 / 0.174781 = 1.34 on the card. Held, it is taken toward black, which reads better
    // there, till it stands at 4.48: #080808 (linear 0.0024282) reads 4.47 and #070707 (0.0021247) 4.50, so the dark
    // is #070707, the light black.
    const ink = { ink: { light: "#000000", dark: "#ffffff" } }
    expect(label(Morph.between(carded("#777777", "#000000"), carded("#777777", "ink", ink), 0.5, hold))).toEqual({
      light: "#000000",
      dark: "#070707"
    })
  })
})
