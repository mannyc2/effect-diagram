/** The `Fonts` and `TextMetrics` services: their layers, what `layerTables` keeps, and `Font` as data. */
import { geist } from "@effect-diagram/text/fonts/geist"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { unit } from "./fixtures.ts"

const brand: Text.Font = { family: "Brand", size: 14, weight: 500 }
const mono: Text.Font = { family: "Mono", size: 12 }

/** `layerTables` over fonts that answer with `table`, and every font they were asked for, in order. */
const over = (table: (font: Text.Font) => Effect.Effect<Text.Table, Text.FontError>) => {
  const asked: Array<Text.Font> = []
  const fonts = Text.Fonts.of({
    table: (font) => Effect.suspend(() => (asked.push(font), table(font))),
    inline: Effect.succeed
  })
  return { asked, layer: Text.layerTables.pipe(Layer.provide(Layer.succeed(Text.Fonts, fonts))) }
}
const is = Schema.is(Text.Font)
const builtin = () => Effect.succeed(Text.builtin)
const prepare = (list: ReadonlyArray<Text.Font>) => Effect.flatMap(Text.TextMetrics, (m) => m.prepare(list))

describe("the bundled face as the services", () => {
  it.effect("layerBuiltin prepares the default face's measure for any fonts", () =>
    Effect.gen(function*() {
      expect(yield* prepare([brand])).toBe(Text.measureBuiltin)
    }).pipe(Effect.provide(Text.layerBuiltin)))

  it.effect("layerFontsBuiltin answers every family with the default face's table", () =>
    Effect.gen(function*() {
      const fonts = yield* Text.Fonts
      expect(yield* fonts.table(brand)).toBe(Text.builtin)
    }).pipe(Effect.provide(Text.layerFontsBuiltin)))

  const inlined: ReadonlyArray<readonly [string, Text.Font, Text.Font]> = [
    ["gives the Geist family Geist's file", { family: "Geist ED", size: 9 }, {
      family: "Geist ED",
      size: 9,
      src: geist.src
    }],
    ["puts Geist's file in the place of an address", { family: "Geist ED", size: 9, src: "geist.woff2" }, {
      family: "Geist ED",
      size: 9,
      src: geist.src
    }],
    ["keeps a font's own data URL", { family: "Geist ED", size: 9, src: "data:font/ttf;base64,AAEAAA==" }, {
      family: "Geist ED",
      size: 9,
      src: "data:font/ttf;base64,AAEAAA=="
    }],
    ["drops an address no page could fetch", { family: "Inter", size: 9, src: "Inter.ttf" }, {
      family: "Inter",
      size: 9
    }]
  ]
  for (const [name, font, expected] of inlined) {
    it.effect(`inlining ${name}`, () =>
      Effect.gen(function*() {
        const answer = yield* Text.fontsBuiltin.inline(font)
        expect(answer).toStrictEqual(expected)
      }))
  }

  it.effect("measures a face that is monospaced by its name at 0.6 em a letter, and any other as the default face", () =>
    Effect.gen(function*() {
      const mono = yield* Text.fontsBuiltin.table({ family: "ui-monospace", size: 10 })
      expect(Array.map([105, 109], (cp) => mono.advance(cp) / mono.unitsPerEm)).toEqual([0.6, 0.6])
      expect(yield* Text.fontsBuiltin.table({ family: "Inter", size: 10 })).toBe(Text.builtin)
    }))
})

describe("isFontDataUrl", () => {
  const fonts = ["woff2", "woff", "ttf", "otf", "sfnt"]
  it("takes every kind of font file as base64", () => {
    const urls = Array.map(fonts, (kind) => `data:font/${kind};base64,AAAA`)
    expect(Array.filter(urls, Text.isFontDataUrl)).toEqual(urls)
    expect(Text.isFontDataUrl("DATA:FONT/OTF;BASE64,AA+/==")).toBe(true)
  })

  const others: ReadonlyArray<readonly [string, string]> = [
    ["an image", "data:image/png;base64,AAAA"],
    ["a file not in base64", "data:font/ttf,AAAA"],
    ["data with a space", "data:font/ttf;base64,AA AA"],
    ["no data", "data:font/ttf;base64,"],
    ["three padding marks", "data:font/ttf;base64,A==="],
    ["a web address", "https://x.test/a.ttf"],
    ["text before the address", " data:font/ttf;base64,AAAA"],
    ["text after the data", "data:font/ttf;base64,AAAA\")"]
  ]
  for (const [name, url] of others) {
    it(`refuses ${name}`, () => {
      expect(Text.isFontDataUrl(url)).toBe(false)
    })
  }
})

describe("Font and FontError", () => {
  it("takes a family and a size, and every optional field", () => {
    expect(is({ family: "A", size: 1 })).toBe(true)
    expect(is({ family: "A", size: 1, weight: 500, style: "italic", lineHeight: 2, src: "a.ttf" })).toBe(true)
  })

  it("refuses a size that is not a number, or another style", () => {
    const bad = [{ family: "A" }, { family: "A", size: NaN }, { family: "A", size: 1, style: "oblique" }]
    expect(Array.map(bad, (font) => is(font))).toEqual([false, false, false])
  })

  it("says the family and the reason", () => {
    const error = new Text.FontError({ family: "Brand", reason: "offline" })
    expect([error._tag, error.message]).toEqual(["FontError", "Brand: offline"])
  })
})

describe("Text.layerTables", () => {
  it.effect("measures each family with its own table", () => {
    const { layer } = over((font) => Effect.succeed(font.family === "Brand" ? unit : Text.builtin))
    return Effect.gen(function*() {
      const measure = yield* prepare([brand, mono])
      expect(measure({ text: "WW", font: { family: "Brand", size: 10 } }).width).toBe(20)
      expect(measure({ text: "W", font: { family: "Mono", size: 1000 } }).width).toBe(945)
    }).pipe(Effect.provide(layer))
  })

  it.effect("asks for a family once, by the font that names its file, the families by name", () => {
    const { asked, layer } = over(builtin)
    const file: Text.Font = { family: "Brand", size: 14, src: "brand.ttf" }
    return Effect.gen(function*() {
      yield* prepare([mono, { family: "Brand", size: 18 }, file, { family: "Brand", size: 9 }])
      expect(asked).toEqual([file, mono])
    }).pipe(Effect.provide(layer))
  })

  it.effect("loads the same fonts once, whatever their order or repeats", () => {
    const { asked, layer } = over(builtin)
    return Effect.gen(function*() {
      const first = yield* prepare([brand, mono])
      expect(yield* prepare([mono, brand])).toBe(first)
      expect(yield* prepare([mono, brand, mono, { ...brand, size: 20 }])).toBe(first)
      expect(asked).toEqual([brand, mono])
    }).pipe(Effect.provide(layer))
  })

  it.effect("loads apart fonts that differ in any field, or whose names hold the key's own marks", () => {
    const { asked, layer } = over(builtin)
    const lists: ReadonlyArray<ReadonlyArray<Text.Font>> = [
      [],
      [brand],
      [{ ...brand, size: 15 }],
      [{ ...brand, weight: 600 }],
      [{ ...brand, style: "italic" }],
      [{ ...brand, lineHeight: 1.5 }],
      [{ ...brand, src: "" }],
      [{ ...brand, src: "brand.ttf" }],
      [{ family: "A", size: 1 }, { family: "B", size: 1 }],
      [{ family: "A:1::::|1:B", size: 1 }]
    ]
    return Effect.gen(function*() {
      const all = yield* Effect.forEach(lists, prepare, { concurrency: 1 })
      expect(new Set(all).size).toBe(lists.length)
      expect(asked).toEqual(Array.flatten(lists))
    }).pipe(Effect.provide(layer))
  })

  it.effect("loads once for draws that ask at once", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const { asked, layer } = over(() => Effect.as(Deferred.await(gate), Text.builtin))
      yield* Effect.gen(function*() {
        const all = yield* Effect.forkChild(
          Effect.all(Array.makeBy(10, () => prepare([brand, mono])), { concurrency: 10 })
        )
        yield* Effect.yieldNow
        yield* Deferred.succeed(gate, undefined)
        expect(new Set(yield* Fiber.join(all)).size).toBe(1)
        expect(asked).toEqual([brand, mono])
      }).pipe(Effect.provide(layer))
    }))

  it.effect("loads the families of one list side by side", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const { asked, layer } = over(() => Effect.as(Deferred.await(gate), Text.builtin))
      yield* Effect.gen(function*() {
        yield* Effect.forkChild(prepare([brand, mono]), { startImmediately: true })
        yield* Effect.yieldNow
        expect(asked).toEqual([brand, mono])
        yield* Deferred.succeed(gate, undefined)
      }).pipe(Effect.provide(layer))
    }))

  it.effect("leaves a load to the draws that still wait when one is interrupted", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const { asked, layer } = over(() => Effect.as(Deferred.await(gate), Text.builtin))
      yield* Effect.gen(function*() {
        const left = yield* Effect.forkChild(prepare([brand]), { startImmediately: true })
        const stays = yield* Effect.forkChild(prepare([brand]), { startImmediately: true })
        yield* Fiber.interrupt(left)
        yield* Deferred.succeed(gate, undefined)
        expect((yield* Fiber.join(stays))({ text: "W", font: brand }).lines).toEqual(["W"])
        expect(asked).toEqual([brand])
      }).pipe(Effect.provide(layer))
    }))

  it.effect("does not keep a load that fails: the next draw tries again", () => {
    let fails = 2
    const failure = new Text.FontError({ family: "Brand", reason: "offline" })
    const { asked, layer } = over(() =>
      Effect.suspend(() => fails-- > 0 ? Effect.fail(failure) : Effect.succeed(Text.builtin))
    )
    return Effect.gen(function*() {
      expect(yield* Effect.flip(prepare([brand]))).toBe(failure)
      expect(yield* Effect.flip(prepare([brand]))).toBe(failure)
      const measure = yield* prepare([brand])
      expect(yield* prepare([brand])).toBe(measure)
      expect(asked).toHaveLength(3)
    }).pipe(Effect.provide(layer))
  })

  it.effect("keeps 64 lists, the least recently used the first to go", () => {
    const { asked, layer } = over(builtin)
    const sized = (size: number) => prepare([{ ...brand, size }])
    return Effect.gen(function*() {
      yield* Effect.forEach(Array.range(1, 64), sized, { concurrency: 1 })
      yield* sized(1)
      expect(asked).toHaveLength(64)
      // The 65th list takes the place of size 2, unused the longest; size 1 was used since.
      yield* sized(65)
      yield* sized(1)
      expect(asked).toHaveLength(65)
      yield* sized(2)
      expect(Array.map(asked, (f) => f.size)).toEqual([...Array.range(1, 65), 2])
    }).pipe(Effect.provide(layer))
  })

  it.effect("prepares without a pause from tables at hand, so a draw can run synchronously", () => {
    const { layer } = over(builtin)
    return Effect.gen(function*() {
      const twice = yield* Effect.forkChild(Effect.andThen(prepare([brand, mono]), prepare([brand, mono])), {
        startImmediately: true
      })
      expect(twice.pollUnsafe()?._tag).toBe("Success")
    }).pipe(Effect.provide(layer))
  })
})
