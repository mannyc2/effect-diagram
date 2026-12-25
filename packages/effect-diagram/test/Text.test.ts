/** Text: the bundled Geist tables, weights, balanced wrapping, cutting with an ellipsis, and the four layers. */
import { describe, expect, it } from "@effect/vitest"
import * as Geist from "effect-diagram/fonts/geist"
import * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as String from "effect/String"

const font: Text.Font = { family: "Geist ED", size: 14 }
/** The bundled tables' measure, as `layerBuiltin` prepares it. */
const prepared = Effect.flatMap(Text.TextMetrics, (metrics) => metrics.prepare([font])).pipe(
  Effect.provide(Text.layerBuiltin)
)

describe("layerBuiltin's measure", () => {
  it.effect("measures with the bundled tables, heavier weights wider", () =>
    Effect.gen(function*() {
      const measure = yield* prepared
      const regular = measure({ text: "Hello, diagram", font })
      const bold = measure({ text: "Hello, diagram", font: { ...font, weight: 700 } })
      expect(regular.lines).toEqual(["Hello, diagram"])
      expect(regular.width).toBeGreaterThan(60)
      expect(regular.width).toBeLessThan(140)
      expect(bold.width).toBeGreaterThan(regular.width)
      expect(regular.widths[0]).toBeCloseTo(regular.width)
      expect(Text.builtin.advance(0x57, 600)).toBeGreaterThan(Text.builtin.advance(0x57, 400))
    }))

  it.effect("breaks after a dash or a slash but never at a full stop, so `Britain.Some` stays one word", () =>
    Effect.gen(function*() {
      const measure = yield* prepared
      const lines = (text: string, maxWidth: number) => measure({ text, font, maxWidth }).lines
      expect(lines("settle in Britain.Some other nice", 90)).toContainEqual(expect.stringContaining("Britain.Some"))
      expect(lines("one/two/three/four/five", 60).length).toBeGreaterThan(1)
    }))

  it.effect("wraps within the width, balancing the lines", () =>
    Effect.gen(function*() {
      const measure = yield* prepared
      const box = measure({ text: "a label long enough to need three lines here", font, maxWidth: 120 })
      expect(box.lines.length).toBeGreaterThan(1)
      for (const w of box.widths) expect(w).toBeLessThanOrEqual(120)
      const widths = [...box.widths]
      expect(Number.ReducerMax.combineAll(widths) - Number.ReducerMin.combineAll(widths)).toBeLessThan(60)
      expect(Array.join(box.lines, " ")).toBe("a label long enough to need three lines here")
    }))

  it.effect("cuts to maxLines with an ellipsis and says so", () =>
    Effect.gen(function*() {
      const measure = yield* prepared
      const box = measure({
        text: "one two three four five six seven eight nine ten",
        font,
        maxWidth: 60,
        maxLines: 2
      })
      expect(box.lines).toHaveLength(2)
      expect(box.truncated).toBe(true)
      expect(String.endsWith(box.lines[1] ?? "", "…")).toBe(true)
    }))

  it("wrap breaks by the given width", () => {
    expect(Text.wrap({ text: "aa bb cc", font, maxWidth: 4 }, (s) => s.length)).toEqual(["aa", "bb", "cc"])
  })

  it.effect("measures Arabic near system fonts rather than at Latin's n, with zero width for diacritics", () =>
    Effect.gen(function*() {
      const measure = yield* prepared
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
    }))

  it.effect("breaks a word too wide for its line at a natural boundary first, then by characters, never leaving one or two", () =>
    Effect.gen(function*() {
      const measure = yield* prepared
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
          expect(String.replace(line, /-$/, "").length, `"${line}" at ${max}`).toBeGreaterThanOrEqual(3)
        }
      }
      // A word cut short with an ellipsis keeps no hyphen before it.
      expect(measure({ text: "Representation", font, maxWidth: 60, maxLines: 1 }).lines[0]).toMatch(/[^-]…$/)
    }))
})

describe("wrap without spaces", () => {
  /** Lines at `maxWidth`, a character one wide. */
  const lines = (text: string, maxWidth: number) =>
    Text.wrap({ text, font, maxWidth }, (s) => Array.fromIterable(s).length)

  it("breaks Chinese and Japanese between any two characters, with no hyphen", () => {
    expect(lines("春眠不觉晓处处闻啼鸟", 5)).toEqual(["春眠不觉晓", "处处闻啼鸟"])
    expect(lines("データを読み込んで", 5)).toEqual(["データを読", "み込んで"])
    // Beside a Latin word, which stays whole.
    expect(lines("打开Settings页面", 8)).toEqual(["打开", "Settings", "页面"])
  })

  it("starts no line with a closing mark and ends none with an opening one", () => {
    expect(lines("你好，世界。", 3)).toEqual(["你好，", "世界。"])
    expect(lines("他说「好」", 4)).toEqual(["他说", "「好」"])
    for (let max = 2; max <= 12; max++) {
      for (const line of lines("你好，世界。他说「再见」、然后走了！", max)) {
        expect(line, `at ${max}`).not.toMatch(/^[，。」、！]|「$|-$/)
      }
    }
  })

  it("breaks after an ideographic space, not before it", () => {
    expect(lines("東京\u3000太郎", 3)).toEqual(["東京\u3000", "太郎"])
  })

  it("starts no line with a mark on the character before it, a voiced one or a variation selector", () => {
    expect(lines("か\u3099き\u3099く\u3099", 3)).toEqual(["か\u3099", "き\u3099", "く\u3099"])
    expect(lines("ｶ\uff9eｷ\uff9e", 3)).toEqual(["ｶ\uff9e", "ｷ\uff9e"])
    expect(lines("葛\u{e0100}城\u{e0100}", 3)).toEqual(["葛\u{e0100}", "城\u{e0100}"])
    // Drawn over its character, a combining voiced mark takes no room of its own: が in two characters is as wide.
    const width = (text: string) => Text.measureBuiltin({ text, font }).width
    expect(width("か\u3099")).toBe(width("が"))
  })

  it("takes no Latin word for Chinese by its middle dot, which a newer Unicode gives to Han too", () => {
    expect(lines("N·m", 2)).toEqual(["N·m"])
  })

  it("keeps Korean words whole, as its spaces end its lines, and cuts one too wide with no hyphen", () => {
    expect(lines("안녕하세요 세계 여러분", 5)).toEqual(["안녕하세요", "세계", "여러분"])
    expect(Array.join(lines("데이터베이스관리시스템", 6), "")).toBe("데이터베이스관리시스템")
  })

  it("measures a long word by its length, not by its square", () => {
    const measured = (n: number): number => {
      let total = 0
      Text.wrap({ text: String.repeat("a", n), font, maxWidth: 30 }, (s) => {
        total += s.length
        return s.length
      })
      return total
    }
    // Eight times the letters: eight times the work, where cutting the rest anew for each line took 64 times.
    expect(measured(8000) / measured(1000)).toBeLessThan(12)
  })
})

describe("Text layers", () => {
  it.effect("layerTables over layerFontsBuiltin measures as layerBuiltin does", () =>
    Effect.gen(function*() {
      const measure = yield* prepared
      const metrics = yield* Text.TextMetrics
      const tables = yield* metrics.prepare([font])
      expect(tables({ text: "Hello", font }).width).toBeCloseTo(measure({ text: "Hello", font }).width)
    }).pipe(Effect.provide(Text.layerTables.pipe(Layer.provide(Text.layerFontsBuiltin)))))

  it.effect("layerFontsBuiltin inlines the subset as a data URL only for Geist ED and validates data URLs (S2)", () =>
    Effect.gen(function*() {
      const fonts = yield* Text.Fonts
      const inlined = yield* fonts.inline(font)
      expect(inlined.src).toBe(Geist.geist.src)
      expect(String.startsWith(inlined.src ?? "", "data:font/woff2;base64,")).toBe(true)
      expect((yield* fonts.inline({ family: "ui-monospace", size: 12 })).src).toBeUndefined()
      expect((yield* fonts.inline({ family: "Inter", size: 12, src: "data:image/svg+xml;base64,AAAA" })).src)
        .toBeUndefined()
      expect((yield* fonts.inline({ family: "Inter", size: 12, src: "javascript:alert(1)" })).src).toBeUndefined()
      const valid = "data:font/ttf;base64,AAEAAA=="
      expect((yield* fonts.inline({ family: "Inter", size: 12, src: valid })).src).toBe(valid)
      expect(Array.every([valid, Geist.geist.src, "DATA:FONT/OTF;BASE64,AAAA"], Text.isFontDataUrl)).toBe(true)
      const others = [
        "data:image/png;base64,AAAA",
        "data:font/ttf,AAAA",
        "data:font/ttf;base64,AA AA",
        "https://x.test/a.ttf"
      ]
      expect(Array.some(others, Text.isFontDataUrl)).toBe(false)
    }).pipe(Effect.provide(Text.layerFontsBuiltin)))

  it.effect("layerTables preserves src on duplicate family entries", () =>
    Effect.gen(function*() {
      const seen: Array<Text.Font> = []
      const fakeFonts = Layer.succeed(
        Text.Fonts,
        Text.Fonts.of({ table: (f) => Effect.sync(() => (seen.push(f), Text.builtin)), inline: Effect.succeed })
      )
      yield* Effect.gen(function*() {
        const metrics = yield* Text.TextMetrics
        yield* metrics.prepare([
          { family: "Brand", size: 14, src: "brand.ttf" },
          { family: "Brand", size: 18 }
        ])
      }).pipe(Effect.provide(Text.layerTables.pipe(Layer.provide(fakeFonts))))
      expect(seen).toHaveLength(1)
      expect(seen[0]?.src).toBe("brand.ttf")
    }))

  it.effect("S9 & measuring fixes: never splits surrogate pairs, handles CRLF/tabs/maxLines=0/blank paragraphs/wide ranges/canvas generics", () =>
    Effect.gen(function*() {
      const measure = yield* prepared
      /** Whether a UTF-16 code unit, if there is one, lies in a range. */
      const within = (minimum: number, maximum: number) => (unit: Option.Option<number>) =>
        Option.exists(unit, Number.between({ minimum, maximum }))
      const high = within(0xd800, 0xdbff)
      const low = within(0xdc00, 0xdfff)
      const hasLoneSurrogate = (s: string): boolean => {
        for (let i = 0; i < s.length; i++) {
          const c = String.charCodeAt(s, i)
          if (high(c)) {
            if (!low(String.charCodeAt(s, i + 1))) return true
            i++
          } else if (low(c)) return true
        }
        return false
      }
      const emojis = "😀😁😂😃😄😅😆😇😈😉"
      const wrapped = Text.wrap({ text: emojis, font, maxWidth: 6 }, (s) => globalThis.Array.from(s).length)
      expect(wrapped.length).toBeGreaterThan(1)
      for (const line of wrapped) expect(hasLoneSurrogate(line), line).toBe(false)
      const truncated = measure({ text: emojis, font, maxWidth: 50, maxLines: 1 })
      expect(truncated.truncated).toBe(true)
      expect(hasLoneSurrogate(truncated.lines[0] ?? "")).toBe(false)
      // Whitespace-only wrapped paragraph is preserved, not dropped.
      expect(Text.wrap({ text: "a\n            \nb", font, maxWidth: 4 }, (s) => s.length)).toEqual(["a", "", "b"])
      // CRLF and tab width.
      expect(measure({ text: "ab\r\ncd", font }).lines).toEqual(["ab", "cd"])
      expect(measure({ text: "ab\r\ncd", font }).widths[0]).toBeCloseTo(measure({ text: "ab", font }).width)
      expect(measure({ text: "\t", font }).width).toBeCloseTo(measure({ text: "    ", font }).width)
      // maxLines: 0 yields empty lines.
      expect(measure({ text: "hello", font, maxLines: 0 })).toMatchObject({ lines: [], height: 0, truncated: true })
      expect(measure({ text: "", font, maxLines: 0 })).toMatchObject({ lines: [], truncated: false })
      // Vietnamese, Greek Extended fall back to Latin 'n', ZWJ is 0, emoji & CJK are 1 em.
      const nWidth = Text.builtin.advance(0x6e)
      expect(Text.builtin.advance(0x1ec7)).toBe(nWidth) // Vietnamese ệ
      expect(Text.builtin.advance(0x1f00)).toBe(nWidth) // Greek Extended ἀ
      expect(Text.builtin.advance(0x200d)).toBe(0) // ZWJ
      expect(Text.builtin.advance(0x1f600)).toBe(Text.builtin.unitsPerEm) // 😀
      // canvas() leaves CSS generic font families unquoted.
      const assigned: Array<string> = []
      const prev = globalThis.OffscreenCanvas
      class FakeCanvas {
        getContext() {
          return {
            set font(v: string) {
              assigned.push(v)
            },
            measureText: (s: string) => ({ width: s.length * 7 })
          }
        }
      }
      Reflect.set(globalThis, "OffscreenCanvas", FakeCanvas)
      yield* Effect.gen(function*() {
        const m = yield* Effect.flatMap(Text.TextMetrics, (tm) => tm.prepare([])).pipe(Effect.provide(Text.layerCanvas))
        m({ text: "x", font: { family: "ui-monospace", size: 12 } })
        m({ text: "x", font: { family: "Geist ED", size: 14 } })
        expect(assigned[0]).toBe("normal 400 12px ui-monospace")
        expect(assigned.at(-1)).toBe("normal 400 14px \"Geist ED\"")
        // And names what stands in for a family, so that it measures with the face the page draws with.
        m({ text: "x", font: { family: "Geist ED", size: 14, fallback: ["Noto Sans SC", "sans-serif"] } })
        expect(assigned.at(-1)).toBe("normal 400 14px \"Geist ED\", \"Noto Sans SC\", sans-serif")
      }).pipe(Effect.ensuring(Effect.sync(() => Reflect.set(globalThis, "OffscreenCanvas", prev))))
    }))
})
