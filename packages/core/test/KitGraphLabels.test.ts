/**
 * Where `kit/Graph` puts the words of a line: where the engine says, else along the line and beside it, clear of what is
 * there; the words at its two ends; and numbered notes under the drawing. A character is 7 wide and a line 20 high, and a
 * label has 4 at each side and 2 above and below: `abcd` is 36 by 24. Every place here is the engine's, whose 0, 0 is
 * drawn at 20, 60 (`graphs.ts`).
 */
import * as Draw from "@effect-diagram/core/kit/Draw"
import type * as Kit from "@effect-diagram/core/kit/Graph"
import * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Record from "effect/Record"
import { isRect, isText } from "./fixtures.ts"
import { type Asks, drawn, edge, node, type Places, rounded, times, X, Y } from "./graphs.ts"
import { boxOf, drawnBy, topOf, wordsOf } from "./sheets.ts"

const KEY = "edges/a-b"
type At = readonly [x: number, y: number]

/** A line from `a` to `b` with these words, and stones of 4 by 4 with their middles at `stones`, for its words to avoid. */
const draw = (
  own: Partial<Kit.EdgeSpec>,
  points: ReadonlyArray<number>,
  { stones = [], ...places }: Places & { readonly stones?: ReadonlyArray<At> } = {},
  asks: Asks = {}
) => {
  const ids = Array.map(stones, (_, i) => `stone${i}`)
  return drawn({
    nodes: [node("a"), node("b"), ...Array.map(ids, (id) => node(id, { label: "", figure: [4, 4] }))],
    edges: [edge("a", "b", own)]
  }, {
    nodes: { a: [50, 280], b: [350, 280], ...Record.fromEntries(Array.zip(ids, stones)) },
    lines: { "a-b": points },
    ...places
  }, asks)
}
/** The middles of the boxes behind a line's words, in the engine's places. */
const placesOf = (scene: Scene.Scene, part = KEY) =>
  Array.map(
    Array.filter(drawnBy(scene, part, "label"), isRect),
    ({ height, width, x, y }) => rounded([x + width / 2 - X, y + height / 2 - Y])
  )

const right = Draw.poly([100, 50, 300, 50])

describe("a line's label", () => {
  const label = "abcd"

  it.effect("goes where the engine puts it", () =>
    Effect.gen(function*() {
      expect(placesOf(yield* draw({ label }, right, { labels: { "a-b": [170, 90] } }))).toEqual([[170, 90]])
    }))

  it.effect("goes half way along the line where the engine puts it nowhere", () =>
    Effect.gen(function*() {
      expect(placesOf(yield* draw({ label }, right))).toEqual([[200, 50]])
    }))

  it.effect("is on a box of the canvas, its words 4 in and 2 down", () =>
    Effect.gen(function*() {
      const scene = yield* draw({ label }, right)
      expect(boxOf(scene, KEY, "label")).toMatchObject({
        x: X + 200 - 18,
        y: Y + 50 - 12,
        width: 36,
        height: 24,
        radius: 3,
        paint: { fill: "canvas" }
      })
      const words = wordsOf(scene, KEY)
      expect([words.anchor, words.x, topOf(words)]).toEqual(["middle", X + 200, Y + 50 - 10])
      expect([words.lines, words.paint]).toEqual([[label], { fill: "text" }])
    }))

  it.effect("goes half way along a line of several curves by their number, a joint where that is even", () =>
    Effect.gen(function*() {
      const three = Draw.poly([100, 50, 140, 50, 140, 150, 300, 150])
      const two = Draw.poly([100, 50, 140, 50, 140, 150])
      expect([placesOf(yield* draw({ label }, three)), placesOf(yield* draw({ label }, two))]).toEqual([
        [[140, 100]],
        [[140, 50]]
      ])
    }))

  it.effect("goes on to its next place while one is taken: on the line and at its sides, here and further along", () =>
    Effect.gen(function*() {
      // Beside the line is half the label's 24 and 4 off it: right of the way it runs first, which is below.
      const along = Array.flatMap([200, 170, 230, 140, 260], (x): ReadonlyArray<At> => [[x, 50], [x, 66], [x, 34]])
      for (const [i, next] of along.entries()) {
        expect(placesOf(yield* draw({ label }, right, { stones: along.slice(0, i) })), `after ${i}`).toEqual([next])
      }
      const [first] = placesOf(yield* draw({ label }, right, { labels: { "a-b": [250, 120] }, stones: [[250, 120]] }))
      expect(first).toEqual([200, 50])
    }))

  it.effect("has its sides turned with the line", () =>
    Effect.gen(function*() {
      const beside = (points: ReadonlyArray<number>) =>
        Effect.gen(function*() {
          const [on = [0, 0]] = placesOf(yield* draw({ label }, points))
          const stone = [on[0] ?? 0, on[1] ?? 0] as const
          const [one = [0, 0]] = placesOf(yield* draw({ label }, points, { stones: [stone] }))
          return rounded([(one[0] ?? 0) - stone[0], (one[1] ?? 0) - stone[1]])
        })
      // A line across has them 12 + 4 above and below, one down half the label's 36 and 6 left and right.
      expect([
        yield* beside(right),
        yield* beside(Draw.poly([300, 50, 100, 50])),
        yield* beside(Draw.poly([200, 50, 200, 250])),
        yield* beside(Draw.poly([200, 250, 200, 50]))
      ]).toEqual([[0, 16], [0, -16], [-24, 0], [24, 0]])
    }))

  it.effect("goes beside its first place, or below it, where a short line has none left", () =>
    Effect.gen(function*() {
      const short = Draw.poly([200, 50, 200, 54])
      const first = { "a-b": [200, 52] as const }
      // One stone in its first place and the right one, one in the left one: a label and 4 more to the right is clear.
      expect(placesOf(yield* draw({ label }, short, { labels: first, stones: [[210, 52], [180, 52]] }))).toEqual([[
        240,
        52
      ]])
      // With one there too, it is a label's height and 2 more down.
      expect(placesOf(yield* draw({ label }, short, { labels: first, stones: [[210, 52], [180, 52], [250, 52]] })))
        .toEqual([[200, 78]])
    }))

  it.effect("keeps clear of the words of a line before it", () =>
    Effect.gen(function*() {
      const scene = yield* drawn({
        nodes: [node("a"), node("b"), node("c")],
        edges: [edge("a", "b", { label }), edge("a", "c", { label })]
      }, {
        nodes: { a: [50, 280], b: [350, 280], c: [200, 280] },
        lines: { "a-b": right, "a-c": right }
      })
      // 36 wide, two of them on one line are clear of each other from 36 apart: at 140, not yet at 170 or 230.
      expect([placesOf(scene), placesOf(scene, "edges/a-c")]).toEqual([[[200, 50]], [[140, 50]]])
    }))

  it.effect("is set in the look rule's face on the line's label", () =>
    Effect.gen(function*() {
      const rules = [Look.rule({ ids: ["a-b"], role: "label" }, { size: "title" })]
      const { height, width } = boxOf(yield* draw({ label }, right, {}, { rules }), KEY, "label")
      expect([width, height]).toEqual([40 + 8, 28 + 4])
    }))
})

describe("a loop's label", () => {
  // Out of the right side of a part and back into it, 45 out at its middle, 145, 50.
  const loop = [100, 40, 160, 40, 160, 60, 100, 60]
  const place = (points: ReadonlyArray<number>, stones: ReadonlyArray<At>) =>
    Effect.map(
      drawn({
        nodes: [node("a"), ...Array.map(stones, (_, i) => node(`stone${i}`, { label: "", figure: [4, 4] }))],
        edges: [edge("a", "a", { label: "abcd" })]
      }, {
        nodes: { a: [82.5, 250], ...Record.fromEntries(Array.map(stones, (at, i) => [`stone${i}`, at] as const)) },
        lines: { "a-a": points }
      }),
      (scene) => placesOf(scene, "edges/a-a")
    )

  it.effect("goes out from the loop's middle, away from the part, before it goes in", () =>
    Effect.gen(function*() {
      expect(yield* place(loop, [[145, 50]])).toEqual([[145 + 24, 50]])
      expect(yield* place(loop, [[145, 50], [169, 50]])).toEqual([[145 - 24, 50]])
      // The same loop over a part: out is up, half the label's 24 and 4 off it.
      expect(yield* place([90, 150, 90, 90, 110, 90, 110, 150], [[100, 105]])).toEqual([[100, 105 - 16]])
    }))
})

describe("the words at a line's ends", () => {
  // `0..*` is 28 wide and `1` 7; each has 3 at its sides and 1 above and below: 34 and 13 wide, 22 high.
  const words = { fromLabel: "1", toLabel: "0..*" }

  it.effect("are 4 in from the ends and 8 off the line, each to the right as one goes out of the line there", () =>
    Effect.gen(function*() {
      expect(placesOf(yield* draw(words, right))).toEqual([
        [100 + 4 + 6.5, 50 - 8 - 11],
        [300 - 4 - 17, 50 + 8 + 11]
      ])
      expect(placesOf(yield* draw(words, Draw.poly([200, 50, 200, 250])))).toEqual([
        [200 + 8 + 6.5, 50 + 4 + 11],
        [200 - 8 - 17, 250 - 4 - 11]
      ])
    }))

  it.effect("go to the other side, then 12 and 26 further in, while a place is taken", () =>
    Effect.gen(function*() {
      const places: ReadonlyArray<At> = Array.flatMap([279, 267, 253], (x) => [[x, 69], [x, 31]] as const)
      // Stones at the far end of each place, clear of the next: 34 wide, the places are 12 and 14 apart.
      const stones = Array.map(places, ([x, y]): At => [x + 14, y])
      for (const [i, next] of places.entries()) {
        expect(placesOf(yield* draw({ toLabel: "0..*" }, right, { stones: stones.slice(0, i) })), `after ${i}`)
          .toEqual([next])
      }
    }))

  it.effect("are in from where the line stops, with an end on it", () =>
    Effect.gen(function*() {
      // An arrow 14.4 long: the line stops 11.52 before its tip.
      expect(placesOf(yield* draw({ toLabel: "0..*", head: "arrow" }, right))).toEqual([[300 - 11.52 - 21, 69]])
    }))

  it.effect("are on boxes of the canvas, one word each, and drawn with the line's label, which keeps clear of them", () =>
    Effect.gen(function*() {
      // A line of 60: its middle is where its ends' words are.
      const scene = yield* draw({ ...words, label: "abcd" }, Draw.poly([100, 50, 160, 50]))
      const boxes = Array.filter(drawnBy(scene, KEY, "label"), isRect)
      const texts = Array.filter(drawnBy(scene, KEY, "label"), isText)
      expect(Array.map(texts, (t) => t.lines)).toEqual([["1"], ["0..*"], ["abcd"]])
      expect(Array.map(boxes, (b) => [b.width, b.height, b.paint, b.radius])).toEqual([
        [13, 22, { fill: "canvas" }, 3],
        [34, 22, { fill: "canvas" }, 3],
        [36, 24, { fill: "canvas" }, 3]
      ])
      expect(Array.map(texts, (t, i) => [t.anchor, t.x - (boxes[i]?.x ?? 0), topOf(t) - (boxes[i]?.y ?? 0)])).toEqual([
        ["middle", 6.5, 1],
        ["middle", 17, 1],
        ["middle", 18, 2]
      ])
      // `1` is over the line up to 117 across, and `0..*` under it from 58 down: on the line the label meets one of them
      // everywhere, and over it, from 22 to 46, it is clear at 0.65 of the way, from 121 across.
      expect(placesOf(scene)).toEqual([[110.5, 31], [139, 69], [139, 34]])
    }))

  it.effect("are not drawn on a line that is not", () =>
    Effect.gen(function*() {
      expect(placesOf(yield* draw({ ...words, line: "invisible" }, right))).toEqual([])
      expect(placesOf(yield* draw(words, []))).toEqual([])
    }))
})

describe("line labels as numbered notes", () => {
  const settings = { edgeLabels: "notes" } as const
  const three = (asks: Asks, labels: ReadonlyArray<string | undefined> = ["first", undefined, "second"]) =>
    drawn({
      nodes: [node("a"), node("b")],
      edges: Array.map(labels, (label, i) => edge("a", "b", { id: `e${i}`, label }))
    }, {
      nodes: { a: [50, 280], b: [350, 280] },
      lines: Record.fromEntries(
        Array.map(labels, (_, i) => [`e${i}`, Draw.poly([100, 50 + 60 * i, 300, 50 + 60 * i])] as const)
      )
    }, { ...asks, settings })
  const notesOf = (scene: Scene.Scene) => Array.filter(Array.filter(scene.marks, isText), (m) => m.role === "note")

  it.effect("number the lines that have one, and say it under the drawing", () =>
    Effect.gen(function*() {
      const scene = yield* three({})
      const numbers = Array.map(["e0", "e1", "e2"], (id) => drawnBy(scene, `edges/${id}`, "label"))
      expect(Array.map(numbers, (marks) => Array.map(Array.filter(marks, isText), (t) => t.lines))).toEqual([
        [["1"]],
        [],
        [["2"]]
      ])
      expect(Array.map(notesOf(scene), (n) => [n.part, n.lines])).toEqual([
        ["edges/e0", ["1  first"]],
        ["edges/e2", ["2  second"]]
      ])
      expect(Array.map(scene.fit.problems, (p) => [p.code, p.at, p.message])).toEqual([
        ["moved-label", "/edges", "2 line labels are numbered notes under the drawing"]
      ])
    }))

  it.effect("stand from the margin, each 8 under the one before, and make the drawing as much higher", () =>
    Effect.gen(function*() {
      const scene = yield* three({})
      const plain = yield* three({}, [undefined, undefined, undefined])
      // The engine's drawing is 300 high.
      expect(Array.map(notesOf(scene), (n) => [n.anchor, n.x, topOf(n)])).toEqual([
        ["start", 20, Y + 300 + 8],
        ["start", 20, Y + 300 + 8 + 20 + 8]
      ])
      expect([plain.height, scene.height]).toEqual([Y + 300 + 20, Y + 300 + 2 * 28 + 20])
      expect(notesOf(plain)).toEqual([])
      expect(plain.fit.problems).toEqual([])
    }))

  it.effect("wrap at the room between the margins, and at a label's width at the least", () =>
    Effect.gen(function*() {
      // `1`, two spaces, and ten words of 4: 52 characters are 364 wide, and 357 where it is broken anew, at one space.
      const long = times("word", 10)
      const linesAt = (width?: number) =>
        Effect.map(three({ width }, [long]), (scene) => Array.map(notesOf(scene), (n) => n.lines.length))
      // Between margins of 10, 390 has 370 and 370 has 350; 150 has 130, but a label takes 196, for 28 characters.
      expect([yield* linesAt(390), yield* linesAt(370), yield* linesAt(150), yield* linesAt()]).toEqual([
        [1],
        [2],
        [2],
        [1]
      ])
    }))

  it.effect("make the drawing as wide as they are", () =>
    Effect.gen(function*() {
      // 79 + 3 characters are 574 wide; the engine's drawing is 400.
      expect((yield* three({}, [times("word", 16)])).width).toBe(574 + 40)
    }))
})
