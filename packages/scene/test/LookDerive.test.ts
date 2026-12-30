/**
 * A look from one brand colour, by what `Look.derive` promises of it: hues that follow the brand's, contrast that is
 * reached and not passed by far, and `Look.tint`'s wash, looked for here step by step as its docs give it. Contrast,
 * lightness and hue come from the published formulas (colourFormulas.ts).
 */
import * as Look from "@effect-diagram/scene/Look"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import { contrast, labOf, laidOver, lchOf, shares } from "./colourFormulas.ts"

const lch = (hex: string) => {
  const [L, C, H] = lchOf(labOf(shares(hex)))
  return { L, C, H }
}

/** How far it is from one hue to another, -180 to 180: above 0 going up. */
const turn = (from: number, to: number): number => ((((to - from) % 360) + 540) % 360) - 180

/** How many degrees a colour is off a hue, and how many it may be for being held to what sRGB shows. */
const offHue = (hex: string, hue: number): number => Math.abs(turn(hue, lch(hex).H))
const HUE = 8

const rises = (vs: ReadonlyArray<number>): boolean =>
  Array.every(Array.zip(vs, Array.drop(vs, 1)), ([before, after]) => before < after)

const BRAND = "#3764cd"
const brand = lch(BRAND)

describe("Look.derive", () => {
  const look = Look.derive({ accent: BRAND })

  it("keeps the brand's colour as its accent on light, whatever way it is written", () => {
    expect(look.light.accent).toBe(BRAND)
    expect(Look.derive({ accent: "rgb(55 100 205 / 0.5)" }).light).toEqual(look.light)
  })

  for (const [scheme, p] of Look.schemesOf(look)) {
    it(`washes, lines and words of the accent are of its hue (${scheme})`, () => {
      for (const token of ["accent", "accentLine", "accentText"] as const) {
        expect(offHue(p[token], brand.H), token).toBeLessThan(HUE)
        expect(lch(p[token]).C, token).toBeGreaterThan(0.05)
      }
      // So pale a wash has so little chroma that a change nobody sees may turn it this far.
      expect(offHue(p.accentTint, brand.H)).toBeLessThan(30)
      expect(lch(p.accentTint).C).toBeGreaterThan(0.01)
    })

    it(`its wash stays pale however strong the accent is (${scheme})`, () => {
      for (const accent of ["#ffd400", "#00c853", "#ff0000"]) {
        const own = Look.derive({ accent })[scheme]
        expect(lch(accent).C, accent).toBeGreaterThan(0.15)
        expect(lch(own?.accentTint ?? "").C, accent).toBeLessThan(0.05)
        expect(contrast(own?.accentTint ?? "", own?.canvas ?? ""), accent).toBeLessThan(1.25)
      }
    })

    it(`its neutrals step away from the canvas, a fill first and words last (${scheme})`, () => {
      const steps = Array.map(
        ["canvas", "subtle", "muted", "grid", "border", "edge", "strong", "text"] as const,
        (token) => contrast(p[token], p.canvas)
      )
      expect(rises(steps)).toBe(true)
      for (const token of ["grid", "border", "edge", "text"] as const) {
        expect(lch(p[token]).C, token).toBeLessThan(0.03)
      }
      for (const wash of ["subtle", "muted", "accentTint", "dangerTint"] as const) {
        expect(contrast(p[wash], p.canvas), wash).toBeLessThan(1.25)
      }
    })

    it(`has eight series an eighth of a turn apart from the accent's hue, one as light as the next (${scheme})`, () => {
      const series = Array.map(p.categorical, lch)
      expect(series.length).toBe(8)
      for (const [i, { C, L }] of series.entries()) {
        expect(offHue(p.categorical[i] ?? "", brand.H + 45 * i), `hue ${i}`).toBeLessThan(HUE)
        expect(Math.abs(L - (series[0]?.L ?? NaN)), `lightness ${i}`).toBeLessThan(0.02)
        expect(C, `chroma ${i}`).toBeGreaterThan(0.09)
      }
    })

    it(`steps one measure away from the canvas, and one with a centre both ways to opposite hues (${scheme})`, () => {
      expect(p.sequential.length).toBe(7)
      expect(rises(Array.map(["", ...p.sequential], (c) => contrast(c === "" ? p.canvas : c, p.canvas)))).toBe(true)
      const out = Array.map(p.diverging, (c) => contrast(c, p.canvas))
      expect(out.length).toBe(7)
      expect(rises(Array.drop(out, 3))).toBe(true)
      expect(rises(Array.reverse(Array.take(out, 4)))).toBe(true)
      expect(offHue(p.diverging[0] ?? "", brand.H)).toBeLessThan(HUE)
      expect(offHue(p.diverging[6] ?? "", brand.H + 180)).toBeLessThan(HUE)
    })

    it(`writes on the accent in black or white, whichever reads better (${scheme})`, () => {
      for (const accent of [BRAND, "#ffd400", "#7a1020", "#808080"]) {
        const own = Look.derive({ accent })[scheme]
        if (own === undefined) throw new Error("a derived look has both schemes")
        const best = contrast("#ffffff", own.accent) > contrast("#000000", own.accent) ? "#ffffff" : "#000000"
        expect(own.textOnAccent, accent).toBe(best)
      }
    })
  }

  it("gives its greys a little of the brand's hue", () => {
    const { dark, light } = look
    // Words on dark are left out: they are white, where no hue fits.
    const onDark = [dark?.grid ?? "", dark?.border ?? "", dark?.edge ?? ""]
    for (const grey of [light.grid, light.border, light.edge, light.text, ...onDark]) {
      expect(lch(grey).C, grey).toBeGreaterThan(0.005)
      expect(offHue(grey, brand.H), grey).toBeLessThan(20)
    }
  })

  it("is lighter on dark: its accent and its series", () => {
    const { dark, light } = look
    expect(lch(dark?.accent ?? "").L).toBeGreaterThan(lch(light.accent).L + 0.1)
    expect(lch(dark?.categorical[0] ?? "").L).toBeGreaterThan(lch(light.categorical[0] ?? "").L + 0.1)
    // The dark canvas is near black and takes a little of the accent's hue.
    expect(contrast(dark?.canvas ?? "", "#000000")).toBeLessThan(1.3)
    expect(Math.abs(turn(brand.H, lch(dark?.canvas ?? "").H))).toBeLessThan(12)
  })

  // CSS's own red, orange and green are what danger, warning and success are taken from.
  const signals = [["danger", "#ff0000"], ["warning", "#ffa500"], ["success", "#008000"]] as const
  for (const [token, plain] of signals) {
    it(`says ${token} in its own hue, pulled toward the accent's`, () => {
      const { H } = lch(plain)
      const hueWith = (hue: number): number => {
        const light = Look.derive({ accent: `oklch(0.55 0.1 ${hue})` }).light
        expect(lch(light[token]).C, token).toBeGreaterThan(0.09)
        return turn(H, lch(light[token]).H)
      }
      const before = hueWith(H - 90)
      const after = hueWith(H + 90)
      for (const off of [before, after]) expect(Math.abs(off)).toBeLessThan(30)
      // A quarter turn either side, each pulling by the same share of it: about 27 degrees apart at 15%.
      expect(after - before).toBeGreaterThan(18)
      expect(after - before).toBeLessThan(36)
    })
  }

  it("takes a colour that fails only as far as it must go", () => {
    // Yellow is 1.07:1 on white. A step is 0.02 of lightness, about a twentieth of the contrast.
    const { accent } = Look.derive({ accent: "#ffff00" }).light
    expect(contrast(accent, "#ffffff")).toBeGreaterThanOrEqual(3)
    expect(contrast(accent, "#ffffff")).toBeLessThan(3.3)
    expect(offHue(accent, lch("#ffff00").H)).toBeLessThan(HUE)
    // On #777777 white is 4.48:1, so words go the other way, to near black, and stop at 4.5.
    const { canvas, text } = Look.derive({ accent: BRAND, background: "#777777" }).light
    expect(canvas).toBe("#777777")
    expect(contrast(text, canvas)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(text, "#000000")).toBeLessThan(1.2)
  })

  it("puts its ink on the side away from the background given", () => {
    for (const [background, darker] of [["#f4f1ea", true], ["#c8c8c8", true], ["#101418", false]] as const) {
      const p = Look.derive({ accent: BRAND, background }).light
      expect([p.canvas, p.surface]).toEqual([background, background])
      for (const ink of ["border", "edge", "text"] as const) {
        expect(lch(p[ink]).L < lch(background).L, `${ink} on ${background}`).toBe(darker)
      }
    }
  })

  it("is what the standard look's accent and white give, where a colour does not read", () => {
    const plain = Look.derive({ accent: Look.standard.light.accent, background: "#ffffff" })
    expect(Look.derive({ accent: "nope", background: "nor" })).toEqual(plain)
  })

  it("carries the name, font, density and rules given, and the standard look's for the rest", () => {
    const font = { family: "Inter", size: 15 }
    const rules = [Look.rule({ role: "node" }, { fill: "accent" })]
    const own = Look.derive({ accent: BRAND, name: "ours", font, density: "airy", rules })
    expect(own).toMatchObject({ name: "ours", rules, metrics: { font, density: "airy" } })
    expect(look).toMatchObject({ name: "derived", rules: [], metrics: Look.standard.metrics })
    expect(look.shapes).toEqual(Look.standard.shapes)
  })
})

/** The strongest wash by its docs: from the alpha it may have down by 0.01, until lines hold 3:1 and words 4.5:1. */
const washed = (p: Look.Palette, css: string, most: number): string => {
  for (let k = Math.round(most * 100); k > 0; k--) {
    const hex = laidOver(css, k / 100, p.canvas)
    const lines = Math.min(contrast(p.border, hex), contrast(p.edge, hex))
    const words = Math.min(contrast(p.text, hex), contrast(p.text2, hex))
    if (lines >= 3 && words >= 4.5) return hex
  }
  return p.canvas
}

describe("Look.tint", () => {
  const black = { border: "#000000", edge: "#000000", text: "#000000", text2: "#000000" }
  const inks: ReadonlyArray<readonly [name: string, light: Partial<Look.Palette>]> = [
    ["nothing but the three tenths", black],
    ["the border at 3:1", { ...black, border: "#8a8a8a" }],
    ["the edge at 3:1", { ...black, edge: "#8a8a8a" }],
    ["the words at 4.5:1", { ...black, text: "#6a6a6a" }],
    ["the secondary words at 4.5:1", { ...black, text2: "#6a6a6a" }]
  ]
  for (const [name, light] of inks) {
    it(`is held back by ${name}`, () => {
      const look = Look.merge(Look.standard, { light })
      const { problems, swatch } = Look.tint(look, "#2161a1")
      const expected = washed(look.light, "#2161a1", 0.3)
      expect(problems).toEqual([])
      expect(swatch.light).toBe(expected)
      expect(expected === laidOver("#2161a1", 0.3, "#ffffff")).toBe(light === black)
    })
  }

  it("is worked out in each scheme, and in light alone for a look that has no dark", () => {
    const { dark, light } = Look.tint(Look.standard, "#2161a1").swatch
    expect(light).toBe(washed(Look.standard.light, "#2161a1", 0.3))
    expect(dark).toBe(Look.standard.dark && washed(Look.standard.dark, "#2161a1", 0.3))
    expect(dark).not.toBe(light)
    expect(Look.tint(Look.print, "#2161a1").swatch.dark).toBeUndefined()
  })

  it("starts from the colour's own alpha when it has one", () => {
    const look = Look.merge(Look.standard, { light: black })
    expect(Look.tint(look, "rgb(33 97 161 / 0.5)").swatch.light).toBe(laidOver("#2161a1", 0.5, "#ffffff"))
    expect(Look.tint(look, "rgb(33 97 161 / 0.1)").swatch.light).toBe(laidOver("#2161a1", 0.1, "#ffffff"))
    expect(Look.tint(look, "transparent").swatch.light).toBe("#ffffff")
  })

  it("is the look's quiet fill in both schemes for what is no colour, with what was expected", () => {
    const { problems, swatch } = Look.tint(Look.standard, "nope")
    expect(swatch).toEqual({ light: Look.standard.light.subtle, dark: Look.standard.dark?.subtle })
    expect(problems.length).toBe(1)
    expect(problems[0]).toMatchObject({
      at: "",
      expected: "a CSS colour: a name, transparent, #hex, rgb[a]() or hsl[a]()"
    })
  })
})
