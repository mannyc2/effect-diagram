/** What the SVG writer keeps out of an attribute: a number that is not finite, and an address that could run a script. */
import * as Svg from "@effect-diagram/render/Svg"
import { describe, expect, it } from "@effect/vitest"
import * as Option from "effect/Option"

describe("Svg.num", () => {
  it("writes 0 for what is not finite", () => {
    expect([
      Svg.num(Number.POSITIVE_INFINITY),
      Svg.num(Number.NEGATIVE_INFINITY),
      Svg.num(Number.NaN)
    ]).toEqual(["0", "0", "0"])
  })
})

describe("Svg.safeHref", () => {
  it("keeps the spaces inside an address, not those around it", () => {
    expect(Svg.safeHref("my file.pdf")).toEqual(Option.some("my file.pdf"))
    expect(Svg.safeHref("  my file.pdf  ")).toEqual(Option.some("my file.pdf"))
  })

  for (const href of ["", "   ", "//evil.test", "/\\evil.test", "\\evil.test", "java\tscript:alert(1)"]) {
    it(`refuses ${JSON.stringify(href)}`, () => {
      expect(Svg.safeHref(href)).toEqual(Option.none())
    })
  }
})
