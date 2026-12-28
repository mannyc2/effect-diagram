/** `kit/Draw`: the type, room and outlines a drawing is made of, and an author's colours as the look's. */
import * as Draw from "@effect-diagram/core/kit/Draw"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { font, measure } from "./fixtures.ts"
import { look } from "./sheets.ts"

const m = look.metrics

describe("Draw.clamp", () => {
  const cases: ReadonlyArray<readonly [string, readonly [v: number, lo: number, hi: number], number]> = [
    ["a number between the ends", [5, 1, 9], 5],
    ["one under the least", [-5, 1, 9], 1],
    ["one over the most", [12, 1, 9], 9],
    ["the least where the ends have crossed", [5, 9, 1], 9],
    ["the least where they have, though it is over both", [12, 9, 1], 9]
  ]
  for (const [name, args, expected] of cases) {
    it(`gives ${name}`, () => {
      expect(Draw.clamp(...args)).toBe(expected)
    })
  }
})

describe("Draw.marginOf", () => {
  // The look's margins are 40 on a wide page and 10 on a narrow one.
  const cases: ReadonlyArray<readonly [string, number | undefined, full: boolean, number]> = [
    ["the whole of the wide one from 600", 600, true, 40],
    ["the narrow one under 600", 599, true, 10],
    ["the whole of the wide one in no width", undefined, true, 40],
    ["half the wide one from 480 when compact", 480, false, 20],
    ["the narrow one under 480 when compact", 479, false, 10],
    ["half the wide one in no width when compact", undefined, false, 20]
  ]
  for (const [name, room, full, expected] of cases) {
    it(`gives ${name}`, () => {
      expect(Draw.marginOf(m, room, full)).toBe(expected)
    })
  }

  it("is compact unless told", () => {
    expect(Draw.marginOf(m, 1000)).toBe(20)
  })
})

describe("Draw.fontOf", () => {
  it("sets the body's face at the step's size, line and weight", () => {
    expect(Draw.fontOf(m, "title")).toEqual({ family: "half", size: 20, lineHeight: 28 / 20, weight: 600 })
  })

  it("takes the step of a style over the drawing's own, its weight too", () => {
    expect(Draw.fontOf(m, "title", { size: "caption" })).toEqual(Draw.fontOf(m, "caption"))
  })

  it("takes the weight of a style over the step's", () => {
    expect(Draw.fontOf(m, "title", { weight: 300 }).weight).toBe(300)
  })

  it("sets the monospace face when a style asks for it", () => {
    expect(Array.map(["mono", "body"] as const, (face) => Draw.fontOf(m, "body", { font: face }).family)).toEqual([
      m.mono.family,
      "half"
    ])
  })

  it("slants the words only when a style does", () => {
    expect(Array.map([true, false, undefined], (italic) => Draw.fontOf(m, "body", { italic }).style)).toEqual([
      "italic",
      undefined,
      undefined
    ])
  })
})

describe("Draw.strokeWidth", () => {
  it("is the look's stroke of that name, the px given, or what stands in for none", () => {
    expect([
      Draw.strokeWidth(m, "emphasis", 7),
      Draw.strokeWidth(m, 2.5, 7),
      Draw.strokeWidth(m, 0, 7),
      Draw.strokeWidth(m, undefined, 7)
    ]).toEqual([4, 2.5, 0, 7])
  })
})

describe("Draw.wrapWhole", () => {
  // Each character is 8 wide.
  const lines = (text: string, width?: number) => Draw.wrapWhole(measure, text, font, width).lines

  it("breaks between words that fit", () => {
    expect(lines("aa bb cc", 5 * 8)).toEqual(["aa bb", "cc"])
  })

  it("widens to the widest word rather than cut it, and wraps the rest there", () => {
    expect(lines("a abcdef b c", 3 * 8)).toEqual(["a", "abcdef", "b c"])
  })

  it("breaks no word at its hyphen to fill its lines, or to even them out", () => {
    // "ab-" and "cd e" would be a character narrower.
    expect(lines("ab-cd e", 5 * 8)).toEqual(["ab-cd", "e"])
    expect(lines("abcd-efg h", 3 * 8)).toEqual(["abcd-efg", "h"])
  })

  it("keeps a word alone in one line, however narrow", () => {
    expect(lines("abcdef", 8)).toEqual(["abcdef"])
  })

  it("is one line in no width, or an endless one", () => {
    expect([lines("aa bb cc"), lines("aa bb cc", Infinity)]).toEqual([["aa bb cc"], ["aa bb cc"]])
  })
})

describe("the outlines of kit/Draw", () => {
  it("poly runs straight from point to point, a curve's handles at the thirds", () => {
    expect(Draw.poly([1, 2, 10, 2, 10, 11])).toEqual([1, 2, 4, 2, 7, 2, 10, 2, 10, 5, 10, 8, 10, 11])
  })

  it("poly passes over a number with no second one", () => {
    expect([Draw.poly([1, 2, 10, 2, 5]), Draw.poly([1, 2]), Draw.poly([])]).toEqual([[1, 2, 4, 2, 7, 2, 10, 2], [
      1,
      2
    ], []])
  })

  it("lines goes on from where an outline ends, and gives that outline", () => {
    const out = [1, 2]
    expect(Draw.lines(out, 10, 2, 10, 11, 5)).toBe(out)
    expect(out).toEqual(Draw.poly([1, 2, 10, 2, 10, 11]))
  })

  it("quarter leaves along the way it is told and comes in along the other", () => {
    // From (1, 2) to (11, 22): 10 across and 20 down, each handle that share of the way a quarter circle's is.
    const k = Geometry.KAPPA
    expect(Draw.quarter([1, 2], 11, 22, true)).toEqual([1, 2, 1 + 10 * k, 2, 11, 22 - 20 * k, 11, 22])
    expect(Draw.quarter([1, 2], 11, 22, false)).toEqual([1, 2, 1, 2 + 20 * k, 11 - 10 * k, 22, 11, 22])
  })
})

describe("Draw.textBox", () => {
  // Five characters of 8, a line of 20.
  const box = measure({ text: "abcde", font })

  it("is the words' box and 3 px at the sides, 1 above and below, from its anchor", () => {
    expect(Array.map(["start", "middle", "end"] as const, (anchor) => Draw.textBox(box, 100, 50, anchor))).toEqual([
      [97, 49, 46, 22],
      [77, 49, 46, 22],
      [57, 49, 46, 22]
    ])
  })

  it("takes a padding of its own", () => {
    expect(Draw.textBox(box, 100, 50, "start", 10, 5)).toEqual([90, 45, 60, 30])
  })
})

describe("Draw.tinter", () => {
  it("gives a colour a name of its own, and keeps its tint under it", () => {
    const tints = Draw.tinter(look)
    const red = tints.of("red", "accent", "/a")
    const blue = tints.of("blue", "accent", "/b")
    expect(tints.palette).toEqual({ [red]: Look.tint(look, "red").swatch, [blue]: Look.tint(look, "blue").swatch })
    expect(tints.problems).toEqual([])
  })

  it("names a colour the same wherever it is written", () => {
    const tints = Draw.tinter(look)
    const names = [tints.of("red", "accent", "/a"), tints.of("red", "border", "/b")]
    expect(Array.dedupe([...names, Draw.tinter(look).of("red", "accent", "/c")])).toHaveLength(1)
    expect(names[0]).toMatch(/^tint-[0-9a-z]+$/)
  })

  it("gives what stands in for no colour, and says nothing", () => {
    const tints = Draw.tinter(look)
    expect(Array.map([undefined, "", "  "], (css) => tints.of(css, "accent", "/a"))).toEqual([
      "accent",
      "accent",
      "accent"
    ])
    expect([tints.palette, tints.problems]).toEqual([{}, []])
  })

  it("paints nothing for a colour nobody sees", () => {
    const tints = Draw.tinter(look)
    expect(Array.map(["transparent", "#ff000000", "rgba(1, 2, 3, 0)"], (css) => tints.of(css, "accent", "/a")))
      .toEqual(["none", "none", "none"])
    expect([tints.palette, tints.problems]).toEqual([{}, []])
  })

  it("says each place a word that is no colour is written at, and lets the look's stand in", () => {
    const tints = Draw.tinter(look)
    expect([tints.of("redd", "accent", "/a"), tints.of("redd", "border", "/b")]).toEqual(["accent", "border"])
    expect(Array.map(tints.problems, (p) => [p.code, p.at, p.message])).toEqual([
      ["wrong-value", "/a", "redd is no CSS colour; accent stands in"],
      ["wrong-value", "/b", "redd is no CSS colour; border stands in"]
    ])
    expect(tints.palette).toEqual({})
  })
})
