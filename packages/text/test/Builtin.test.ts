/** The default face: `Text.builtin`'s widths, its stand-ins for what it has no glyph for, and `fonts/geist`. */
import { geist } from "@effect-diagram/text/fonts/geist"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"

/** At size 1000 a px is a unit of the face. */
const width = (text: string, weight?: number) =>
  Text.measureBuiltin({ text, font: { family: "Geist ED", size: 1000, weight } }).width

/** `n`'s advance at 400, which letters the face lacks take. */
const n = 581

// The advances below were read from the `hmtx` tables of Geist's TrueType instances, not through this package.
describe("the default face's widths", () => {
  const read: ReadonlyArray<readonly [string, number, number, number]> = [
    ["Hello, diagram", 6623, 6783, 6939],
    ["WAVE 0123", 5412, 5532, 5649],
    ["→∞", 1627, 1630, 1633],
    ["…", 571, 613, 654],
    ["Größe, möchte", 6781, 6950, 7117],
    ["façade à l'île", 5767, 5927, 6082],
    ["Dvořák, Łódź", 6059, 6205, 6350],
    ["Iğdır, Țară", 4566, 4696, 4823],
    ["STRAẞE, § 5", 5703, 5818, 5930],
    ["12 m², 20 °C, 5 €", 7622, 7730, 7832]
  ]
  for (const [text, regular, medium, semibold] of read) {
    it(`of "${text}" are the font file's at 400, 500 and 600`, () => {
      expect([width(text), width(text, 500), width(text, 600)]).toEqual([regular, medium, semibold])
    })
  }

  // Its ASCII, quotes and signs, in the order of their code points: the sum of their advances in the font files.
  const all = `${
    Array.join(Array.map(Array.range(0x20, 0x7e), (c) => globalThis.String.fromCharCode(c)), "")
  }\u00a0·–—’“”…«»×→∞`
  for (const [weight, sum] of [[400, 57_428], [500, 58_818], [600, 60_176]] as const) {
    it(`of its ASCII, quotes and signs add up to the font file's at ${weight}`, () => {
      expect(width(all, weight)).toBe(sum)
    })
  }

  it("are its own for the letters of the languages written in Latin script", () => {
    // German, French, Spanish, Portuguese, Nordic, Polish, Czech, Hungarian, Turkish, Romanian, Baltic.
    const letters = "ÄÖÜäöüßàâçéèêëîïôœùûñ¿¡ãõåæøðþąćęłńśźżčďěňřšťůžőűğıİşșțăāēģīķļņūėįų"
    const lacking = Array.filter(
      Array.fromIterable(letters),
      (c) => !Option.exists(String.codePointAt(c, 0), (cp) => Text.builtin.has?.(cp) === true)
    )
    expect(lacking).toEqual([])
  })

  it("are those of the nearest of the three weights", () => {
    const at = Array.map([100, 450, 451, 550, 551, 900], (w) => Text.builtin.advance(0x57, w))
    expect(at).toEqual([945, 945, 968, 968, 991, 991])
  })

  it("are a table's of 1000 units an em with no kerning", () => {
    const { unitsPerEm, ascent, descent, kern, advance } = Text.builtin
    expect([unitsPerEm, ascent, descent, kern, advance(0x57)]).toEqual([1000, 1005, -295, undefined, 945])
  })

  it("count a tab as four spaces of 250", () => {
    expect(width("\t")).toBe(1000)
  })

  it("count a character of two UTF-16 units once", () => {
    expect(width("😀a😀")).toBe(2000 + width("a"))
  })

  it("add up to a tenth of a unit's size at size 100", () => {
    expect(Text.measureBuiltin({ text: "W", font: { family: "x", size: 100 } }).width).toBe(94.5)
  })
})

describe("what the default face has no glyph for", () => {
  const advance = (cp: number) => Text.builtin.advance(cp)

  const nothing: ReadonlyArray<readonly [string, number, number]> = [
    ["controls before the tab", 0, 8],
    ["controls after the tab", 10, 31],
    ["delete", 127, 127],
    ["combining diacritics", 0x300, 0x36f],
    ["Arabic harakat", 0x64b, 0x65f],
    ["the Arabic superscript alef", 0x670, 0x670],
    ["zero width space and joiners", 0x200b, 0x200d],
    ["kana voicing marks", 0x3099, 0x309a],
    ["variation selectors", 0xfe00, 0xfe0f],
    ["the byte order mark", 0xfeff, 0xfeff]
  ]
  for (const [name, first, last] of nothing) {
    it(`takes no room for ${name}`, () => {
      expect([advance(first), advance(last)]).toEqual([0, 0])
    })
  }

  // Blocks of East Asian wide and fullwidth characters and emoji, each with the code points around it.
  const wide: ReadonlyArray<readonly [string, number, number]> = [
    ["Hangul Jamo", 0x1100, 0x115f],
    ["angle brackets", 0x2329, 0x232a],
    ["CJK radicals to CJK punctuation", 0x2e80, 0x303e],
    ["kana to Yi", 0x3040, 0xa4cf],
    ["Hangul Jamo Extended-A", 0xa960, 0xa97c],
    ["Hangul syllables", 0xac00, 0xd7a3],
    ["CJK compatibility ideographs", 0xf900, 0xfaff],
    ["vertical forms", 0xfe10, 0xfe19],
    ["CJK compatibility forms", 0xfe30, 0xfe6f],
    ["fullwidth forms", 0xff01, 0xff60],
    ["fullwidth signs", 0xffe0, 0xffe6],
    ["emoji", 0x1f300, 0x1faff],
    ["the ideographic planes", 0x20000, 0x3fffd]
  ]
  for (const [name, first, last] of wide) {
    it(`gives ${name} one em`, () => {
      expect([advance(first), advance(last)]).toEqual([1000, 1000])
    })
  }

  it("gives no em to what stands just outside those blocks", () => {
    const outside = [0x10ff, 0x1160, 0x2328, 0x232b, 0x2e7f, 0x303f, 0xa4d0, 0xa95f, 0xa97d, 0xabff, 0xd7a4, 0xf8ff]
    const more = [0xfb00, 0xfe1a, 0xfe2f, 0xfe70, 0xff00, 0xff61, 0xffdf, 0xffe7, 0x1f2ff, 0x1fb00, 0x1ffff, 0x3fffe]
    expect(Array.map([...outside, ...more], advance)).toEqual(Array.replicate(n, outside.length + more.length))
  })

  it("gives an Arabic letter 0.68 of an n, near a system face's", () => {
    expect([advance(0x600), advance(0x627), advance(0x6ff)]).toEqual([n * 0.68, n * 0.68, n * 0.68])
    expect([advance(0x5ff), advance(0x700)]).toEqual([n, n])
  })

  it("gives any other letter the width of n", () => {
    expect([advance(0x1ec7), advance(0x1f00), advance(0x370)]).toEqual([n, n, n])
  })

  it("measures a letter with its mark as wide as the composed one", () => {
    expect(width("か\u3099")).toBe(width("が"))
  })
})

describe("fonts/geist", () => {
  it("is the Geist face as a WOFF2 data URL for weights 400 to 600", () => {
    expect([geist.family, geist.weight, geist.style]).toEqual(["Geist ED", [400, 600], "normal"])
    expect(Text.isFontDataUrl(geist.src)).toBe(true)
    // "d09GMg" is the base64 of "wOF2".
    expect(String.startsWith(geist.src, "data:font/woff2;base64,d09GMg")).toBe(true)
  })
})
