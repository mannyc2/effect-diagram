/**
 * `kit/Chart`: words and numbers as people write them, arcs, boxes spread along an axis, warnings, and sibling charts on
 * one domain an axis, as Vega-Lite's `resolve` (an axis `"independent"` keeps each chart's own).
 */
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { font, measure } from "./fixtures.ts"

describe("Chart.widest", () => {
  const widest = (text: string) => Chart.widest(measure, font, text) / 8

  const cases: ReadonlyArray<readonly [string, string, characters: number]> = [
    ["the longest word", "a  bcd\nef", 3],
    ["a word up to its hyphen, the hyphen on it", "abcd-efg", 5],
    ["what is after a hyphen, when longer", "ab-cdefg", 5],
    ["a word with its mark at the end whole", "abcd, ef", 5],
    ["nothing for no words", " ", 0],
    ["nothing for no text", "", 0]
  ]
  for (const [name, text, characters] of cases) {
    it(`is as wide as ${name}`, () => {
      expect(widest(text)).toBe(characters)
    })
  }

  it("splits a word where wrapping would", () => {
    expect(Array.map(["-", "/", "–", "—", "_", ".", ":", ",", ";", "|"], (mark) => widest(`abc${mark}de`)))
      .toEqual(Array.replicate(4, 10))
  })

  it("is by how wide each piece is, not how long, where a name is cut at its full stops alone", () => {
    // An m is 20 px wide and any other character 10: `v2.` is 30 and `mmmm` 80.
    const wide = Text.fromTables(
      new Map([["Geist ED", { unitsPerEm: 14, ascent: 12, descent: -2, advance: (cp) => (cp === 0x6d ? 20 : 10) }]])
    )
    expect(Chart.widest(wide, { family: "Geist ED", size: 14 }, "v2.mmmm")).toBe(80)
  })

  it("takes any measure, one that knows nothing of words among them", () => {
    const plain: Text.Measure = ({ text }) => {
      const width = 10 * text.length
      const lines = [typeof text === "string" ? text : ""]
      return { width, height: 14, ascent: 12, lines, widths: [width], truncated: false }
    }
    expect(Chart.widest(plain, font, "a well-known b")).toBe(50)
  })
})

describe("the numbers of kit/Chart", () => {
  it("formatNumber groups thousands and keeps two decimals at most", () => {
    expect(Array.map([1234.567, 1234.5, 1234, -0.005], (v) => Chart.formatNumber(v))).toEqual([
      "1,234.57",
      "1,234.5",
      "1,234",
      "-0.01"
    ])
  })

  it("formatNumber writes up to twenty decimals", () => {
    expect([Chart.formatNumber(1e-20, 20), Chart.formatNumber(0.1234, 3)]).toEqual([
      `0.${String.repeat("0", 19)}1`,
      "0.123"
    ])
  })

  const shares: ReadonlyArray<readonly [string, number, string]> = [
    ["no decimal from a tenth", 0.123, "12%"],
    ["a tenth", 0.1, "10%"],
    ["one decimal under a tenth", 0.054, "5.4%"],
    ["no decimal that is a 0", 0.05, "5%"],
    ["the least it writes as a number", 0.0005, "0.1%"],
    ["a share that would round to nothing", 0.0004, "<0.1%"],
    ["nothing", 0, "0%"],
    ["everything", 1, "100%"],
    ["a share under 0", -0.054, "-5.4%"]
  ]
  for (const [name, share, expected] of shares) {
    it(`percent writes ${name} as ${expected}`, () => {
      expect(Chart.percent(share)).toBe(expected)
    })
  }

  it("formats extreme, scientific, negative-zero, and fractional numbers identically to en-US ICU", () => {
    const cases = [
      0,
      -0,
      1,
      -1,
      12.345,
      1.005,
      -1.005,
      999.999,
      1_234_567.891,
      1e-7,
      -1e-7,
      5e-7,
      4.999e-7,
      1e-20,
      5e-324,
      1e21,
      1.5e21,
      1.23e21,
      1.234e21,
      -1.23456789e25,
      1e100,
      globalThis.Number.MAX_VALUE,
      -globalThis.Number.MAX_VALUE
    ]
    for (const digits of [0, 1, 2, 6, 8]) {
      for (const v of cases) {
        expect(Chart.formatNumber(v, digits), `${v} (${digits})`).toBe(
          v.toLocaleString("en-US", { maximumFractionDigits: digits })
        )
      }
    }
    expect(Chart.formatNumber(NaN)).toBe("NaN")
    expect(Chart.formatNumber(Infinity)).toBe("Infinity")
    expect(Chart.formatNumber(-Infinity)).toBe("-Infinity")
  })
})

describe("the warnings of kit/Chart", () => {
  it("warn puts the value it is given in the place of the one it is at", () => {
    const [problem] = Chart.warn("wrong-value", "/rows/0/value", "below 0", 0)
    expect([problem?.code, problem?.at, problem?.message]).toEqual(["wrong-value", "/rows/0/value", "below 0"])
    expect(problem?.fix).toEqual([{ op: "replace", path: "/rows/0/value", value: 0 }])
  })

  it("warn has no fix with no value to put there", () => {
    expect(Array.map(Chart.warn("wrong-value", "/rows", "no rows"), (p) => p.fix)).toEqual([undefined])
  })

  it("colours says each colour that is none, where it is", () => {
    const found = Chart.colours("wrong-value", [
      ["/rows/0/color", "red"],
      ["/rows/1/color", "redd"],
      ["/rows/2/color", undefined],
      ["/rows/3/color", "#12"]
    ])
    expect(Array.map(found, (p) => [p.at, p.message])).toEqual([
      ["/rows/1/color", "redd is not a CSS colour; the look's colour is drawn"],
      ["/rows/3/color", "#12 is not a CSS colour; the look's colour is drawn"]
    ])
  })

  it("fitted cuts a list or fills it up to a length", () => {
    expect([
      Chart.fitted([1, 2, 3], 2, 0),
      Chart.fitted([1, 2, 3], 3, 0),
      Chart.fitted([1], 3, 0),
      Chart.fitted([], 0, 0)
    ]).toEqual([[1, 2], [1, 2, 3], [1, 0, 0], []])
  })
})

describe("Chart.arc", () => {
  it("is Geometry's own", () => {
    expect(Chart.arc).toBe(Geometry.arc)
  })

  const right = Math.PI / 2
  /** An arc round (100, 200), 50 from it, from one quarter to another, and what is asked of its points. */
  const arc = (from: number, to: number) => {
    const at = (a: number) => [100 + 50 * Math.sin(a * right), 200 - 50 * Math.cos(a * right)] as const
    const out = Chart.arc([...at(from)], 100, 200, 50, from * right, to * right)
    const cubics = Geometry.segmentsOf(out)
    return { out, cubics, end: out.slice(-2), at }
  }

  it("runs clockwise from twelve o'clock, a quarter as one cubic that is a circle's", () => {
    // A quarter circle's handles are 4(√2 − 1)/3 of the radius long.
    const k = 50 * (4 * (Math.SQRT2 - 1)) / 3
    const expected = [100, 150, 100 + k, 150, 150, 200 - k, 150, 200]
    const { out } = arc(0, 1)
    expect(out).toHaveLength(8)
    Array.forEach(expected, (v, i) => expect(out[i]).toBeCloseTo(v, 9))
  })

  const turns: ReadonlyArray<readonly [string, from: number, to: number, cubics: number]> = [
    ["half a quarter", 0, 0.5, 1],
    ["a quarter", 1, 2, 1],
    ["a little over a quarter", 0, 1.1, 2],
    ["a half", 0.5, 2.5, 2],
    ["the whole circle", 0, 4, 4],
    ["a quarter back", 2, 1, 1],
    ["three quarters back", 3, 0, 3],
    ["no way at all", 1, 1, 1]
  ]
  for (const [name, from, to, cubics] of turns) {
    it(`goes ${name} in ${cubics}, and ends there`, () => {
      const made = arc(from, to)
      expect(made.cubics).toBe(cubics)
      Array.forEach(made.at(to), (v, i) => expect(made.end[i]).toBeCloseTo(v, 9))
    })
  }

  it("stays on the circle, whichever way it goes", () => {
    for (const [from, to] of [[0, 3], [3, 0], [0.3, 1.7]] as const) {
      const points = Geometry.flatten(arc(from, to).out)
      expect(points.length).toBeGreaterThan(8)
      const off = Array.map(
        Array.chunksOf(points, 2),
        ([x, y = 0]) => Math.abs(Math.hypot(x - 100, y - 200) - 50)
      )
      // A cubic keeps within 0.03% of a quarter circle.
      expect(Array.every(off, (far) => far < 0.02), `${from} to ${to}`).toBe(true)
    }
  })
})

describe("Chart.spread", () => {
  const cases: ReadonlyArray<
    readonly [string, wish: ReadonlyArray<number>, size: ReadonlyArray<number>, expected: ReadonlyArray<number>]
  > = [
    ["leaves boxes where they want to be when they fit", [0, 50, 90], [10, 10, 10], [0, 50, 90]],
    ["leaves boxes that are just the gap apart", [0, 12, 24], [10, 10, 10], [0, 12, 24]],
    // Each of these moves as far one way as the other the other way.
    ["moves two at one place both ways", [50, 50], [10, 10], [44, 56]],
    ["takes a box's own size into account", [50, 50], [20, 6], [39, 61]],
    ["keeps the order, though the wishes are the other way", [50, 40], [10, 10], [39, 51]],
    ["leaves one far off alone", [50, 50, 200], [10, 10, 10], [44, 56, 200]],
    // The last two spread to 14 and 26, clear of the first.
    ["moves only the crowd", [0, 20, 20], [10, 10, 10], [0, 14, 26]],
    // The last two would spread to 4 and 16, over the first: all three move, their mean kept at 20/3.
    ["moves those that a crowd reaches", [0, 10, 10], [10, 10, 10], [20 / 3 - 12, 20 / 3, 20 / 3 + 12]],
    ["gives one box its wish", [7], [10], [7]],
    ["gives nothing for nothing", [], [], []]
  ]
  for (const [name, wish, size, expected] of cases) {
    it(name, () => {
      const at = Chart.spread(wish, size, 2)
      expect(at).toHaveLength(expected.length)
      Array.forEach(expected, (v, i) => expect(at[i]).toBeCloseTo(v, 9))
    })
  }

  it("leaves no better place for any of them, whatever they wish", () => {
    // Moving every box of a run that touches must not bring them nearer: their moves add up to nothing, run by run.
    const wish = [30, 10, 12, 80, 78, 79, 200]
    const size = [10, 4, 8, 6, 12, 2, 5]
    const at = Chart.spread(wish, size, 3)
    const gaps = Array.map(at.slice(1), (y, i) => y - (at[i] ?? 0) - (size[i] ?? 0))
    expect(Array.every(gaps, (gap) => gap > 3 - 1e-9)).toBe(true)
    const runs = Array.reduce(at, [Array.empty<number>()], (out, y, i) => {
      const moved = y - (wish[i] ?? 0)
      return i > 0 && (gaps[i - 1] ?? 0) > 3 + 1e-9
        ? [...out, [moved]]
        : [...out.slice(0, -1), [...(out.at(-1) ?? []), moved]]
    })
    expect(runs).toHaveLength(3)
    Array.forEach(runs, (moved) => expect(Number.sumAll(moved)).toBeCloseTo(0, 9))
  })
})

describe("Chart.resolveDomains", () => {
  it("resolves siblings' domains: shared is the union on every sibling with one, independent keeps each", () => {
    const siblings: ReadonlyArray<Chart.Domains> = [{ x: [0, 10], y: [0, 5] }, { y: [-2, 3] }, { x: [5, 20] }]
    expect(Chart.resolveDomains(siblings)).toEqual([
      { x: [0, 20], y: [-2, 5] },
      { x: undefined, y: [-2, 5] },
      { x: [0, 20], y: undefined }
    ])
    expect(Chart.resolveDomains(siblings, { scale: { y: "independent" } })).toEqual([
      { x: [0, 20], y: [0, 5] },
      { x: undefined, y: [-2, 3] },
      { x: [0, 20], y: undefined }
    ])
  })

  it("resolves an axis no sibling has a domain on to none", () => {
    expect(Chart.resolveDomains([{ y: [1, 2] }, { y: [4, 7] }], { scale: { x: "shared", y: "shared" } })).toEqual([
      { x: undefined, y: [1, 7] },
      { x: undefined, y: [1, 7] }
    ])
  })

  it("keeps each sibling's own across when that axis is the independent one", () => {
    expect(Chart.resolveDomains([{ x: [3, 4], y: [1, 2] }, { x: [0, 9], y: [5, 6] }], { scale: { x: "independent" } }))
      .toEqual([{ x: [3, 4], y: [1, 6] }, { x: [0, 9], y: [1, 6] }])
  })
})
