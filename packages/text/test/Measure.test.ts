/** What a `Measure` answers: the box of a label, its lines cut to `maxLines`, from a table or a browser canvas. */
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { measureOne, one } from "./fixtures.ts"

/** Ten units an em, eight above the baseline and two below; a space two units, `a` six, every other letter five. */
const table: Text.Table = {
  unitsPerEm: 10,
  ascent: 8,
  descent: -2,
  advance: (cp, weight = 400) => (cp === 32 ? 2 : cp === 97 ? 6 : 5) * (weight === 700 ? 2 : 1),
  kern: (left, right) => (left === 97 && right === 98 ? -1 : 0)
}
const measure = Text.fromTables(new Map([["T", table]]))
const font: Text.Font = { family: "T", size: 20 }

describe("a measured label's box", () => {
  it("is as wide as its widest line", () => {
    // At 2 px a unit: "aa" is 24, "ccc" is 30.
    const box = measure({ text: "aa\nccc", font })
    expect([box.widths, box.width]).toEqual([[24, 30], 30])
  })

  it("adds the advances of its characters and the kerning of each pair", () => {
    // a 6, b 5, the pair -1, the space 2, a 6, b 5, the pair -1.
    expect(measure({ text: "ab ab", font }).width).toBe(44)
  })

  it("sets a monospaced family it has no table for at 0.6 em a letter, thin ones too, and a wide sign at an em", () => {
    const widthIn = (family: string, text: string) => measure({ text, font: { family, size: 15 } }).width
    // The faces the SVG writer sends to the system's monospaced stack, by their names.
    for (const family of ["ui-monospace", "JetBrains Mono", "Source Code Pro", "Courier", "Menlo", "Consolas"]) {
      expect(widthIn(family, "mov eax, [price]")).toBeCloseTo(16 * 9)
      expect(widthIn(family, "iiii")).toBeCloseTo(4 * 9)
      expect(widthIn(family, "日本")).toBeCloseTo(2 * 15)
    }
    // Any other family without a table is as wide as the default face, whose `i` is thinner than its `m`.
    for (const family of ["Somebody Sans", "Arial Unicode MS", "Monotype Corsiva"]) {
      expect(widthIn(family, "iiii")).toBeLessThan(widthIn(family, "mmmm"))
    }
    // Which face draws the signs it has no glyph for is still the fallback's to say.
    const withNoto = Text.fromTables(new Map([["Noto", { ...Text.builtin, has: () => true }]]))
    const { pieces } = withNoto({ text: "ab 日本", font: { family: "ui-monospace", size: 15, fallback: ["Noto"] } })
    expect(Array.map(pieces?.[0] ?? [], (p) => [p.text, p.font?.family])).toEqual([["ab ", undefined], [
      "日本",
      "Noto"
    ]])
  })

  it("counts a tab as four spaces", () => {
    expect(measure({ text: "a\tb", font }).width).toBe((6 + 4 * 2 + 5) * 2)
  })

  it("kerns nothing across a tab", () => {
    const tight = Text.fromTables(new Map([["T", { ...table, kern: () => -1 }]]))
    // Each side has one pair; the tab takes none with either.
    expect(tight({ text: "cc\tcc", font }).width).toBe((5 + 5 - 1 + 4 * 2 + 5 + 5 - 1) * 2)
  })

  it("reads the table at the font's weight", () => {
    expect(measure({ text: "cc", font: { ...font, weight: 700 } }).width).toBe(40)
  })

  it("is 1.25 sizes high a line, unless the font says otherwise", () => {
    expect(measure({ text: "a\nb", font }).height).toBe(50)
    expect(measure({ text: "a\nb", font: { ...font, lineHeight: 2 } }).height).toBe(80)
  })

  it("puts the baseline so that the letters stand in the middle of the line", () => {
    // Line 25, letters from 16 above to 4 below: 2.5 over them, so the baseline is 18.5 down.
    expect(measure({ text: "a", font }).ascent).toBe(18.5)
  })

  it("of no text is one empty line of no width", () => {
    expect(measure({ text: "", font })).toMatchObject({ width: 0, height: 25, lines: [""], widths: [0] })
  })

  it("has no kerning for a character of two UTF-16 units taken apart", () => {
    const seen: Array<readonly [number, number]> = []
    const spy: Text.Table = { ...table, kern: (left, right) => (seen.push([left, right]), 0) }
    Text.fromTables(new Map([["T", spy]]))({ text: "😀a", font })
    expect(Array.dedupe(Array.map(seen, ([l, r]) => `${l},${r}`))).toEqual(["128512,97"])
  })

  it("of a family without a table is measured as the default face", () => {
    const other: Text.Font = { family: "Other", size: 14 }
    expect(measure({ text: "Hello", font: other })).toEqual(Text.measureBuiltin({ text: "Hello", font: other }))
  })
})

describe("a label cut to maxLines", () => {
  const cut = (text: string, maxLines: number, maxWidth?: number) => measureOne({ text, font: one, maxLines, maxWidth })

  const cases: ReadonlyArray<readonly [string, string, number | undefined, string]> = [
    ["ends in an ellipsis", "aaa bbb ccc", 5, "aaa…"],
    ["takes the ellipsis where it just fits", "aaa bbb ccc", 4, "aaa…"],
    ["loses characters to make room for the ellipsis", "aaa bbb ccc", 3, "aa…"],
    ["ends no word in a space before the ellipsis", "ab c\nx", 4, "ab…"],
    ["keeps a hyphen of its own before the ellipsis", "ab-\ncd", undefined, "ab-…"],
    ["takes no hyphen of a cut word before the ellipsis", "abcdefgh", 7, "abcdef…"],
    ["is the ellipsis alone where nothing else fits", "a\nb", 0.5, "…"],
    ["takes an ellipsis without a width", "abc\nd", undefined, "abc…"]
  ]
  for (const [name, text, max, expected] of cases) {
    it(name, () => {
      expect(cut(text, 1, max).lines).toEqual([expected])
    })
  }

  it("keeps the lines before the last as they were, and says it cut", () => {
    expect(cut("aa bb cc", 2, 3)).toMatchObject({ lines: ["aa", "bb…"], widths: [2, 3], truncated: true })
  })

  it("is left alone when it has just that many lines", () => {
    expect(cut("a\nb", 2)).toMatchObject({ lines: ["a", "b"], truncated: false })
  })

  it("has no line at all for maxLines 0 or less", () => {
    for (const most of [0, -1]) {
      expect(cut("a", most)).toMatchObject({ lines: [], width: 0, height: 0, truncated: true })
    }
  })

  it("says it cut nothing of an empty text", () => {
    expect(cut("", 0)).toMatchObject({ lines: [], truncated: false })
  })
})

/** Stands a canvas in for the browser's while `body` runs: 7 px a character, noting each `font` it is set to. */
const withCanvas = <A, E>(context: boolean, body: (set: ReadonlyArray<string>) => Effect.Effect<A, E>) => {
  const set: Array<string> = []
  class Canvas {
    getContext() {
      return context
        ? {
          set font(value: string) {
            set.push(value)
          },
          measureText: (text: string) => ({ width: text.length * 7 })
        }
        : null
    }
  }
  return Effect.acquireUseRelease(
    Effect.sync(() => {
      const before: unknown = Reflect.get(globalThis, "OffscreenCanvas")
      Reflect.set(globalThis, "OffscreenCanvas", Canvas)
      return before
    }),
    () => body(set),
    (before) => Effect.sync(() => Reflect.set(globalThis, "OffscreenCanvas", before))
  )
}
const prepared = Effect.flatMap(Text.TextMetrics, (metrics) => metrics.prepare([]))

describe("layerCanvas", () => {
  const families: ReadonlyArray<readonly [string, Text.Font, string]> = [
    ["quotes a family", { family: "Geist ED", size: 14 }, "normal 400 14px \"Geist ED\""],
    ["says style and weight", { family: "A", size: 9, style: "italic", weight: 600 }, "italic 600 9px \"A\""],
    ["leaves a generic family bare", { family: " UI-Monospace ", size: 12 }, "normal 400 12px ui-monospace"],
    ["escapes quotes and backslashes", { family: "a\"b\\c", size: 8 }, "normal 400 8px \"a\\\"b\\\\c\""],
    [
      "names what stands in for a family",
      { family: "Geist ED", size: 14, fallback: ["Noto Sans SC", "sans-serif"] },
      "normal 400 14px \"Geist ED\", \"Noto Sans SC\", sans-serif"
    ]
  ]
  for (const [name, font, expected] of families) {
    it.effect(`${name} in what it asks the canvas for`, () =>
      withCanvas(true, (set) =>
        Effect.gen(function*() {
          const measure = yield* prepared
          measure({ text: "x", font })
          expect(set.at(-1)).toBe(expected)
        }).pipe(Effect.provide(Text.layerCanvas))))
  }

  it.effect("takes the widths from the canvas and the line from the default face", () =>
    withCanvas(true, () =>
      Effect.gen(function*() {
        const box = (yield* prepared)({ text: "abc", font: { family: "A", size: 10 } })
        // Letters from 10.05 above to 2.95 below in a line of 12.5: the baseline is 9.8 down.
        expect([box.width, box.height]).toEqual([21, 12.5])
        expect(box.ascent).toBeCloseTo(9.8, 10)
      }).pipe(Effect.provide(Text.layerCanvas))))

  it.effect("prepares one measure while the layer is", () =>
    withCanvas(true, () =>
      Effect.gen(function*() {
        expect(yield* prepared).toBe(yield* prepared)
      }).pipe(Effect.provide(Text.layerCanvas))))

  it.effect("measures as the default face where there is no canvas context", () =>
    withCanvas(false, () =>
      Effect.gen(function*() {
        expect(yield* prepared).toBe(Text.measureBuiltin)
      }).pipe(Effect.provide(Text.layerCanvas))))

  it.effect("measures as the default face where there is no canvas", () =>
    Effect.gen(function*() {
      expect(yield* prepared).toBe(Text.measureBuiltin)
    }).pipe(Effect.provide(Text.layerCanvas)))
})
