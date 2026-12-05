/** Text: the bundled Geist tables, weights, balanced wrapping, cutting with an ellipsis, and the four layers. */
import { describe, expect, it } from "@effect/vitest"
import * as Geist from "effect-diagram/fonts/geist"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

const font: Text.Font = { family: "Geist ED", size: 14 }
/** The bundled tables' measure, as `layerBuiltin` prepares it. */
const measure = Effect.runSync(
  Effect.flatMap(Text.TextMetrics, (metrics) => metrics.prepare([font])).pipe(Effect.provide(Text.layerBuiltin))
)

describe("layerBuiltin's measure", () => {
  it("measures with the bundled tables, heavier weights wider", () => {
    const regular = measure({ text: "Hello, diagram", font })
    const bold = measure({ text: "Hello, diagram", font: { ...font, weight: 700 } })
    expect(regular.lines).toEqual(["Hello, diagram"])
    expect(regular.width).toBeGreaterThan(60)
    expect(regular.width).toBeLessThan(140)
    expect(bold.width).toBeGreaterThan(regular.width)
    expect(regular.widths[0]).toBeCloseTo(regular.width)
    expect(Text.builtin.advance(0x57, 600)).toBeGreaterThan(Text.builtin.advance(0x57, 400))
  })

  it("breaks after a dash or a slash but never at a full stop, so `Britain.Some` stays one word", () => {
    const lines = (text: string, maxWidth: number) => measure({ text, font, maxWidth }).lines
    expect(lines("settle in Britain.Some other nice", 90)).toContainEqual(expect.stringContaining("Britain.Some"))
    expect(lines("one/two/three/four/five", 60).length).toBeGreaterThan(1)
  })

  it("wraps within the width, balancing the lines", () => {
    const box = measure({ text: "a label long enough to need three lines here", font, maxWidth: 120 })
    expect(box.lines.length).toBeGreaterThan(1)
    for (const w of box.widths) expect(w).toBeLessThanOrEqual(120)
    const widths = [...box.widths]
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(60)
    expect(box.lines.join(" ")).toBe("a label long enough to need three lines here")
  })

  it("cuts to maxLines with an ellipsis and says so", () => {
    const box = measure({
      text: "one two three four five six seven eight nine ten",
      font,
      maxWidth: 60,
      maxLines: 2
    })
    expect(box.lines).toHaveLength(2)
    expect(box.truncated).toBe(true)
    expect(box.lines[1]?.endsWith("…")).toBe(true)
  })

  it("wrap breaks by the given width", () => {
    expect(Text.wrap({ text: "aa bb cc", font, maxWidth: 4 }, (s) => s.length)).toEqual(["aa", "bb", "cc"])
  })

  it("measures Arabic near system fonts rather than at Latin's n, with zero width for diacritics", () => {
    // Chrome canvas at 14 px: "الأمم المتحدة" is 59.9 px in sans-serif / Geeza Pro and 74.9 in system-ui;
    // "العربية" (layout-scripts) is 31.8 and 36.0. Before, Latin's "n" fallback gave 101.1 and 56.9 px.
    const un = measure({ text: "الأمم المتحدة", font })
    expect(un.width).toBeGreaterThan(55)
    expect(un.width).toBeLessThan(76)
    const ar = measure({ text: "العربية", font })
    expect(ar.width).toBeGreaterThan(30)
    expect(ar.width).toBeLessThan(42)
    // Diacritics (harakat) take no advance, and CJK stays 1 em.
    expect(measure({ text: "السَّلَامُ", font }).width).toBeCloseTo(measure({ text: "السلام", font }).width)
    expect(measure({ text: "中文", font }).width).toBeCloseTo(28)
  })

  it("breaks a word too wide for its line at a natural boundary first, then by characters, never leaving one or two", () => {
    // The treemap drew "networ-k.ts" and "Homelan-d"; the graph kit "AuthenticatorA-ssertionRespon-se", "Wardl-ey".
    const lines = (text: string, maxWidth: number) => Text.wrap({ text, font, maxWidth }, (s) => s.length)
    expect(lines("network.ts", 8)).toEqual(["network", ".ts"])
    expect(lines("OrderedCollectionPage", 18)).toEqual(["OrderedCollection", "Page"])
    expect(lines("AuthenticatorAssertionResponse", 16)).toEqual(["Authenticator", "Assertion", "Response"])
    expect(lines("RejectPromise(reason)", 15)).toEqual(["RejectPromise", "(reason)"])
    expect(lines("Homeland", 7)).toEqual(["Homel-", "and"])
    expect(lines("Wardley", 6)).toEqual(["Ward-", "ley"])
    expect(lines("Track", 3)).toEqual(["Track"])
    for (let max = 1; max <= 32; max++) {
      for (const line of lines("Homeland Security Administration network.ts", max)) {
        expect(line.replace(/-$/, "").length, `"${line}" at ${max}`).toBeGreaterThanOrEqual(3)
      }
    }
    // A word cut short with an ellipsis keeps no hyphen before it.
    expect(measure({ text: "Representation", font, maxWidth: 60, maxLines: 1 }).lines[0]).toMatch(/[^-]…$/)
  })
})

describe("Text layers", () => {
  it.effect("layerTables over layerFontsBuiltin measures as layerBuiltin does", () =>
    Effect.gen(function*() {
      const metrics = yield* Text.TextMetrics
      const tables = yield* metrics.prepare([font])
      expect(tables({ text: "Hello", font }).width).toBeCloseTo(measure({ text: "Hello", font }).width)
    }).pipe(Effect.provide(Text.layerTables.pipe(Layer.provide(Text.layerFontsBuiltin)))))

  it.effect("layerFontsBuiltin inlines the subset as a data URL", () =>
    Effect.gen(function*() {
      const fonts = yield* Text.Fonts
      const inlined = yield* fonts.inline(font)
      expect(inlined.src).toBe(Geist.geist.src)
      expect(inlined.src?.startsWith("data:font/woff2;base64,")).toBe(true)
    }).pipe(Effect.provide(Text.layerFontsBuiltin)))
})
