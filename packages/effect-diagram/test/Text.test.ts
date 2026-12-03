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
