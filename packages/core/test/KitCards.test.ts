/**
 * What a `kit/Sheet` has ready for a drawing: words measured, cards of words, legends, press targets, the parts of a
 * collection and an author's colours. A body's character is 7 wide and its line 20, a caption's 6 and 16; the grid is 4.
 */
import type * as Sheet from "@effect-diagram/core/kit/Sheet"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { isText } from "./fixtures.ts"
import { type Asks, boxOf, drawnBy, items, sheet, topOf, wordsOf } from "./sheets.ts"

const fill = { fill: "surface" }

/** What a drawing drew, found under a frame at the origin that keeps every place as it was drawn, 40 further in. */
const drawing = (draw: (s: Sheet.Sheet) => void, asks?: Asks) => {
  const s = sheet(items("a", "b", "c"), asks)
  draw(s)
  return s.done({ plot: [0, 0, 500, 500] })
}
const placed = (m: Scene.Rect) => [m.x - 40, m.y - 40, m.width, m.height]

describe("the words of a sheet", () => {
  const s = sheet()

  it("are as wide and high as their lines, in the text's colour unless told", () => {
    const words = s.words("abc\nde", "body")
    const tinted = s.words("abc", "caption", { fill: "text2" })
    expect([words.given, words.width, words.height, words.fill]).toEqual([true, 21, 40, "text"])
    expect([tinted.width, tinted.height, tinted.fill, tinted.font.size]).toEqual([18, 16, "text2", 12])
  })

  it("take no room when none are given", () => {
    const none = s.words(undefined, "body")
    expect([none.given, none.width, none.height]).toEqual([false, 0, 0])
  })

  it("are set in the style told", () => {
    const { font } = s.words("abc", "body", { weight: 600, italic: true })
    expect([font.weight, font.style]).toEqual([600, "italic"])
  })

  // Four characters wide.
  const wraps: ReadonlyArray<readonly [string, string, Parameters<typeof s.words>[2], ReadonlyArray<string>]> = [
    ["cut a word too wide for the room", "abcdef ghi", {}, ["abc-", "def", "ghi"]],
    ["keep a word whole when told", "abcdef ghi", { keep: "words" }, ["abcdef", "ghi"]],
    ["keep a word whole at its hyphen too when told", "abcdef-ghi", { keep: "words" }, ["abcdef-ghi"]],
    ["keep only the pieces of a word whole when told", "abcdef-ghi", { keep: "pieces" }, ["abcdef-", "ghi"]],
    ["keep words that fit in the room", "abc def", { keep: "words" }, ["abc", "def"]],
    ["keep pieces that fit in the room", "abc def", { keep: "pieces" }, ["abc", "def"]],
    ["stop at the rows told", "abc def ghi", { rows: 2 }, ["abc", "def…"]]
  ]
  for (const [name, text, how, expected] of wraps) {
    it(name, () => {
      expect(s.words(text, "body", { width: 4 * 7, ...how }).box.lines).toEqual(expected)
    })
  }

  it("stay in one line where they are given no width", () => {
    expect(s.words("abc de fghi", "body", { keep: "pieces" }).box.lines).toEqual(["abc de fghi"])
  })
})

describe("a card of words", () => {
  const lines = (s: Sheet.Sheet) =>
    [["name", s.words("abcd", "body")], ["text", s.words("ab\nc", "caption"), "items/b"]] as const

  it("is as wide as its widest words and as high as all, with its padding and the grid between", () => {
    const s = sheet()
    const { height, width } = s.card(lines(s))
    expect([width, height]).toEqual([28 + 2 * 12, 20 + 4 + 32 + 2 * 8])
    const tight = s.card(lines(s), [1, 2])
    expect([tight.width, tight.height]).toEqual([28 + 2 * 1, 20 + 4 + 32 + 2 * 2])
  })

  it("is its padding alone with no words", () => {
    const { height, width } = sheet().card([])
    expect([width, height]).toEqual([24, 16])
  })

  it("leaves out words that were not given, and the room between", () => {
    const s = sheet()
    const { height, width } = s.card([["none", s.words(undefined, "body")], ...lines(s)])
    expect([width, height]).toEqual([52, 72])
  })

  it.effect("draws its box and its words one under another, each of the part it is told", () =>
    Effect.gen(function*() {
      const made = yield* drawing((s) => s.card(lines(s)).draw("items/a", [100, 50, 60, 80], fill))
      const box = boxOf(made, "items/a")
      expect([box.id, placed(box), box.radius]).toEqual(["items/a#box", [100, 50, 60, 80], 3])
      const words = Array.filter(made.marks, isText)
      expect(Array.map(words, (m) => [m.id, m.part, m.x - 40])).toEqual([
        ["items/a#name", "items/a", 112],
        ["items/b#text", "items/b", 112]
      ])
      // Under the padding of 8, a line of 20 and the grid.
      expect(Array.map(words, (m) => topOf(m) - 40)).toEqual([58, 58 + 20 + 4])
    }))

  it.effect("rounds its box as told", () =>
    Effect.gen(function*() {
      const made = yield* drawing((s) => s.card([]).draw("items/a", [0, 0, 9, 9], fill, { radius: 7, role: "note" }))
      expect(boxOf(made, "items/a", "note").radius).toBe(7)
    }))
})

describe("a legend", () => {
  const entry = (id: string, text: string, line?: boolean) => ({
    of: { part: `items/${id}` },
    text,
    paint: line === true ? { stroke: "accent" } : { fill: "accent" },
    ...(line === undefined ? {} : { line })
  })
  /** Where each entry's words start, from the legend's corner. */
  const starts = (scene: Scene.Scene) =>
    Array.map(["a", "b", "c"], (id) => {
      const words = wordsOf(scene, `items/${id}`, "legend")
      return [words.x - 40, topOf(words) - 40]
    })
  const three = [entry("a", "abcd"), entry("b", "ab"), entry("c", "abc")]

  it.effect("sets a swatch and its words an entry, side by side", () =>
    Effect.gen(function*() {
      const made = yield* drawing((s) => s.legend(three, 400).draw([0, 0]))
      // Each starts 20 after its swatch does, and 20 lie between two: 20 + 24 + 20, then 20 + 12 + 20.
      expect(starts(made)).toEqual([[20, 0], [64 + 20, 0], [116 + 20, 0]])
      const swatch = boxOf(made, "items/a", "legend")
      // 12 by 8, in the middle of the words' first line of 16.
      expect([placed(swatch), swatch.radius, swatch.paint]).toEqual([[0, 4, 12, 8], 2, { fill: "accent" }])
    }))

  it.effect("goes on in a new row where the next does not fit, and says how high it is", () =>
    Effect.gen(function*() {
      let height = 0
      const made = yield* drawing((s) => {
        const legend = s.legend(three, 100)
        height = legend.height
        legend.draw([7, 9])
      })
      // Two of 44 and 32 with 20 between are 96; the third starts a row 16 and the grid down.
      expect(starts(made)).toEqual([[27, 9], [27 + 64, 9], [27, 29]])
      expect(height).toBe(16 + 4 + 16)
    }))

  it.effect("wraps words wider than its room after the swatch", () =>
    Effect.gen(function*() {
      const made = yield* drawing((s) =>
        s.legend([entry("a", "abcd efgh"), entry("b", "abcdef")], 20 + 5 * 6).draw([0, 0])
      )
      expect(wordsOf(made, "items/a", "legend").lines).toEqual(["abcd", "efgh"])
      const narrow = yield* drawing((s) => s.legend([entry("a", "ab cd")], 10).draw([0, 0]))
      expect(wordsOf(narrow, "items/a", "legend").lines).toEqual(["ab", "cd"])
    }))

  it.effect("draws a line's swatch as a stroke of it, as thick as emphasis", () =>
    Effect.gen(function*() {
      const made = yield* drawing((s) =>
        s.legend([entry("a", "abcd", true), entry("b", "ab", false)], 400).draw([0, 0])
      )
      const [line] = drawnBy(made, "items/a", "legend")
      const { height, width, x, y } = Scene.bounds(line === undefined ? [] : [line])
      expect([x - 40, y - 40, width, height]).toEqual([0, 8, 12, 0])
      expect(line?.paint).toEqual({ stroke: "accent", strokeWidth: 4 })
      expect(boxOf(made, "items/b", "legend").width).toBe(12)
    }))

  it.effect("moves an entry with its part", () =>
    Effect.gen(function*() {
      const rules = [{ _tag: "Nudge", targets: ["b"], dx: 1, dy: 2 }] as const
      const made = yield* drawing((s) => s.legend(three, 400).draw([0, 0]), { rules })
      expect(starts(made)).toEqual([[20, 0], [84 + 14, 28], [136, 0]])
      expect(placed(boxOf(made, "items/b", "legend"))).toEqual([64 + 14, 4 + 28, 12, 8])
    }))
})

describe("a press target", () => {
  const cases: ReadonlyArray<readonly [string, Sheet.Box, expected: Sheet.Box]> = [
    ["is the box where that is large enough", [100, 50, 30, 40], [100, 50, 30, 40]],
    ["is 24 across at least, as much at each side", [100, 50, 10, 40], [93, 50, 24, 40]],
    ["is 24 down at least, as much above as below", [100, 50, 30, 4], [100, 40, 30, 24]]
  ]
  for (const [name, box, expected] of cases) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const made = yield* drawing((s) => s.press("items/a", box))
        expect(placed(boxOf(made, "items/a"))).toEqual(expected)
      }))
  }

  it.effect("lies under every mark, with no paint of its own", () =>
    Effect.gen(function*() {
      const made = yield* drawing((s) => {
        s.rect("items/b", "", [0, 0, 9, 9], fill)
        s.press("items/a", [0, 0, 30, 30])
        s.press("items/c", [0, 0, 30, 30], "handle", { fill: "none" })
      })
      expect(Array.map(made.marks, (m) => [m.id, m.role, m.paint])).toEqual([
        ["items/a", "node", undefined],
        ["items/c", "handle", { fill: "none" }],
        ["items/b", "node", fill]
      ])
    }))
})

describe("the parts and colours of a sheet", () => {
  it("keyed gives a collection's elements by their parts' keys", () => {
    const list = [{ id: "a" }, { id: "b" }, {}]
    expect(sheet().keyed("items", list)).toEqual([["items/a", list[0]], ["items/b", list[1]], ["items/#2", {}]])
    expect(sheet().keyed("items")).toEqual([])
  })

  it.effect("colour gives an author's own, or the look's and says why", () =>
    Effect.gen(function*() {
      const s = sheet()
      expect([
        s.colour("red", "accent", "wrong-value", "/a"),
        s.colour(undefined, "accent", "wrong-value", "/b"),
        s.colour("redd", "accent", "wrong-value", "/c")
      ]).toEqual(["red", "accent", "accent"])
      const { layout } = yield* s.done()
      expect(Array.map(layout, (p) => [p.at, p.message])).toEqual([
        ["/c", "redd is not a CSS colour; the look's colour is drawn"]
      ])
    }))

  it("onFill gives the look's own words' colour where one reads on the fill", () => {
    expect([sheet().onFill("accent"), sheet().onFill("canvas")]).toEqual(["textOnAccent", "text"])
  })
})
