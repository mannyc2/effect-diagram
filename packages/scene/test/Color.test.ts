/**
 * Colours read as CSS Color 4 writes them, written as #rrggbb, laid one over another, compared by WCAG 2 and washed onto
 * a canvas. The channels are worked by hand; the contrasts by WCAG's formula, written again in colourFormulas.ts.
 */
import * as Color from "@effect-diagram/scene/Color"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { apart, channelsOf, contrast, labOf, shares } from "./colourFormulas.ts"

/** What a colour reads as, to a hundredth of a step of a channel: a wider space comes back through OKLab. */
const near = (css: string, expected: Color.Rgba) => {
  const found = Option.getOrElse(Color.rgba(css), (): ReadonlyArray<number> => [])
  expect(found.length, css).toBe(4)
  for (const [i, v] of expected.entries()) expect(found[i], `${css}, channel ${i}`).toBeCloseTo(v, 2)
}

describe("the colours Color.rgba reads", () => {
  const read: ReadonlyArray<readonly [string, string, Color.Rgba]> = [
    ["the first name of the list", "aliceblue", [240, 248, 255, 1]],
    ["the last name of the list", "yellowgreen", [154, 205, 50, 1]],
    ["a name in capitals with spaces round it", " RebeccaPurple ", [102, 51, 153, 1]],
    ["a grey spelt with an e", "darkslategrey", [47, 79, 79, 1]],
    ["cyan, which is aqua", "cyan", [0, 255, 255, 1]],
    ["magenta, which is fuchsia", "magenta", [255, 0, 255, 1]],
    ["transparent", "transparent", [0, 0, 0, 0]],
    ["three digits, each twice", "#f8a", [255, 136, 170, 1]],
    ["four digits, the last its alpha", "#f8a3", [255, 136, 170, 0.2]],
    ["six digits", "#12AB07", [18, 171, 7, 1]],
    ["eight digits, the last two its alpha", "#12ab0733", [18, 171, 7, 0.2]],
    ["rgb() with spaces", "rgb( 1  2 3 )", [1, 2, 3, 1]],
    ["rgb() with commas", "rgb(1, 2, 3)", [1, 2, 3, 1]],
    ["rgba() with commas", "rgba(1, 2, 3, 0.25)", [1, 2, 3, 0.25]],
    ["an alpha after a slash, a percentage", "rgb(1 2 3 / 25%)", [1, 2, 3, 0.25]],
    ["channels as percentages of 255", "rgb(100% 20% 0%)", [255, 51, 0, 1]],
    ["numbers with a sign, a power or no digit before the point", "rgb(+1e2 2.5 .5)", [100, 2.5, 0.5, 1]],
    ["channels past their ends, held to them", "rgb(300 -5 0 / 2)", [255, 0, 0, 1]],
    ["an alpha under 0, held to it", "rgb(1 2 3 / -1)", [1, 2, 3, 0]],
    // By hand: chroma (1 - |2 × 0.4 - 1|) × 0.5 = 0.4 over a floor of 0.2, and at 210 degrees green is half way.
    ["hsl()", "hsl(210 50% 40%)", [51, 102, 153, 1]],
    ["hsla() with commas and plain shares", "hsla(210, 50, 40, 0.5)", [51, 102, 153, 0.5]],
    ["a hue of no saturation", "hsl(77 0% 20%)", [51, 51, 51, 1]],
    ["a saturation over 100%, held to it", "hsl(0 300% 50%)", [255, 0, 0, 1]],
    ["a saturation under 0, held to it", "hsl(0 -50% 20%)", [51, 51, 51, 1]],
    ["a lightness over 100%, white", "hsl(0 100% 150%)", [255, 255, 255, 1]],
    ["a lightness under 0, black", "hsl(0 100% -10%)", [0, 0, 0, 1]],
    ["oklab() of a grey", "oklab(1 0 0)", [255, 255, 255, 1]],
    ["color() in sRGB", "color(srgb 1 0.2 0)", [255, 51, 0, 1]],
    ["color() in percentages with an alpha", "color(srgb 100% 20% 0% / 50%)", [255, 51, 0, 0.5]],
    ["color() in Display P3, inside sRGB", "color(display-p3 0.2 0.2 0.2)", [51, 51, 51, 1]],
    ["color() in Display P3, clipped into sRGB", "color(display-p3 0 1 0)", [0, 255, 0, 1]]
  ]
  for (const [name, css, expected] of read) {
    it(`reads ${name}`, () => near(css, expected))
  }

  // The six corners of the hue circle, and the units a hue is written in: 120 degrees is lime.
  const hues: ReadonlyArray<readonly [string, Color.Rgba]> = [
    ["0", [255, 0, 0, 1]],
    ["60", [255, 255, 0, 1]],
    ["120", [0, 255, 0, 1]],
    ["180", [0, 255, 255, 1]],
    ["240", [0, 0, 255, 1]],
    ["300", [255, 0, 255, 1]],
    ["120deg", [0, 255, 0, 1]],
    ["-240", [0, 255, 0, 1]],
    ["840", [0, 255, 0, 1]],
    ["0.25turn", [127.5, 255, 0, 1]],
    ["100grad", [127.5, 255, 0, 1]],
    [`${Math.PI / 2}rad`, [127.5, 255, 0, 1]]
  ]
  for (const [hue, expected] of hues) {
    it(`reads the hue ${hue}`, () => near(`hsl(${hue} 100% 50%)`, expected))
  }

  it("reads every name it lists, a grey as its gray", () => {
    for (const name of Color.names()) expect(Option.isSome(Color.rgba(name)), name).toBe(true)
    const greys = Array.filter(Color.names(), String.includes("grey"))
    expect(greys.length).toBe(7)
    for (const name of greys) expect(Color.rgba(name), name).toEqual(Color.rgba(String.replace(name, "grey", "gray")))
  })

  it("reads OKLab and OKLCH as the colour their formulas give", () => {
    const [r, g, b] = channelsOf([0.6, 0.1, -0.05])
    near("oklab(0.6 0.1 -0.05)", [r * 255, g * 255, b * 255, 1])
    // A percentage of a or b is of 0.4, and of chroma as well.
    near("oklab(60% 25% -12.5%)", [r * 255, g * 255, b * 255, 1])
    const [r2, g2, b2] = channelsOf([0.6, 0, 0.1])
    near("oklch(0.6 0.1 90)", [r2 * 255, g2 * 255, b2 * 255, 1])
    near("oklch(60% 25% 0.25turn / 0.5)", [r2 * 255, g2 * 255, b2 * 255, 0.5])
  })
})

describe("what is no colour", () => {
  const none = [
    "",
    "nope",
    "currentcolor",
    "ff8800",
    "#",
    "#12",
    "#12345",
    "#1234567",
    "#123456789",
    "#ggg",
    "rgb()",
    "rgb(1 2)",
    "rgb(1 2 3 4 5)",
    "rgb(1 2 x)",
    "rgb(1 2 3 / x)",
    "rgb(1 2 3px)",
    "rgb(,1,2,3)",
    "rgb(1,,2,3)",
    "rgb(1 2 3 /)",
    "rgb(1 2 3",
    "rgb 1 2 3",
    "hsl(x 50% 50%)",
    "hsl(10foo 50% 50%)",
    "hsl(10 x 50%)",
    "hsl(10 50% x)",
    "oklab(1 2)",
    "oklab(1 x 0)",
    "oklch(1 0.1 x)",
    "color(srgb 1 1)",
    "color(rec2020 1 1 1)",
    "lab(50 0 0)"
  ]
  for (const css of none) {
    it(`is ${css === "" ? "nothing" : css}`, () => {
      expect(Color.rgba(css)).toEqual(Option.none())
      expect(Color.toOklab(css)).toEqual(Option.none())
      expect(Color.ratio(css, "#ffffff")).toEqual(Option.none())
      expect(Color.ratio("#ffffff", css)).toEqual(Option.none())
      expect(Color.distance(css, "#ffffff")).toEqual(Option.none())
    })
  }
})

describe("Color.hex", () => {
  it("writes two digits a channel, rounded and held to 0 to 255", () => {
    expect(Color.hex(1, 10, 16)).toBe("#010a10")
    expect(Color.hex(1.4, 1.5, 254.5)).toBe("#0102ff")
    expect(Color.hex(-1, 256, 0)).toBe("#00ff00")
  })
})

describe("Color.over", () => {
  // Black at a fifth on white is 0.8 × 255 = 204, cc.
  const laid: ReadonlyArray<readonly [string, readonly [string, string, number?], string]> = [
    ["lays a colour at the opacity given", ["#000000", "#ffffff", 0.2], "#cccccc"],
    ["lays a colour at its own alpha", ["rgb(0 0 0 / 0.2)", "#ffffff"], "#cccccc"],
    ["lays a colour at both, multiplied", ["rgb(0 0 0 / 0.5)", "#ffffff", 0.4], "#cccccc"],
    ["lays each channel apart", ["#ff0033", "#0000cc", 0.2], "#3300ad"],
    ["holds an opacity over 1 to it", ["rgb(0 0 0 / 0.2)", "#ffffff", 5], "#cccccc"],
    ["shows only the ground at an opacity under 0", ["#000000", "#ffffff", -1], "#ffffff"],
    ["takes an opacity that is no number as 1", ["rgb(0 0 0 / 0.2)", "#ffffff", NaN], "#cccccc"],
    ["leaves an opaque colour as it is written", ["Red", "#ffffff"], "Red"],
    ["leaves a colour that does not read", ["nope", "#ffffff", 0.2], "nope"],
    ["leaves a colour over a ground that does not read", ["#000000", "nope", 0.2], "#000000"]
  ]
  for (const [name, [fg, bg, alpha], expected] of laid) {
    it(name, () => {
      expect(Color.over(fg, bg, alpha)).toBe(expected)
    })
  }
})

describe("Color.ratio", () => {
  it("is 21 for black on white and 1 for a colour on itself", () => {
    expect(Color.ratio("black", "white")).toEqual(Option.some(21))
    expect(Color.ratio("#3764cd", "#3764cd")).toEqual(Option.some(1))
  })

  it("is WCAG's formula, whichever comes first", () => {
    // #0a0a0a is on the straight part of the curve, #0b0b0b just past it.
    const pairs = [["#0a0a0a", "#000000"], ["#0b0b0b", "#000000"], ["#ff0000", "#00ff00"], ["#0000ff", "#fedcba"]]
    for (const [a = "", b = ""] of pairs) {
      expect(Option.getOrThrow(Color.ratio(a, b)), `${a} on ${b}`).toBeCloseTo(contrast(a, b), 9)
      expect(Color.ratio(b, a)).toEqual(Color.ratio(a, b))
    }
  })

  it("takes both colours as opaque", () => {
    expect(Color.ratio("rgb(0 0 0 / 0.1)", "rgb(255 255 255 / 0)")).toEqual(Option.some(21))
  })
})

describe("Color.distance", () => {
  it("is the length between the two in OKLab", () => {
    for (const [a, b] of [["#ff0000", "#0000ff"], ["#123456", "#fedcba"], ["#777777", "#787878"]] as const) {
      const expected = apart(labOf(shares(a)), labOf(shares(b)))
      expect(Option.getOrThrow(Color.distance(a, b)), `${a} to ${b}`).toBeCloseTo(expected, 5)
    }
  })
})

describe("Color.wash", () => {
  const BLACK: Color.Rgba = [0, 0, 0, 1]

  it("is as strong as asked where nothing must be read on it", () => {
    expect(Color.wash(BLACK, "#ffffff", [], [], 0.4)).toBe("#999999")
    expect(Color.wash([255, 0, 51, 0.1], "#0000cc", [], [], 0.2)).toBe("#3300ad")
  })

  // By hand, for black on a grey: 3:1 asks a luminance of 0.1, which 90 is the first grey over (89 is 0.0999), and
  // white less 0.64 is 92; 4.5:1 asks 0.175, which 117 is the first over, and white less 0.54 is 117.
  it("is the strongest on which a line keeps 3:1", () => {
    expect(Color.wash(BLACK, "#ffffff", ["#000000"], [], 1)).toBe("#5c5c5c")
  })

  it("is the strongest on which a word keeps 4.5:1", () => {
    expect(Color.wash(BLACK, "#ffffff", [], ["#000000"], 1)).toBe("#757575")
  })

  it("is held by the one that reads worst, of lines and of words", () => {
    expect(Color.wash(BLACK, "#ffffff", ["#000000"], ["#000000"], 1)).toBe("#757575")
    expect(Color.wash(BLACK, "#ffffff", ["#ffffff", "#000000"], [], 1)).toBe("#5c5c5c")
  })

  it("is held between no wash and a whole one", () => {
    expect(Color.wash(BLACK, "#ffffff", [], [], 7)).toBe("#000000")
    for (const most of [0, -1, NaN]) expect(Color.wash(BLACK, "White", [], [], most), `${most}`).toBe("White")
  })

  it("is the canvas as given where no wash keeps them, or one does not read", () => {
    // White on white less three tenths of black is 2.1:1 at best.
    expect(Color.wash(BLACK, "White", ["#ffffff"], [], 0.3)).toBe("White")
    expect(Color.wash(BLACK, "White", ["nope"], [], 1)).toBe("White")
    expect(Color.wash(BLACK, "White", [], ["nope"], 1)).toBe("White")
  })

  it("takes a canvas that does not read as white", () => {
    expect(Color.wash(BLACK, "nope", [], [], 0.4)).toBe("#999999")
  })
})
