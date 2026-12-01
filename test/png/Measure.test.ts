import { BunFileSystem, BunPath } from "@effect/platform-bun"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Layer, Result } from "effect"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import { Picture } from "effect-diagram"
import { FontFile, geistFonts } from "effect-diagram/png"
import recorded from "../fixtures/chrome-widths.json"

type Row = Readonly<{ label: string; canvas: number; span: number }>

const FONTS = join(import.meta.dirname, "../../fonts")

type Face = "regular" | "bold" | "mono"

const FACES: ReadonlyArray<readonly [Face, Picture.WordsOptions]> = [
  ["regular", {}],
  ["bold", { weight: 600 }],
  ["mono", { mono: true }]
]

/** Each face's font file in the package's copy of Geist, its family and the weight it is read at. */
const FILES: Readonly<Record<Face, readonly [file: string, family: string, weight: number]>> = {
  regular: ["geist-latin.woff2", "Geist", 400],
  bold: ["geist-latin.woff2", "Geist", 600],
  mono: ["geist-mono-latin.woff2", "Geist Mono", 400]
}

/** A font file's widths and kerning at a weight, as scripts/font-table.ts reads them, its family the one asked for. */
const tableAt = (file: string, family: string, weight: number) => {
  const table = Result.getOrThrow(FontFile.tableOf(new Uint8Array(readFileSync(file)), { weight }))
  expect(table.family, file).toBe(family)
  return table
}

/** A face's widths and kerning, as scripts/font-table.ts reads them from the package's copy of its font file. */
const tableIn = (face: Face) => {
  const [file, family, weight] = FILES[face]
  return tableAt(join(FONTS, file), family, weight)
}

type Table = ReturnType<typeof tableIn>

/** A text's width in a face's units, as its table adds it up: each character's width and each pair's kerning by class. */
const unitsOf = (table: Table, text: string): number => {
  const codes = [...text].map((char) => char.codePointAt(0) ?? 0)
  const kerning = table.kerning
  return codes.reduce((units, code, index) => {
    const before = codes[index - 1]
    const left = before === undefined ? 0 : (kerning?.left[before] ?? 0)
    const right = kerning?.right[code] ?? 0
    const kern = kerning === undefined || left === 0 || right === 0 ? 0 : (kerning.values[left * kerning.columns + right] ?? 0)
    return units + (table.widths[code] ?? Number.NaN) + kern
  }, 0)
}

/** How wide a run of words is laid out, in the options given. */
const widthOf = (text: string, options: Picture.WordsOptions): number => Picture.words([{ text }], options).width

describe("Measure", () => {
  // The fixture is headless Chrome's own widths for these labels in Geist at 14 pixels, recorded by
  // scripts/chrome-widths.ts. The estimate the library used before missed by up to 15%.
  for (const [face, options] of FACES) {
    it(`lays out ${face} labels within 2% of Chrome's widths`, () => {
      const rows: ReadonlyArray<Row> = recorded[face]
      const misses = rows.flatMap((row) => {
        const width = Picture.words(row.label, { size: recorded.size, ...options }).width
        const miss = Math.abs(width - row.span) / row.span
        return miss > 0.02 ? [`${row.label}: ${width.toFixed(2)} where Chrome drew ${row.span}`] : []
      })
      expect(misses).toEqual([])
    })
  }

  it("is closer to Chrome than the estimate on average, by ten times or more", () => {
    // The estimate, six classes of character, missed these labels by 3.588% on average.
    const mean = recorded.regular.reduce((sum: number, row: Row) => sum + Math.abs(Picture.words(row.label, { size: 14 }).width - row.span) / row.span, 0)
      / recorded.regular.length
    expect(mean * 10).toBeLessThan(0.03588)
  })

  it("measures each character of Geist's three faces, and each pair, as the script reads them from the package's font files, so the table isn't stale, every time it's asked", () => {
    // At a face's own size a width in pixels is one in its units. A space alone is no word and takes no room, so a
    // space is measured between two words. The faces are measured twice, the second time by the measure kept.
    for (const round of [1, 2]) {
      for (const [face, options] of FACES) {
        const table = tableIn(face)
        const at = (text: string): number => widthOf(text, { ...options, size: table.unitsPerEm })
        const codes = Object.keys(table.widths).map(Number)
        const characters = codes.flatMap((code) => {
          const char = String.fromCodePoint(code)
          const width = /\s/.test(char) ? at(`a${char}b`) - at("a") - at("b") : at(char)
          return Math.abs(width - (table.widths[code] ?? Number.NaN)) < 1e-6 ? [] : [`U+${code.toString(16)}: ${width} where the file gives ${table.widths[code]}`]
        })
        const pairs = codes.flatMap((left) =>
          codes.flatMap((right) => {
            const text = String.fromCodePoint(left, right)
            return /\s/.test(text) || Math.abs(at(text) - unitsOf(table, text)) < 1e-6 ? [] : [`${text}: ${at(text)} where the file gives ${unitsOf(table, text)}`]
          }))
        expect([...characters, ...pairs.slice(0, 20)], `${face}, the ${round === 1 ? "first" : "second"} time`).toEqual([])
      }
    }
  })

  it.effect("reads TrueType as it reads WOFF2: Geist's .ttf files in the geist package give the widths of the files in fonts/", () =>
    Effect.gen(function*() {
      const [regular, bold, mono] = yield* geistFonts
      expect(mono, "the geist package's three files").toBeDefined()
      const same = (file: string, face: Face) => {
        const [, family, weight] = FILES[face]
        const table = tableAt(file, family, weight)
        const widths = tableIn(face).widths
        // fonts/ holds a Latin subset, so the whole font holds more characters; those it holds are as wide.
        for (const code of Object.keys(widths)) expect(table.widths[Number(code)], `${family} ${weight} U+${Number(code).toString(16)}`).toBe(widths[Number(code)])
      }
      same(regular!, "regular")
      same(bold!, "bold")
      same(mono!, "mono")
    }).pipe(Effect.provide(Layer.mergeAll(BunFileSystem.layer, BunPath.layer)))
  )

  it("keeps the table small: under 4 kB gzipped for all three faces", () => {
    const text = readFileSync(join(import.meta.dirname, "../../src/internal/text/fonts/Geist.ts"))
    expect(gzipSync(text, { level: 9 }).length).toBeLessThan(4000)
  })

  it("kerns: AV is narrower than A and V apart", () => {
    const at = (text: string): number => widthOf(text, { size: 100 })
    expect(at("AV")).toBeLessThan(at("A") + at("V") - 1)
  })

  it("draws weights between regular and bold between their widths", () => {
    const at = (weight: number) => Picture.words("Revenue assurance", { size: 14, weight }).width
    expect(at(400)).toBeLessThan(at(500))
    expect(at(500)).toBeLessThan(at(600))
    expect(at(700)).toBe(at(600))
  })

  it("gives a character outside the table a width by what it is", () => {
    const at = (text: string, options: Picture.WordsOptions = {}): number => widthOf(text, { size: 10, ...options })
    expect(at("́")).toBe(0)
    expect(at("漢")).toBe(10)
    expect(at("⇒")).toBeCloseTo(9, 6)
    expect(at("⇒", { mono: true })).toBeCloseTo(6, 6)
    expect(at("Ж")).toBeCloseTo(tableIn("regular").fallback / 100, 6)
  })
})
