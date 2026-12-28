/**
 * Colours in OKLab and OKLCH: read there and back, mapped into a gamut, and blended. The numbers come from CSS Color
 * 4's own matrices (colourFormulas.ts); its gamut map, a binary search there, is looked for here step by step; and a
 * grey is worked by hand, its lightness being the cube root of its light.
 */
import * as Color from "@effect-diagram/scene/Color"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { apart, channelsOf, labOf, labOfLch, lchOf, linear, ROUNDING, shares, type Space } from "./colourFormulas.ts"

const HEXES = ["#ff0000", "#00ff00", "#0000ff", "#ffffff", "#000000", "#777777", "#3764cd", "#f0e442", "#0a0a0b"]

const rgbaOf = (css: string) => Option.getOrThrow(Color.rgba(css))

/** Each number of a colour, to five places. */
const near = (found: ReadonlyArray<number>, expected: ReadonlyArray<number>, name: string) => {
  expect(found.length, name).toBe(expected.length)
  for (const [i, v] of expected.entries()) expect(found[i], `${name}, ${i}`).toBeCloseTo(v, 5)
}

describe("OKLab and OKLCH", () => {
  for (const hex of HEXES) {
    it(`read ${hex} as their formulas do, and write it back`, () => {
      const lab = labOf(shares(hex))
      near(Color.oklab(rgbaOf(hex)), [...lab, 1], "OKLab")
      expect(Color.fromOklab(...lab)).toBe(hex)
      expect(Color.fromOklch(...lchOf(lab))).toBe(hex)
    })
  }

  it("give a hue from 0 to 360, on both sides of the circle", () => {
    for (const hex of ["#ff0000", "#00ff00", "#0000ff", "#ff00ff"]) {
      const [L, C, hue] = Color.oklch(rgbaOf(hex))
      const expected = lchOf(labOf(shares(hex)))
      near([L, C], [expected[0], expected[1]], hex)
      expect(hue, hex).toBeCloseTo(expected[2], 3)
    }
  })

  it("carry the alpha, which is written when it is under 1", () => {
    expect(Color.oklab([255, 0, 0, 0.25])[3]).toBe(0.25)
    expect(Color.fromOklab(1, 0, 0, 0.5)).toBe("rgba(255, 255, 255, 0.5)")
    expect(Color.fromOklab(1, 0, 0, 7)).toBe("#ffffff")
    expect(Color.fromOklab(0, 0, 0, -1)).toBe("rgba(0, 0, 0, 0)")
  })

  it("write an alpha to four places, and one that rounds to 1 as opaque", () => {
    expect(Color.fromOklab(0, 0, 0, 0.12346)).toBe("rgba(0, 0, 0, 0.1235)")
    expect(Color.fromOklab(0, 0, 0, 0.9999)).toBe("rgba(0, 0, 0, 0.9999)")
    expect(Color.fromOklab(0, 0, 0, 0.99996)).toBe("#000000")
  })

  it("are black where a number is none, and hold lightness and chroma to their ends", () => {
    for (const bad of [NaN, Infinity]) {
      expect(Color.fromOklab(bad, 0, 0)).toBe("#000000")
      expect(Color.fromOklab(0.5, bad, 0)).toBe("#000000")
      expect(Color.fromOklab(0.5, 0, bad)).toBe("#000000")
      expect(Color.fromOklch(bad, 0.1, 0)).toBe("#000000")
      expect(Color.fromOklch(0.5, 0.1, bad)).toBe("#000000")
    }
    // A chroma under 0 is none: 0.6 cubed is a light of 0.216, whose channel is 0.502.
    expect(Color.fromOklch(0.6, -0.1, 30)).toBe("#808080")
    expect(Color.fromOklch(0.6, 9, 30)).toBe(Color.fromOklch(0.6, 0.5, 30))
  })
})

/** The channels held to 0 to 1. */
const clipped = (channels: readonly [number, number, number]): readonly [number, number, number] => {
  const held = (v: number) => Number.clamp(v, { minimum: 0, maximum: 1 })
  return [held(channels[0]), held(channels[1]), held(channels[2])]
}

/**
 * A colour outside a gamut mapped into it, by CSS Color 4's rule and no search: the most chroma, going down by 0.0002,
 * at which clipping moves it less than a just-noticeable difference, clipped.
 */
const mappedByStep = ([L, C, H]: readonly [number, number, number], space: Space) => {
  for (let c = C; c > 0; c -= 0.0002) {
    const at = labOfLch(L, c, H)
    const shown = clipped(channelsOf(at, space))
    if (apart(labOf(shown, space), at) < 0.02) return shown
  }
  return clipped(channelsOf([L, 0, 0], space))
}

describe("Color.toGamut", () => {
  it("leaves a colour the gamut holds as it is", () => {
    for (const hex of HEXES) expect(Color.toGamut(hex), hex).toEqual(Option.some(hex))
    expect(Color.toGamut("rgb(255 0 0 / 0.5)")).toEqual(Option.some("rgba(255, 0, 0, 0.5)"))
    expect(Color.toGamut("color(display-p3 0 1 0)", "p3")).toEqual(Option.some("color(display-p3 0 1 0)"))
    expect(Color.toGamut("color(display-p3 0.25 0.5 0.75 / 0.5)", "p3")).toEqual(
      Option.some("color(display-p3 0.25 0.5 0.75 / 0.5)")
    )
  })

  it("writes sRGB's red, green and blue in Display P3 by the two spaces' matrices", () => {
    for (const hex of ["#ff0000", "#00ff00", "#0000ff", "#3764cd"]) {
      const found = Option.getOrThrow(Color.toGamut(hex, "p3"))
      const inside = String.slice(found, "color(display-p3 ".length, -1)
      const channels = Array.map(String.split(inside, " "), parseFloat)
      const expected = channelsOf(labOf(shares(hex)), "p3")
      expect(channels.length, hex).toBe(3)
      for (const [i, v] of expected.entries()) expect(channels[i], `${hex}, ${i}`).toBeCloseTo(v, 3)
    }
  })

  const outside: ReadonlyArray<readonly [name: string, L: number, C: number, H: number]> = [
    ["a green far out", 0.7, 0.4, 145],
    ["a red", 0.6, 0.35, 25],
    ["a blue", 0.45, 0.37, 265],
    ["a light yellow", 0.95, 0.3, 105],
    ["a dark cyan", 0.3, 0.2, 200],
    ["a pink just outside", 0.7, 0.29, 340]
  ]
  for (const [name, L, C, H] of outside) {
    for (const space of ["srgb", "p3"] as const) {
      it(`takes the chroma off ${name} until ${space} shows it, and no more`, () => {
        const css = Option.getOrThrow(Color.toGamut(`oklch(${L} ${C} ${H})`, space))
        const found = Color.toOklab(css)
        const expected = labOf(mappedByStep([L, C, H], space), space)
        const [l, a, b] = Option.getOrThrow(found)
        expect(apart([l, a, b], expected)).toBeLessThan(ROUNDING)
      })
    }
  }

  it("clips a colour outside by less than anyone sees", () => {
    // Half a hundredth of a channel past the end is well within the just-noticeable difference.
    expect(Color.toGamut("color(srgb 1.005 0 0)")).toEqual(Option.some("#ff0000"))
    expect(Color.toGamut("color(srgb 0.6 -0.005 0.6)")).toEqual(Option.some("#990099"))
  })

  it("is white at a lightness of 1 or more and black at 0 or less, whatever the chroma", () => {
    for (const L of [1, 1.5]) expect(Color.toGamut(`oklch(${L} 0.3 145)`), `${L}`).toEqual(Option.some("#ffffff"))
    for (const L of [0, -1]) expect(Color.toGamut(`oklch(${L} 0.3 145)`), `${L}`).toEqual(Option.some("#000000"))
  })

  it("is none for what is no colour", () => {
    expect(Color.toGamut("nope")).toEqual(Option.none())
  })
})

describe("Color.mix in OKLab", () => {
  it("is one colour at 0, the other at 1, and between them on a straight line", () => {
    const red = labOf(shares("#ff0000"))
    const blue = labOf(shares("#0000ff"))
    expect(Color.mix("#ff0000", "#0000ff", 0)).toEqual(Option.some("#ff0000"))
    expect(Color.mix("#ff0000", "#0000ff", 1)).toEqual(Option.some("#0000ff"))
    for (const t of [0.25, 0.5, 0.9]) {
      const at = (i: 0 | 1 | 2) => red[i] * (1 - t) + blue[i] * t
      const found = labOf(shares(Option.getOrThrow(Color.mix("#ff0000", "#0000ff", t))))
      expect(apart(found, [at(0), at(1), at(2)]), `${t}`).toBeLessThan(ROUNDING)
    }
  })

  it("weighs each colour by its alpha, so one that is clear lends no colour", () => {
    expect(Color.mix("#ff0000", "transparent", 0.5)).toEqual(Option.some("rgba(255, 0, 0, 0.5)"))
    // White at a third over the way to black at 1: a lightness of 0.5 × 1/3 over an alpha of 2/3 is a quarter.
    const found = Option.getOrThrow(Color.mix("rgb(255 255 255 / 0.33333333)", "#000000", 0.5))
    const [r, , , alpha] = rgbaOf(found)
    expect(linear(r / 255)).toBeCloseTo(0.25 ** 3, 2)
    expect(alpha).toBeCloseTo(2 / 3, 4)
  })

  it("is the same piped from the first, and none unless both read", () => {
    expect(pipe("#ff0000", Color.mix("#0000ff", 0.25))).toEqual(Color.mix("#ff0000", "#0000ff", 0.25))
    expect(pipe("#ff0000", Color.mix("#0000ff", 0.25, { gamut: "p3" }))).toEqual(
      Color.mix("#ff0000", "#0000ff", 0.25, { gamut: "p3" })
    )
    for (const space of ["oklab", "oklch"] as const) {
      expect(Color.mix("nope", "#0000ff", 0.5, { space })).toEqual(Option.none())
      expect(Color.mix("#ff0000", "nope", 0.5, { space })).toEqual(Option.none())
    }
  })

  it("writes Display P3 when asked", () => {
    expect(Color.mix("#ffffff", "#ffffff", 0.5, { gamut: "p3" })).toEqual(Option.some("color(display-p3 1 1 1)"))
    expect(Color.mix("#ffffff", "transparent", 0.5, { gamut: "p3", space: "oklch" })).toEqual(
      Option.some("color(display-p3 1 1 1 / 0.5)")
    )
  })
})

describe("Color.mix in OKLCH", () => {
  // Muted enough to lie inside sRGB at every hue, so a blend is the colour written there.
  const at = (hue: number) => `oklch(0.6 0.05 ${hue})`
  const turns: ReadonlyArray<readonly [name: string, arc: "shorter" | "longer", number, number, t: number, number]> = [
    ["the shorter arc forward", "shorter", 10, 50, 0.25, 20],
    ["the shorter arc back", "shorter", 50, 10, 0.25, 40],
    ["the shorter arc forward over 0", "shorter", 350, 10, 0.75, 5],
    ["the shorter arc back over 0", "shorter", 10, 350, 0.75, 355],
    ["half a turn as written", "shorter", 0, 180, 0.25, 45],
    ["half a turn back as written", "shorter", 180, 0, 0.25, 135],
    ["the longer arc back", "longer", 10, 50, 0.25, 290],
    ["the longer arc forward", "longer", 50, 10, 0.25, 130],
    ["the longer arc between hues over 0", "longer", 350, 10, 0.25, 265],
    ["the longer arc between hues over 0, forward", "longer", 10, 350, 0.25, 95],
    ["a whole turn between two of one hue", "longer", 40, 40, 0.25, 130]
  ]
  for (const [name, hue, from, to, t, expected] of turns) {
    it(`goes ${name}`, () => {
      expect(Color.mix(at(from), at(to), t, { space: "oklch", hue })).toEqual(Color.toGamut(at(expected)))
    })
  }

  it("takes the shorter arc unless told", () => {
    expect(Color.mix(at(350), at(10), 0.5, { space: "oklch" })).toEqual(Color.toGamut(at(0)))
  })

  it("gives a grey the other's hue", () => {
    const grey = "oklch(0.6 0 200)"
    expect(Color.mix(grey, at(40), 0.5, { space: "oklch" })).toEqual(Color.toGamut("oklch(0.6 0.025 40)"))
    expect(Color.mix(at(40), grey, 0.5, { space: "oklch" })).toEqual(Color.toGamut("oklch(0.6 0.025 40)"))
  })

  it("weighs lightness and chroma by alpha", () => {
    // (0.4 × 1 + 0.8 × 0.5) / 1.5 and (0.03 × 1 + 0.06 × 0.5) / 1.5, at an alpha of 0.75.
    const mixed = Color.mix("oklch(0.4 0.03 40)", "oklch(0.8 0.06 40 / 0.5)", 0.5, { space: "oklch" })
    expect(mixed).toEqual(Color.toGamut(`oklch(${0.8 / 1.5} ${0.06 / 1.5} 40 / 0.75)`))
  })

  it("is clear where both are", () => {
    expect(Color.mix("transparent", "rgb(255 0 0 / 0)", 0.5, { space: "oklch" })).toEqual(
      Option.some("rgba(0, 0, 0, 0)")
    )
  })
})

describe("Color.mixMany", () => {
  // A grey's lightness is the cube root of its light: half way to white is a light of 0.125, and of 0.75, 0.421875.
  it("blends by weight, whatever the weights sum to", () => {
    expect(Color.mixMany(["#000000", "#ffffff"], [1, 1])).toEqual(Option.some("#636363"))
    expect(Color.mixMany(["#000000", "#ffffff"], [5, 5])).toEqual(Option.some("#636363"))
    expect(Color.mixMany(["#000000", "#ffffff"], [1, 3])).toEqual(Option.some("#aeaeae"))
    expect(Color.mixMany(["#000000", "#ffffff", "#ffffff"], [1, 1, 2])).toEqual(Option.some("#aeaeae"))
  })

  it("blends two as mix does, and a third of no weight changes nothing", () => {
    const two = Color.mix("#ff0000", "#0000ff", 0.25)
    expect(Color.mixMany(["#ff0000", "#0000ff"], [0.75, 0.25])).toEqual(two)
    expect(Color.mixMany(["#ff0000", "#0000ff", "#00ff00"], [0.75, 0.25, 0])).toEqual(two)
  })

  it("is clear where every colour is, and writes the gamut asked for", () => {
    expect(Color.mixMany(["transparent", "rgb(255 0 0 / 0)"], [1, 1])).toEqual(Option.some("rgba(0, 0, 0, 0)"))
    expect(Color.mixMany(["#ffffff"], [2], { gamut: "p3" })).toEqual(Option.some("color(display-p3 1 1 1)"))
  })

  const none: ReadonlyArray<readonly [string, Array.NonEmptyReadonlyArray<string>, ReadonlyArray<number>]> = [
    ["a colour that does not read", ["#000000", "nope"], [1, 1]],
    ["a weight too few", ["#000000", "#ffffff"], [1]],
    ["a weight too many", ["#000000"], [1, 1]],
    ["weights that sum to 0", ["#000000", "#ffffff"], [0, 0]],
    ["weights that sum below 0", ["#000000", "#ffffff"], [1, -2]],
    ["a weight that is no number", ["#000000", "#ffffff"], [1, NaN]],
    ["a weight without end", ["#000000", "#ffffff"], [1, Infinity]]
  ]
  for (const [name, colours, weights] of none) {
    it(`is none for ${name}`, () => {
      expect(Color.mixMany(colours, weights)).toEqual(Option.none())
    })
  }
})
