// A font read from its files at run time: `Fonts.fromFiles` reads each face's file with the reader that writes the
// package's own table of Geist's widths (src/FontFile.ts, which scripts/font-table.ts runs), and provides the font
// it makes as `Font.Current`, its family read from the file's name table, its words measured by the file's own widths,
// and its files' paths for a PNG to set the words in. Geist's own files give the table the package keeps, and Geist
// Mono's give Geist Mono's widths.
import { BunFileSystem } from "@effect/platform-bun"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Result } from "effect"
import { join } from "node:path"
import { Font, Picture } from "effect-diagram"
import { FontFile, Fonts } from "effect-diagram/png"
import recorded from "../fixtures/chrome-widths.json"

const FONTS = join(import.meta.dirname, "../../fonts")
const LATIN = join(FONTS, "geist-latin.woff2")
const MONO = join(FONTS, "geist-mono-latin.woff2")

/** The font `Fonts.fromFiles` provides for the faces given, read through Bun's file system. */
const fontOf = (faces: ReadonlyArray<FontFile.Face>) => Font.Current.pipe(Effect.provide(Fonts.fromFiles(faces)), Effect.provide(BunFileSystem.layer))

/** The labels Chrome's widths were recorded for, and every character of Latin and Latin-1. */
const TEXTS = [
  ...recorded.regular.map((row) => row.label),
  ...Array.from({ length: 95 }, (_, i) => String.fromCodePoint(32 + i)).map((char) => `a${char}b`),
  ...Array.from({ length: 96 }, (_, i) => String.fromCodePoint(160 + i)).map((char) => `a${char}b`)
]

/** How wide each text is laid out in the options given, at the size each face's widths are given in. */
const widths = (options: Picture.WordsOptions): ReadonlyArray<number> => TEXTS.map((text) => Picture.words([{ text }], { size: 1000, ...options }).width)

describe("a font read from its files", () => {
  it.effect("is Geist's table where its faces are Geist's files: the widths the package keeps, at each weight and in code", () =>
    Effect.gen(function*() {
      const font = yield* fontOf([
        { role: "regular", path: LATIN, weight: 400 },
        { role: "bold", path: LATIN, weight: 600 },
        { role: "mono", path: MONO, weight: 400 }
      ])
      expect([font.family, font.mono, font.files]).toEqual(["Geist", "Geist Mono", [LATIN, MONO]])
      // Without a measure, words are measured by the table the package keeps, which the same reader wrote from these files.
      for (const options of [{}, { weight: 500 }, { weight: 600 }, { mono: true }]) {
        expect(widths({ ...options, measure: font.measure }), JSON.stringify(options)).toEqual(widths(options))
      }
    }))

  it.effect("is Geist Mono's, by its name table and its own widths, where its regular face is Geist Mono's file", () =>
    Effect.gen(function*() {
      const font = yield* fontOf([{ role: "regular", path: MONO, weight: 400 }])
      expect([font.family, font.mono, font.files]).toEqual(["Geist Mono", undefined, [MONO]])
      expect(widths({ measure: font.measure })).toEqual(widths({ mono: true }))
      expect(widths({ measure: font.measure })).not.toEqual(widths({}))
    }))

  it.effect("fails, naming the path, where a face's file isn't there or is no font", () =>
    Effect.gen(function*() {
      const missing = join(FONTS, "no-such-font.woff2")
      const gone = yield* Effect.flip(fontOf([{ role: "regular", path: missing, weight: 400 }]))
      expect([gone._tag, gone.message]).toEqual(["FontFailed", expect.stringContaining(missing)])
      const licence = join(FONTS, "OFL.txt")
      const text = yield* Effect.flip(fontOf([{ role: "regular", path: LATIN, weight: 400 }, { role: "mono", path: licence, weight: 400 }]))
      expect([text._tag, text.message]).toEqual(["FontFailed", expect.stringContaining(licence)])
    }))

  it.effect("fails where its faces name no regular one, or one role twice", () =>
    Effect.gen(function*() {
      const bold = yield* Effect.flip(fontOf([{ role: "bold", path: LATIN, weight: 600 }]))
      expect(bold.message).toContain("regular")
      const twice = yield* Effect.flip(fontOf([{ role: "regular", path: LATIN, weight: 400 }, { role: "regular", path: MONO, weight: 400 }]))
      expect(twice.message).toContain("regular")
    }))

  it.effect("is the font provided around it where its faces are none", () =>
    Effect.gen(function*() {
      expect(yield* fontOf([])).toEqual(Font.geist)
    }))
})

describe("a face, as a command line names it", () => {
  it("is a role, a path and a weight: the path read whole wherever an @ is in it, and a weight only from its end", () => {
    expect(FontFile.faceOf("bold=fonts/Geist.woff2@600")).toEqual(Result.succeed({ role: "bold", path: "fonts/Geist.woff2", weight: 600 }))
    expect(FontFile.faceOf("regular=node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2")).toEqual(
      Result.succeed({ role: "regular", path: "node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2", weight: 400 })
    )
    expect(FontFile.faceOf("bold=node_modules/.bun/geist@1.9.2/Geist-SemiBold.ttf")).toEqual(Result.succeed({ role: "bold", path: "node_modules/.bun/geist@1.9.2/Geist-SemiBold.ttf", weight: 600 }))
    expect(FontFile.faceOf("mono=a=b/mono.ttf@400")).toEqual(Result.succeed({ role: "mono", path: "a=b/mono.ttf", weight: 400 }))
  })

  it.each([
    ["no role", "fonts/Geist.woff2", "role=path"],
    ["a role there is none of", "italic=fonts/Geist.woff2", "regular, bold or mono"],
    ["no path", "regular=", "a path"],
    ["no path before its weight", "bold=@600", "a path"],
    ["a weight past 1000", "bold=fonts/Geist.woff2@1200", "from 1 to 1000"],
    ["a weight of 0", "bold=fonts/Geist.woff2@0", "from 1 to 1000"]
  ])("is refused, with what a face is, where it has %s", (_, text, says) => {
    const refused = FontFile.faceOf(text)
    expect(Result.isFailure(refused) ? refused.failure : "").toContain(says)
  })
})
