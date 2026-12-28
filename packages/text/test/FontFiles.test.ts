/** `FontFiles`: a face's tables read from its bytes and its file, as written byte by byte in `fixtures.ts`. */
import * as FontFiles from "@effect-diagram/text/FontFiles"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as PlatformError from "effect/PlatformError"
import type { Face, Subtable } from "./fixtures.ts"
import { cmapOf, font, format12, format4, sfnt, tablesOf } from "./fixtures.ts"

const face: Text.Font = { family: "F", size: 100 }
const services = Effect.all({ fonts: Text.Fonts, metrics: Text.TextMetrics }, { concurrency: 1 })
const loaded = (bytes: Uint8Array) => Effect.provide(services, FontFiles.layerBytes({ F: bytes }))
const tableOf = (bytes: Uint8Array) => Effect.flatMap(loaded(bytes), ({ fonts }) => fonts.table(face))

/** The advances of these code points in the face these bytes make. */
const advances = (made: Face, codes: ReadonlyArray<number>) =>
  Effect.map(tableOf(font(made)), (table) => Array.map(codes, (cp) => table.advance(cp)))

/** Why the bytes do not read. */
const refused = (bytes: Uint8Array) => Effect.map(Effect.flip(tableOf(bytes)), (error) => error.reason)

/** Glyph ids 0 to 9, each as wide as ten times one more than its id. */
const ten = Array.makeBy(10, (i) => (i + 1) * 10)

const unicode = (bytes: ReadonlyArray<number>): Subtable => ({ platform: 3, encoding: 1, bytes })
const mapped = (cmap: ReadonlyArray<Subtable>): Face => ({ advances: ten, cmap: cmapOf(cmap) })

describe("the table FontFiles reads", () => {
  it.effect("has the file's units, ascent and descent, and no kerning", () =>
    Effect.gen(function*() {
      const table = yield* tableOf(font({ unitsPerEm: 2048, ascent: 1900, descent: -500 }))
      expect([table.unitsPerEm, table.ascent, table.descent, table.kern]).toEqual([2048, 1900, -500, undefined])
    }))

  it.effect("gives a glyph its advance, and what the face lacks glyph 0's", () =>
    Effect.gen(function*() {
      expect(yield* advances({}, [64, 65, 66, 67, 0x1f600])).toEqual([50, 60, 70, 50, 50])
    }))

  it.effect("gives the glyphs past the last metric the last advance", () =>
    Effect.gen(function*() {
      const cmap = cmapOf([unicode(format4([{ start: 65, end: 70, delta: -64 }]))])
      expect(yield* advances({ cmap }, [65, 66, 67, 70])).toEqual([60, 70, 70, 70])
    }))

  it.effect("measures a label by the file's advances", () =>
    Effect.gen(function*() {
      const { metrics } = yield* loaded(font())
      const measure = yield* metrics.prepare([face])
      // At size 100 and 100 units an em a px is a unit.
      expect(measure({ text: "ABBz", font: face }).width).toBe(60 + 70 + 70 + 50)
    }))

  it.effect("reads bytes that stand in the middle of a longer buffer", () =>
    Effect.gen(function*() {
      const bytes = font()
      const longer = new Uint8Array(bytes.length + 8)
      longer.set(bytes, 5)
      const table = yield* tableOf(longer.subarray(5, 5 + bytes.length))
      expect(table.advance(65)).toBe(60)
    }))

  it.effect("keeps its own copy of the advances", () =>
    Effect.gen(function*() {
      const bytes = font()
      const table = yield* tableOf(bytes)
      bytes.fill(0)
      expect(table.advance(65)).toBe(60)
    }))
})

describe("a format 4 cmap", () => {
  it.effect("adds each segment's delta, modulo 65536", () =>
    Effect.gen(function*() {
      const made = mapped([unicode(format4([
        { start: 100, end: 102, delta: -99 },
        { start: 65530, end: 65532, delta: 10 }
      ]))])
      expect(yield* advances(made, [100, 102, 103, 65530, 65532])).toEqual([20, 40, 10, 50, 70])
    }))

  it.effect("reads the glyph ids a segment lists, and adds the delta to them", () =>
    Effect.gen(function*() {
      const made = mapped([unicode(format4([
        { start: 65, end: 67, ids: [3, 0, 5] },
        { start: 97, end: 98, ids: [1, 2], delta: 6 }
      ]))])
      // A listed 0 is no glyph: it takes glyph 0's advance, delta or not.
      expect(yield* advances(made, [65, 66, 67, 97, 98])).toEqual([40, 10, 60, 80, 90])
    }))

  it.effect("maps no code point of the closing segment, nor U+FFFF", () =>
    Effect.gen(function*() {
      const made = mapped([unicode(format4([
        { start: 0xfffd, end: 0xffff, delta: 5 },
        { start: 0xffff, end: 0xffff, delta: 3 }
      ]))])
      expect(yield* advances(made, [0xfffd, 0xfffe, 0xffff])).toEqual([30, 40, 10])
    }))

  it.effect("asks a segment that ends at U+FFFF for no glyph id for U+FFFF itself", () =>
    Effect.gen(function*() {
      const made = mapped([unicode(format4([{ start: 0xfffd, end: 0xffff, ids: [3, 4] }]))])
      expect(yield* advances(made, [0xfffd, 0xfffe])).toEqual([40, 50])
    }))

  it.effect("finds a segment wherever it stands in the file", () =>
    Effect.gen(function*() {
      const made = mapped([unicode(format4([
        { start: 90, end: 90, delta: -87 },
        { start: 65, end: 65, delta: -64 },
        { start: 70, end: 70, delta: -68 }
      ]))])
      expect(yield* advances(made, [65, 70, 90, 80])).toEqual([20, 30, 40, 10])
    }))
})

describe("a format 12 cmap", () => {
  it.effect("maps each group's code points from its first glyph, also past U+FFFF", () =>
    Effect.gen(function*() {
      const made = mapped([unicode(format12([[0x1f600, 0x1f602, 2], [65, 66, 5]]))])
      expect(yield* advances(made, [65, 66, 67, 0x1f600, 0x1f602, 0x1f603])).toEqual([60, 70, 10, 30, 50, 10])
    }))

  it.effect("cuts a group at U+10FFFF and passes over one that starts beyond it or ends before it starts", () =>
    Effect.gen(function*() {
      const made = mapped([
        unicode(format12([[0x10fffe, 0xffffffff, 1], [0x110000, 0x110001, 2], [70, 69, 3]]))
      ])
      expect(yield* advances(made, [0x10fffe, 0x10ffff, 0x110000, 70])).toEqual([20, 30, 10, 10])
    }))
})

describe("which cmap subtable is read", () => {
  // Each subtable maps `A` to a glyph of its own, so the advance says which was read.
  const to4 = (glyph: number) => format4([{ start: 65, end: 65, delta: glyph - 65 }])
  const to12 = (glyph: number) => format12([[65, 65, glyph]])
  const sub = (platform: number, encoding: number, bytes: ReadonlyArray<number>): Subtable => ({
    platform,
    encoding,
    bytes
  })

  const pairs: ReadonlyArray<readonly [string, Subtable, Subtable]> = [
    ["format 12 before format 4", sub(3, 10, to12(1)), sub(3, 1, to4(2))],
    ["a Unicode platform's before another's", sub(0, 3, to4(1)), sub(1, 0, to12(2))],
    ["Windows's Unicode BMP before another's", sub(3, 1, to4(1)), sub(1, 0, to4(2))],
    ["Windows's full Unicode before another's", sub(3, 10, to4(1)), sub(1, 0, to4(2))],
    ["another's format 12 before its format 4", sub(1, 0, to12(1)), sub(1, 0, to4(2))],
    ["another's before the Symbol one", sub(1, 0, to4(1)), sub(3, 0, to12(2))],
    ["the Symbol format 12 before the Symbol format 4", sub(3, 0, to12(1)), sub(3, 0, to4(2))],
    ["the Symbol one before a format it can not read", sub(3, 0, to4(1)), sub(0, 3, [0, 6, 0, 0])]
  ]
  for (const [name, first, second] of pairs) {
    it.effect(`takes ${name}, in either order`, () =>
      Effect.gen(function*() {
        expect(yield* advances(mapped([first, second]), [65])).toEqual([20])
        expect(yield* advances(mapped([second, first]), [65])).toEqual([20])
      }))
  }

  it.effect("maps nothing where no subtable is in a format it reads", () =>
    Effect.gen(function*() {
      expect(yield* advances(mapped([unicode([0, 6, 0, 0])]), [65])).toEqual([10])
    }))

  it.effect("passes over a subtable that stands outside the cmap table", () =>
    Effect.gen(function*() {
      // One record, its offset far past the table.
      const cmap = [0, 0, 0, 1, 0, 3, 0, 1, 0, 0, 1, 0]
      expect(yield* advances({ advances: ten, cmap }, [65])).toEqual([10])
    }))
})

describe("why a file does not read", () => {
  const short = (name: string, length: number) => ({
    tables: {
      [name]: Array.take(
        Option.getOrElse(Array.findFirst(tablesOf(), ([n]) => n === name), () => ["", []] as const)[1],
        length
      )
    }
  })
  const cmap = (bytes: ReadonlyArray<number>): Face => ({ cmap: bytes })
  const sub = (bytes: ReadonlyArray<number>) => cmap(cmapOf([unicode(bytes)]))
  const none = "not a TrueType or OpenType font: no head, hhea, hmtx or cmap table"

  const faces: ReadonlyArray<readonly [string, Face, string]> = [
    ["no head", { tables: { head: undefined } }, none],
    ["no hhea", { tables: { hhea: undefined } }, none],
    ["no hmtx", { tables: { hmtx: undefined } }, none],
    ["no cmap", { tables: { cmap: undefined } }, none],
    ["a head a byte short", short("head", 19), "truncated head table"],
    ["an hhea a byte short", short("hhea", 35), "truncated hhea table"],
    ["an hmtx a byte short", short("hmtx", 11), "truncated hmtx table"],
    ["no units an em", { unitsPerEm: 0 }, "unitsPerEm must be positive"],
    ["no metrics", { metrics: 0 }, "numberOfHMetrics must be positive"],
    ["a cmap without its header", cmap([0, 0, 0]), "truncated cmap header"],
    ["a cmap without its directory", cmap([0, 0, 0, 1, 0, 3]), "truncated cmap directory"],
    ["a format 12 without its header", sub(Array.take(format12([]), 15)), "truncated cmap format 12 header"],
    ["a format 12 without its groups", sub(Array.take(format12([[65, 65, 1]]), 27)), "truncated cmap format 12 table"],
    ["a format 4 without its header", sub([0, 4, 0, 24, 0, 0, 0]), "truncated cmap format 4 header"],
    [
      "a format 4 with an odd segment count",
      sub([0, 4, 0, 16, 0, 0, 0, 1, ...Array.replicate(0, 20)]),
      "truncated cmap format 4 table"
    ],
    ["a format 4 without its segments", sub([0, 4, 0, 8, 0, 0, 0, 4]), "truncated cmap format 4 table"],
    [
      "a format 4 longer than its table",
      sub([0, 4, 1, 0, ...Array.drop(format4([{ start: 65, end: 65, delta: 1 }]), 4)]),
      "truncated cmap format 4 table"
    ],
    [
      "a format 4 whose segment lists more ids than there are",
      sub(format4([{ start: 65, end: 67, ids: [1, 2] }])),
      "truncated cmap format 4 glyphIdArray"
    ]
  ]
  for (const [name, made, reason] of faces) {
    it.effect(`refuses ${name}`, () =>
      Effect.gen(function*() {
        expect(yield* refused(font(made))).toBe(reason)
      }))
  }

  const whole = font()
  const files: ReadonlyArray<readonly [string, Uint8Array, string]> = [
    ["no bytes", new Uint8Array(0), "the file is too short to be a font"],
    ["eleven bytes", whole.subarray(0, 11), "the file is too short to be a font"],
    ["a WOFF", sfnt(tablesOf(), 0x774f4646), "a WOFF file: give the TrueType or OpenType file"],
    ["a WOFF2", sfnt(tablesOf(), 0x774f4632), "a WOFF file: give the TrueType or OpenType file"],
    ["a directory cut off", whole.subarray(0, 75), "truncated table directory"],
    ["a table cut off", whole.subarray(0, whole.length - 1), "truncated font table"]
  ]
  for (const [name, bytes, reason] of files) {
    it.effect(`refuses ${name}`, () =>
      Effect.gen(function*() {
        expect(yield* refused(bytes)).toBe(reason)
      }))
  }

  it.effect("reads a format 12 of no groups that just fills its table", () =>
    Effect.gen(function*() {
      expect(yield* advances(sub(format12([])), [65])).toEqual([50])
    }))

  it.effect("names the family", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Effect.provide(services, FontFiles.layerBytes({ Brand: new Uint8Array(0) })))
      expect([error.family, error.message]).toEqual(["Brand", "Brand: the file is too short to be a font"])
    }))
})

describe("the faces FontFiles gives", () => {
  const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64")

  const kinds: ReadonlyArray<readonly [string, number]> = [["ttf", 0x00010000], ["otf", 0x4f54544f]]
  for (const [kind, tag] of kinds) {
    it.effect(`inlines a family's file as a font/${kind} data URL, by its first bytes`, () =>
      Effect.gen(function*() {
        const bytes = font({ tag })
        const { fonts } = yield* loaded(bytes)
        expect(yield* fonts.inline(face)).toStrictEqual({ ...face, src: `data:font/${kind};base64,${base64(bytes)}` })
      }))
  }

  it.effect("answers a family no file names as the default face does", () =>
    Effect.gen(function*() {
      const { fonts } = yield* loaded(font())
      const other: Text.Font = { family: "Other", size: 9, src: "other.ttf" }
      expect(yield* fonts.table(other)).toBe(Text.builtin)
      expect(yield* fonts.inline(other)).toStrictEqual({ family: "Other", size: 9 })
    }))

  it.effect("measures in the later layer's faces where two are merged", () =>
    Effect.gen(function*() {
      const both = Layer.merge(
        FontFiles.layerBytes({ F: font() }),
        FontFiles.layerBytes({ G: font({ advances: [50, 90, 90] }) })
      )
      const measure = yield* Effect.flatMap(Text.TextMetrics, (m) => m.prepare([{ family: "G", size: 100 }])).pipe(
        Effect.provide(both)
      )
      expect(measure({ text: "A", font: { family: "G", size: 100 } }).width).toBe(90)
    }))

  /** A file system of one file, `a.ttf`. */
  const disk = FileSystem.layerNoop({
    readFile: (path) =>
      path === "a.ttf"
        ? Effect.succeed(font())
        : path === "bad.ttf"
        ? Effect.succeed(new Uint8Array(0))
        : Effect.fail(PlatformError.systemError({ _tag: "NotFound", module: "FileSystem", method: "readFile" }))
  })
  const fromDisk = (files: Record<string, string>) =>
    Effect.provide(services, Layer.provide(FontFiles.layer(files), disk))

  it.effect("reads each family's file from the file system", () =>
    Effect.gen(function*() {
      const { fonts } = yield* fromDisk({ F: "a.ttf" })
      expect((yield* fonts.table(face)).advance(65)).toBe(60)
    }))

  it.effect("fails with the family and the platform's words for a file it can not read", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(fromDisk({ F: "gone.ttf" }))
      expect([error._tag, error.message]).toEqual(["FontError", "F: NotFound: FileSystem.readFile"])
    }))

  it.effect("names the file that does not parse", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(fromDisk({ F: "bad.ttf" }))
      expect(error.message).toBe("F: bad.ttf: the file is too short to be a font")
    }))
})
