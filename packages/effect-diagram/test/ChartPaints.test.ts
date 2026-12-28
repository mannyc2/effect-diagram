/** A chart's ratios and label colours, kept per look for the look's own tokens without gathering authors' colours. */
import { describe, expect, it } from "@effect/vitest"
import * as Color from "effect-diagram/Color"
import * as Look from "effect-diagram/Look"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { paints } from "../../core/src/internal/kits/chartPaints.ts"
import * as Palettes from "../../scene/src/internal/look/palettes.ts"

describe("a chart's paints", () => {
  it("work ratios and label inks out alike for tokens, kept, and authors' colours, each time", () => {
    const p = paints(Look.standard)
    const low = (a: string, b: string) =>
      Array.reduce(Palettes.schemesOf(Look.standard), Infinity, (least, [, pal]) => {
        const css = (c: string) => Palettes.colorOf(pal, c) ?? c
        return Number.min(least, Option.getOrElse(Color.ratio(css(a), css(b)), () => Infinity))
      })
    for (const [a, b] of [["accent", "canvas"], ["#123456", "canvas"], ["#123456", "#fedcba"]] as const) {
      expect(p.ratio(a, b)).toBe(low(a, b))
      expect(p.ratio(a, b)).toBe(paints(Look.standard).ratio(a, b))
    }
    expect(p.worst("accent", "canvas")).toBe(p.worst("accent", "canvas"))
    expect(p.onFill("#123456")).toStrictEqual(p.onFill("#123456"))
    expect(p.onFill("accent")).toBe(p.onFill("accent"))
  })

  it("fold cyclic categorical.<N> tokens modulo scheme length so RATIOS and INKS stay bounded", () => {
    const p = paints(Look.standard)
    const len = Look.standard.light.categorical.length
    const baseWorst = Array.makeBy(len, (i) => p.worst(`categorical.${i}`, "canvas"))
    const baseInk = Array.makeBy(len, (i) => p.onFill(`categorical.${i}`))
    for (let i = 0; i <= 5000; i++) {
      expect(p.worst(`categorical.${i}`, "canvas")).toBe(baseWorst[i % len])
      expect(p.onFill(`categorical.${i}`)).toBe(baseInk[i % len])
    }
    // Asymmetric light/dark categorical lengths fold modulo LCM (4 and 3 -> 12).
    const asym = Look.merge(Look.standard, {
      light: { categorical: ["#000000", "#ffffff", "#0040c1", "#b00020"] },
      dark: { categorical: ["#ffffff", "#000000", "#8ab4ff"] }
    })
    const ap = paints(asym)
    expect(ap.worst("categorical.4", "canvas")).not.toBe(ap.worst("categorical.0", "canvas"))
    expect(ap.worst("categorical.12", "canvas")).toBe(ap.worst("categorical.0", "canvas"))
    expect(ap.onFill("categorical.12")).toBe(ap.onFill("categorical.0"))
  })
})
