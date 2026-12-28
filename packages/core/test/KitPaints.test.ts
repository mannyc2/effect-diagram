/**
 * `kit/Chart`'s paints: colours by how they stand out from each other. The colours are black, white and greys whose
 * contrast is known: black on white is 21, `#767676` on white 4.54 and `#777777` 4.48, `#949494` on white 3.03 and
 * `#959595` 2.99, and on black it is 21 over that.
 */
import * as Chart from "@effect-diagram/core/kit/Chart"
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Order from "effect/Order"
import { look } from "./sheets.ts"

const BLACK = "#000000"
const WHITE = "#ffffff"
/** Stands out from black and from white: 3.95 and 5.32. */
const GREY = "#808080"

/** A look on white by day and on black by night, every colour of its series a grey that reads on both. */
const greys = (light: Partial<Look.Palette> = {}, dark: Partial<Look.Palette> = {}): Look.Look => {
  const both = { accent: GREY, strong: GREY, categorical: Array.replicate(GREY, 8), textOnAccent: WHITE }
  return Look.merge(look, {
    light: { ...both, canvas: WHITE, text: BLACK, ...light },
    dark: { ...both, canvas: BLACK, text: WHITE, ...dark }
  })
}
/** The same by day alone. */
const day = (light: Partial<Look.Palette> = {}): Look.Look => ({ ...greys(light), dark: undefined })

describe("the colours of kit/Chart", () => {
  it("cssColor is a colour that can be painted, else none", () => {
    expect(Array.map(["red", "#12f", "redd", "", undefined], (c) => Chart.cssColor(c))).toEqual([
      "red",
      "#12f",
      undefined,
      undefined,
      undefined
    ])
  })

  const cases: ReadonlyArray<readonly [string, Parameters<typeof Chart.colourOf>, string]> = [
    ["a bar's fill first", ["bar", { fill: "red", stroke: "blue" }, "green", "strong"], "red"],
    ["a bar's stroke where it has no fill", ["bar", { stroke: "blue" }, "green", "strong"], "blue"],
    ["a line's stroke first", ["line", { fill: "red", stroke: "blue" }, "green", "strong"], "blue"],
    ["a line's fill where it has no stroke", ["line", { fill: "red" }, "green", "strong"], "red"],
    ["the model's own where no rule gives one", ["bar", {}, "green", "strong"], "green"],
    ["the look's where the model's own is no colour", ["bar", {}, "greeen", "strong"], "strong"],
    ["the look's where there is no other", ["line", {}, undefined, "strong"], "strong"],
    ["the accent unless told", ["line", {}], "accent"]
  ]
  for (const [name, args, expected] of cases) {
    it(`colourOf takes ${name}`, () => {
      expect(Chart.colourOf(...args)).toBe(expected)
    })
  }

  it("SLICES are the eight categorical colours, each once, the blue one first", () => {
    expect(Chart.SLICES[0]).toBe("categorical.4")
    expect(Array.sort(Chart.SLICES, Order.String)).toEqual(Array.makeBy(8, (i) => `categorical.${i}`))
  })
})

describe("how far two colours stand out", () => {
  it("is the lower contrast of the two schemes, and which one that is", () => {
    const { ratio, worst } = Chart.paints(greys())
    expect(worst(WHITE, "canvas")).toEqual({ ratio: 1, scheme: "light" })
    expect(worst("canvas", BLACK)).toEqual({ ratio: 1, scheme: "dark" })
    expect(ratio(GREY, "canvas")).toBeCloseTo(3.95, 2)
    // A token is read in each scheme: the text turns with the canvas.
    expect(worst("text", "canvas").ratio).toBeCloseTo(21, 9)
  })

  it("is worked out in the one scheme of a look without a dark one", () => {
    expect(Chart.paints(day()).worst(BLACK, "canvas")).toEqual({ ratio: 21, scheme: "light" })
  })

  it("is endless for what is no colour", () => {
    expect(Chart.paints(greys()).ratio("nope", "canvas")).toBe(Infinity)
  })

  it("goes round the categorical colours, however many each scheme has", () => {
    // Two by day and three by night: the sixth is the first again, and the fourth is not.
    const { ratio } = Chart.paints(greys({ categorical: [BLACK, GREY] }, { categorical: [WHITE, GREY, GREY] }))
    expect(ratio("categorical.0", "canvas")).toBeCloseTo(21, 9)
    expect(ratio("categorical.6", "canvas")).toBeCloseTo(21, 9)
    expect(ratio("categorical.4", "canvas")).toBeLessThan(6)
    expect(ratio("categorical.3", "canvas")).toBeCloseTo(3.95, 2)
  })

  it("is each look's own", () => {
    const [a, b] = Array.map([greys(), greys({ accent: BLACK }, { accent: WHITE })], (l) => Chart.paints(l))
    expect(a?.ratio("accent", "canvas")).toBeCloseTo(3.95, 2)
    expect(b?.ratio("accent", "canvas")).toBeCloseTo(21, 9)
    expect(a?.ratio("accent", "canvas")).toBeCloseTo(3.95, 2)
  })
})

describe("the colours of series", () => {
  const colours = (drawn: Look.Look, kinds: ReadonlyArray<"bar" | "line">) =>
    Array.map(Chart.paints(drawn).series(kinds), (s) => s.colour)

  it("start with the accent and the strong neutral, and are eight before one comes again", () => {
    const made = colours(greys(), Array.replicate("bar", 9))
    expect(made.slice(0, 2)).toEqual(["accent", "strong"])
    expect(Array.dedupe(made)).toHaveLength(8)
    expect(made[8]).toBe("accent")
  })

  it("leave out the categorical blue, which is the accent's", () => {
    expect(colours(greys(), Array.replicate("bar", 8))).not.toContain("categorical.4")
  })

  it("pass one that is under 3 on the canvas in either scheme over for a line, not for a bar", () => {
    const pale = greys({ strong: "#959595" })
    expect(colours(pale, ["line", "line", "bar"])).toEqual(["accent", "categorical.5", "strong"])
    expect(colours(greys({ strong: "#949494" }), ["line", "line"])).toEqual(["accent", "strong"])
    expect(colours(greys({}, { strong: "#333333" }), ["line", "line"])).toEqual(["accent", "categorical.5"])
  })

  it("keep lines apart by a dash once a colour comes again", () => {
    const made = Chart.paints(greys()).series(Array.replicate("line", 32))
    expect(Array.map(made.slice(0, 8), (s) => s.dash)).toEqual(Array.replicate(undefined, 8))
    const looks = Array.map(made, (s) => Array.join([s.colour, ...Array.map(s.dash ?? [], globalThis.String)], " "))
    expect(Array.dedupe(looks)).toHaveLength(32)
  })

  it("dash no bar", () => {
    const made = Chart.paints(greys()).series(Array.replicate("bar", 20))
    expect(Array.filter(made, (s) => "dash" in s)).toEqual([])
  })

  it("are the accent where no colour reads as a line", () => {
    const flat = { accent: WHITE, strong: WHITE, categorical: Array.replicate(WHITE, 8) }
    expect(colours(day(flat), ["line", "line"])).toEqual(["accent", "accent"])
  })
})

describe("the paint of a fill", () => {
  it("is outlined, a border wide, where it is under 3 on the canvas", () => {
    const { outline } = Chart.paints(day())
    expect(outline("#959595")).toEqual({ fill: "#959595", stroke: "edge", strokeWidth: 2 })
    expect(outline("#949494")).toEqual({ fill: "#949494" })
  })
})

describe("the colour of words on a fill", () => {
  const ink = (drawn: Look.Look, fill: string) => Chart.paints(drawn).onFill(fill)

  it("is the accent's own words' where those read", () => {
    expect(ink(greys(), "#767676")).toEqual(["textOnAccent"])
  })

  it("is the text's where only that does", () => {
    expect(ink(day(), WHITE)).toEqual(["text"])
    // White on #777777 is 4.48, just too little; black on it is 4.69.
    expect(ink(day(), "#777777")).toEqual(["text"])
  })

  it("is one for each scheme where no one colour reads in both", () => {
    // By day the fill is black and by night white; the words of the look are black by day and by night.
    const turned = greys({ accent: BLACK, text: BLACK, textOnAccent: WHITE }, {
      accent: WHITE,
      text: BLACK,
      textOnAccent: WHITE
    })
    const [token, swatch] = ink(turned, "accent")
    expect(swatch).toEqual({ light: WHITE, dark: BLACK })
    expect(token).toMatch(/^ink-\w+$/)
  })

  it("is black or white where none of the look's reads", () => {
    const pale = day({ text: GREY, textOnAccent: GREY })
    expect([ink(pale, WHITE)[1], ink(pale, "#333333")[1]]).toEqual([{ light: BLACK, dark: BLACK }, {
      light: WHITE,
      dark: WHITE
    }])
  })

  it("has a name of its own for each pair of colours", () => {
    const pale = day({ text: GREY, textOnAccent: GREY })
    const names = [ink(pale, WHITE)[0], ink(pale, "#eeeeee")[0], ink(pale, "#333333")[0]]
    expect(names[0]).toBe(names[1])
    expect(names[0]).not.toBe(names[2])
  })

  it("is each fill's, a token's as a colour's", () => {
    const drawn = day({ accent: BLACK, categorical: [WHITE, BLACK] })
    const fills = ["accent", "categorical.0", "categorical.1", "categorical.2", "accent", "categorical.0"]
    expect(Array.map(fills, (fill) => ink(drawn, fill)[0])).toEqual([
      "textOnAccent",
      "text",
      "textOnAccent",
      "text",
      "textOnAccent",
      "text"
    ])
  })
})
