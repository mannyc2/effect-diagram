/**
 * A host's own faces, for measuring and for embedding in the SVG and PNG files it writes: from font files (`layer`),
 * read with `FileSystem`, or from their bytes (`layerBytes`), wherever they came from. A family is one file, or one for
 * each weight and slant. Each is read once, when the layer is built; its tables come from the file itself (TrueType or
 * OpenType: `head`, `hhea`, `hmtx`, `OS/2` and a Unicode `cmap`; no kerning). A family the files do not name measures as
 * the bundled default face and embeds Geist only when its family matches Geist. Paths come from flags or options, never
 * the environment.
 *
 * Both give the faces and the measure that reads them, so text is measured in the face it is drawn in:
 * `Layer.merge(Layers.render, FontFiles.layer({ Inter: "Inter.ttf" }))`. Text is drawn in the family its look names, so
 * the look names yours: `Look.merge(Look.standard, { metrics: { font: { family: "Inter" } } })`. A PNG finds a face by
 * the family name inside its file (`fc-scan` shows it), so name the family as the file does: under another name a PNG's
 * text is measured in it and drawn in the default face, where an SVG is right. Of two such layers the later one's faces
 * are taken, so give all your families in one call.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import { familyOf } from "./internal/scene/text.ts"
import * as Text from "./Text.ts"

const MAX_CP = 0x10ffff

/** The tags a font file opens with (its first four bytes, big-endian): OpenType's, then the two WOFF containers'. */
const MAGIC = { otf: 0x4f54544f, woff: 0x774f4646, woff2: 0x774f4632 } as const

/** What a part of the parser reads, or why the file does not read (`FontError`'s reason, without the file). */
type Parse<A> = Result.Result<A, string>

/** A code point's glyph id, none where the face has no glyph for it. */
type Lookup = (cp: number) => number | undefined

/** Where a table sits in the file: its first byte and the byte past its last, as the table directory says. */
interface Span {
  readonly at: number
  readonly end: number
}

const need = (ok: boolean, reason: string): Parse<void> => (ok ? Result.void : Result.fail(reason))

/** Prefers Unicode `cmap` subtables (`(0,*)`, `(3,10)`, `(3,1)`) and format 12 over Symbol `(3,0)`. */
const subtableRank = (platform: number, encoding: number, format: number): number => {
  if (format !== 12 && format !== 4) return 99
  if (platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))) return format === 12 ? 0 : 1
  return platform === 3 && encoding === 0 ? (format === 12 ? 4 : 5) : format === 12 ? 2 : 3
}

const findRange = <T extends readonly [number, number, ...ReadonlyArray<number>]>(
  rows: ReadonlyArray<T>,
  cp: number
): T | undefined => {
  let lo = 0
  let hi = rows.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const r = rows[mid]
    if (r === undefined) return undefined
    if (cp < r[0]) hi = mid - 1
    else if (cp > r[1]) lo = mid + 1
    else return r
  }
  return undefined
}

/** A format 12 subtable at `at`, read within its `cmap` table (up to `end`). */
const cmap12 = (v: DataView, at: number, end: number): Parse<Lookup> =>
  Result.gen(function*() {
    yield* need(at + 16 <= end, "truncated cmap format 12 header")
    const n = v.getUint32(at + 12)
    yield* need(at + 16 + n * 12 <= end, "truncated cmap format 12 table")
    const ranges: Array<readonly [number, number, number]> = []
    for (let g = 0; g < n; g++) {
      const base = at + 16 + g * 12
      const start = v.getUint32(base)
      const last = Math.min(v.getUint32(base + 4), MAX_CP)
      const first = v.getUint32(base + 8)
      if (start <= MAX_CP && start <= last) ranges.push([start, last, first])
    }
    ranges.sort((a, b) => a[0] - b[0])
    return (cp: number) => {
      const r = findRange(ranges, cp)
      return r === undefined ? undefined : r[2] + cp - r[0]
    }
  })

/** A format 4 subtable at `at`, read within its `cmap` table (up to `end`). */
const cmap4 = (v: DataView, at: number, end: number): Parse<Lookup> =>
  Result.gen(function*() {
    yield* need(at + 8 <= end, "truncated cmap format 4 header")
    const segCountX2 = v.getUint16(at + 6)
    const subLen = v.getUint16(at + 2)
    yield* need(
      segCountX2 % 2 === 0 && at + 16 + segCountX2 * 4 <= end && at + subLen <= end,
      "truncated cmap format 4 table"
    )
    const segs = segCountX2 / 2
    const idRangeBase = at + 16 + segs * 6
    const glyphBase = idRangeBase + segs * 2
    const tableEnd = Math.max(glyphBase, at + subLen)
    const glyphIds = new Uint16Array(Math.max(0, (tableEnd - glyphBase) >> 1))
    for (let i = 0; i < glyphIds.length; i++) glyphIds[i] = v.getUint16(glyphBase + i * 2)
    const f4: Array<readonly [number, number, number, number]> = []
    for (let s = 0; s < segs; s++) {
      const last = v.getUint16(at + 14 + s * 2)
      const start = v.getUint16(at + 16 + segs * 2 + s * 2)
      if (start === 0xffff || start > last) continue
      const clampedEnd = last === 0xffff ? 0xfffe : last
      const delta = v.getInt16(at + 16 + segs * 4 + s * 2)
      const rangeAt = idRangeBase + s * 2
      const range = v.getUint16(rangeAt)
      let glyphOff = -1
      if (range !== 0) {
        const byteOff = rangeAt + range
        yield* need(
          byteOff >= glyphBase && byteOff + (clampedEnd - start + 1) * 2 <= tableEnd,
          "truncated cmap format 4 glyphIdArray"
        )
        glyphOff = (byteOff - glyphBase) >> 1
      }
      f4.push([start, clampedEnd, delta, glyphOff])
    }
    f4.sort((a, b) => a[0] - b[0])
    return (cp: number) => {
      const seg = cp > 0xfffe ? undefined : findRange(f4, cp)
      if (seg === undefined) return undefined
      const g = seg[3] < 0 ? cp + seg[2] : glyphIds[seg[3] + cp - seg[0]] ?? 0
      return g === 0 ? undefined : (seg[3] < 0 ? g : g + seg[2]) & 0xffff
    }
  })

/** A compact glyph-id lookup from the best Unicode `cmap` subtable, retaining no reference to the raw font bytes. */
const glyphs = (v: DataView, cmap: Span): Parse<Lookup> =>
  Result.gen(function*() {
    yield* need(cmap.at + 4 <= cmap.end, "truncated cmap header")
    const numTables = v.getUint16(cmap.at + 2)
    yield* need(cmap.at + 4 + numTables * 8 <= cmap.end, "truncated cmap directory")
    let bestAt: number | undefined
    let bestRank = 99
    for (let i = 0; i < numTables; i++) {
      const rec = cmap.at + 4 + i * 8
      const at = cmap.at + v.getUint32(rec + 4)
      if (at + 2 > cmap.end) continue
      const r = subtableRank(v.getUint16(rec), v.getUint16(rec + 2), v.getUint16(at))
      if (r < bestRank) {
        bestAt = at
        bestRank = r
      }
    }
    if (bestAt === undefined) return () => undefined
    return yield* v.getUint16(bestAt) === 12 ? cmap12(v, bestAt, cmap.end) : cmap4(v, bestAt, cmap.end)
  })

/** The table directory: each table's span by its tag, every one inside the file. */
const directory = (v: DataView): Parse<ReadonlyMap<string, Span>> =>
  Result.gen(function*() {
    yield* need(v.byteLength >= 12, "the file is too short to be a font")
    const tag = v.getUint32(0)
    yield* need(tag !== MAGIC.woff2 && tag !== MAGIC.woff, "a WOFF file: give the TrueType or OpenType file")
    const numTables = v.getUint16(4)
    yield* need(12 + numTables * 16 <= v.byteLength, "truncated table directory")
    const dir = new Map<string, Span>()
    for (let i = 0; i < numTables; i++) {
      const rec = 12 + i * 16
      const at = v.getUint32(rec + 8)
      const length = v.getUint32(rec + 12)
      yield* need(at + length <= v.byteLength, "truncated font table")
      const name = String.fromCharCode(v.getUint8(rec), v.getUint8(rec + 1), v.getUint8(rec + 2), v.getUint8(rec + 3))
      dir.set(name, { at, end: at + length })
    }
    return dir
  })

/** A file's face: its tables, the weight and the slant it says it has, and the file as a data URL. */
interface Face {
  readonly table: Text.Table
  readonly weight: number
  readonly style: "normal" | "italic"
  readonly src: string
}

/**
 * A face read out of its file, so its bytes can be released: every read bounded by its own table's span, so a short or
 * lying file is a reason, never an exception.
 */
const parse = (bytes: Uint8Array): Parse<Omit<Face, "src">> =>
  Result.gen(function*() {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const dir = yield* directory(v)
    const head = dir.get("head")
    const hhea = dir.get("hhea")
    const hmtx = dir.get("hmtx")
    const cmap = dir.get("cmap")
    if (head === undefined || hhea === undefined || hmtx === undefined || cmap === undefined) {
      return yield* Result.fail("not a TrueType or OpenType font: no head, hhea, hmtx or cmap table")
    }
    yield* need(head.at + 20 <= head.end, "truncated head table")
    yield* need(hhea.at + 36 <= hhea.end, "truncated hhea table")
    const unitsPerEm = v.getUint16(head.at + 18)
    const metrics = v.getUint16(hhea.at + 34)
    yield* need(unitsPerEm > 0, "unitsPerEm must be positive")
    yield* need(metrics > 0, "numberOfHMetrics must be positive")
    yield* need(hmtx.at + metrics * 4 <= hmtx.end, "truncated hmtx table")
    const lookup = yield* glyphs(v, cmap)
    const advances = new Uint16Array(metrics)
    for (let i = 0; i < metrics; i++) advances[i] = v.getUint16(hmtx.at + i * 4)
    const notdef = advances[0] ?? 0
    const last = metrics - 1
    const advance = (cp: number) => {
      const g = lookup(cp)
      return g === undefined ? notdef : advances[g < last ? g : last] ?? notdef
    }
    const os2 = dir.get("OS/2")
    return {
      table: {
        unitsPerEm,
        ascent: v.getInt16(hhea.at + 4),
        descent: v.getInt16(hhea.at + 6),
        advance,
        has: (cp: number) => lookup(cp) !== undefined
      },
      weight: os2 === undefined || os2.at + 6 > os2.end ? 400 : v.getUint16(os2.at + 4),
      style: head.at + 46 <= head.end && (v.getUint16(head.at + 44) & 2) !== 0 ? "italic" as const : "normal" as const
    }
  })

/** Font MIME type from container magic bytes rather than filename extension. */
const mimeOf = (bytes: Uint8Array): string => {
  if (bytes.length < 4) return "font/ttf"
  const tag = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0)
  return tag === MAGIC.otf
    ? "font/otf"
    : tag === MAGIC.woff2
    ? "font/woff2"
    : tag === MAGIC.woff
    ? "font/woff"
    : "font/ttf"
}

/** A face from its file's bytes, or why they do not read; `file` says which file, where it has a name. */
const faceFrom = (family: string, bytes: Uint8Array, file?: string): Effect.Effect<Face, Text.FontError> =>
  Effect.fromResult(Result.mapBoth(parse(bytes), {
    onSuccess: (face) => ({ ...face, src: `data:${mimeOf(bytes)};base64,${Base64.encode(bytes)}` }),
    onFailure: (reason) => new Text.FontError({ family, reason: file === undefined ? reason : `${file}: ${reason}` })
  }))

const loadFace =
  /*#__PURE__*/ (() =>
    Effect.fn("effect-diagram/FontFiles/loadFace")(function*(family: string, file: string) {
      const fs = yield* FileSystem.FileSystem
      const bytes = yield* Effect.mapError(fs.readFile(file), (e) => new Text.FontError({ family, reason: e.message }))
      return yield* faceFrom(family, bytes, file)
    }))()

type Cut = Pick<Text.Font, "style" | "weight">

/** How far a weight is from the one asked for, as CSS counts: first that way in which it is to be looked for. */
const away = (weight: number, asked: number): number => {
  const over = weight - asked
  const near = asked > 500 || (asked >= 400 && weight <= 500) ? over >= 0 : over <= 0
  return Math.abs(over) + (near ? 0 : asked <= 500 && weight > 500 ? 2000 : 1000)
}

/** A family's face for a font: of its slant where there is one, then of the nearest weight. */
const faceOf = (faces: Array.NonEmptyReadonlyArray<Face>, { style = "normal", weight = 400 }: Cut): Face =>
  Array.min(
    faces,
    Order.mapInput(Order.Number, (face: Face) => (face.style === style ? 0 : 1e4) + away(face.weight, weight))
  )

/** What a family is given as: one face, or one for each weight and slant, which the files themselves say. */
type Family<F> = F | Array.NonEmptyReadonlyArray<F>

/**
 * The faces of each family, read by `load` as the layer is built, and the measure that reads their tables: a measure of
 * its own (`Layer.fresh`), as another one in the same build reads other fonts.
 */
const layerOf = <F, R>(
  files: Readonly<Record<string, Array.NonEmptyReadonlyArray<F>>>,
  load: (family: string, file: F) => Effect.Effect<Face, Text.FontError, R>
): Layer.Layer<Text.Fonts | Text.TextMetrics, Text.FontError, R> =>
  Layer.provideMerge(
    Layer.fresh(Text.layerTables),
    Layer.effect(
      Text.Fonts,
      Effect.gen(function*() {
        const loaded = yield* Effect.forEach(
          Record.toEntries(files),
          ([family, own]) =>
            Effect.map(
              Effect.forEach(own, (file) => load(family, file), { concurrency: 8 }),
              (faces) => [family, faces] as const
            ),
          { concurrency: 8 }
        )
        const families = Record.fromEntries(loaded)
        return Text.Fonts.of({
          table: (font) =>
            Option.match(Record.get(families, font.family), {
              onNone: () => Text.fontsBuiltin.table(font),
              onSome: (faces) => Effect.succeed(familyOf((weight, style) => faceOf(faces, { weight, style }).table))
            }),
          inline: (font) =>
            Option.match(Record.get(families, font.family), {
              onNone: () => Text.fontsBuiltin.inline(font),
              onSome: (faces) => Effect.succeed({ ...font, src: faceOf(faces, font).src })
            })
        })
      })
    )
  )

/**
 * The faces in font files by family, one file or one for each weight and slant, and text measured in them; other
 * families are the bundled default face.
 * @stability unstable
 */
export const layer = (
  files: Readonly<Record<string, Family<string>>>
): Layer.Layer<Text.Fonts | Text.TextMetrics, Text.FontError, FileSystem.FileSystem> =>
  layerOf(Record.map(files, (own) => (Predicate.isString(own) ? Array.of(own) : own)), loadFace)

/**
 * `layer` from the files' bytes, TrueType or OpenType: fonts fetched, bundled or made, with no file system.
 * @stability unstable
 */
export const layerBytes = (
  files: Readonly<Record<string, Family<Uint8Array>>>
): Layer.Layer<Text.Fonts | Text.TextMetrics, Text.FontError> =>
  layerOf(
    Record.map(files, (own) => (Predicate.isUint8Array(own) ? Array.of(own) : own)),
    (family, bytes) => faceFrom(family, bytes)
  )
