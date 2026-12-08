/**
 * Font files read with `FileSystem`, which no page can: a host's own faces for measuring and for embedding in the SVG
 * and PNG files the bins write. Each family's file is read once, when the layer is built; its tables come from the
 * file itself (TrueType or OpenType: `head`, `hhea`, `hmtx` and a Unicode `cmap`; no kerning). A family the files do
 * not name measures as the bundled default face and embeds Geist only when its family matches Geist. Paths come from
 * flags or options, never the environment.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import { geist } from "./fonts/geist.ts"
import * as Plain from "./internal/scene/text.ts"
import * as Text from "./Text.ts"

const MAX_CP = 0x10ffff
const DATA_FONT = /^data:font\/(?:woff2|woff|ttf|otf|sfnt);base64,[A-Za-z0-9+/]+={0,2}$/i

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
  let [lo, hi] = [0, rows.length - 1]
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

const cmap12 = (v: DataView, bestAt: number): (cp: number) => number | undefined => {
  const n = v.getUint32(bestAt + 12)
  if (bestAt + 16 + n * 12 > v.byteLength) throw new RangeError("truncated cmap format 12 table")
  const ranges: Array<readonly [number, number, number]> = []
  for (let g = 0; g < n; g++) {
    const base = bestAt + 16 + g * 12
    const [start, end, first] = [v.getUint32(base), Math.min(v.getUint32(base + 4), MAX_CP), v.getUint32(base + 8)]
    if (start <= MAX_CP && start <= end) ranges.push([start, end, first])
  }
  ranges.sort((a, b) => a[0] - b[0])
  return (cp) => {
    const r = findRange(ranges, cp)
    return r === undefined ? undefined : r[2] + cp - r[0]
  }
}

const cmap4 = (v: DataView, bestAt: number): (cp: number) => number | undefined => {
  const [segCountX2, subLen] = [v.getUint16(bestAt + 6), v.getUint16(bestAt + 2)]
  if (segCountX2 % 2 !== 0 || bestAt + 16 + segCountX2 * 4 > v.byteLength || bestAt + subLen > v.byteLength) {
    throw new RangeError("truncated cmap format 4 table")
  }
  const segs = segCountX2 / 2
  const idRangeBase = bestAt + 16 + segs * 6
  const glyphBase = idRangeBase + segs * 2
  const tableEnd = Math.max(glyphBase, bestAt + subLen)
  const glyphIds = new Uint16Array(Math.max(0, (tableEnd - glyphBase) >> 1))
  for (let i = 0; i < glyphIds.length; i++) glyphIds[i] = v.getUint16(glyphBase + i * 2)
  const f4: Array<readonly [number, number, number, number]> = []
  for (let s = 0; s < segs; s++) {
    const [end, start] = [v.getUint16(bestAt + 14 + s * 2), v.getUint16(bestAt + 16 + segs * 2 + s * 2)]
    if (start === 0xffff || start > end) continue
    const clampedEnd = end === 0xffff ? 0xfffe : end
    const [delta, rangeAt] = [v.getInt16(bestAt + 16 + segs * 4 + s * 2), idRangeBase + s * 2]
    const range = v.getUint16(rangeAt)
    let glyphOff = -1
    if (range !== 0) {
      const byteOff = rangeAt + range
      if (byteOff < glyphBase || byteOff + (clampedEnd - start + 1) * 2 > tableEnd) {
        throw new RangeError("truncated cmap format 4 glyphIdArray")
      }
      glyphOff = (byteOff - glyphBase) >> 1
    }
    f4.push([start, clampedEnd, delta, glyphOff])
  }
  f4.sort((a, b) => a[0] - b[0])
  return (cp) => {
    const seg = cp > 0xfffe ? undefined : findRange(f4, cp)
    if (seg === undefined) return undefined
    const g = seg[3] < 0 ? cp + seg[2] : glyphIds[seg[3] + cp - seg[0]] ?? 0
    return g === 0 ? undefined : (seg[3] < 0 ? g : g + seg[2]) & 0xffff
  }
}

/** A compact glyph-id lookup from the best Unicode `cmap` subtable, retaining no reference to the raw font bytes. */
const glyphs = (v: DataView, cmap: number): (cp: number) => number | undefined => {
  const numTables = v.getUint16(cmap + 2)
  if (cmap + 4 + numTables * 8 > v.byteLength) throw new RangeError("truncated cmap directory")
  let bestAt: number | undefined
  let bestRank = 99
  for (let i = 0; i < numTables; i++) {
    const rec = cmap + 4 + i * 8
    const at = cmap + v.getUint32(rec + 4)
    if (at + 2 > v.byteLength) continue
    const r = subtableRank(v.getUint16(rec), v.getUint16(rec + 2), v.getUint16(at))
    if (r < bestRank) [bestAt, bestRank] = [at, r]
  }
  return bestAt === undefined ? () => undefined : v.getUint16(bestAt) === 12 ? cmap12(v, bestAt) : cmap4(v, bestAt)
}

/** A face's tables copied out of its file so raw font bytes can be released; fails with `FontError` when invalid. */
const tableOf = (family: string, file: string, bytes: Uint8Array): Effect.Effect<Text.Table, Text.FontError> => {
  const fail = (reason: string) => Effect.fail(new Text.FontError({ family, reason: `${file}: ${reason}` }))
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 12) return fail("the file is too short to be a font")
  const tag = v.getUint32(0)
  if (tag === 0x774f4632 || tag === 0x774f4646) return fail("a WOFF file: give the TrueType or OpenType file")
  const numTables = v.getUint16(4)
  if (12 + numTables * 16 > bytes.length) return fail("truncated table directory")
  const dir = new Map<string, number>()
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16
    const [offset, length] = [v.getUint32(rec + 8), v.getUint32(rec + 12)]
    if (offset + length > bytes.length) return fail("truncated font table")
    dir.set(String.fromCharCode(...bytes.subarray(rec, rec + 4)), offset)
  }
  const [head, hhea, hmtx, cmap] = ["head", "hhea", "hmtx", "cmap"].map((t) => dir.get(t))
  if (head === undefined || hhea === undefined || hmtx === undefined || cmap === undefined) {
    return fail("not a TrueType or OpenType font: no head, hhea, hmtx or cmap table")
  }
  return Effect.try({
    try: () => {
      if (head + 20 > bytes.length || hhea + 36 > bytes.length) throw new RangeError("truncated head or hhea table")
      const unitsPerEm = v.getUint16(head + 18)
      const metrics = v.getUint16(hhea + 34)
      if (unitsPerEm === 0) throw new RangeError("unitsPerEm must be positive")
      if (metrics === 0) throw new RangeError("numberOfHMetrics must be positive")
      if (hmtx + metrics * 4 > bytes.length) throw new RangeError("truncated hmtx table")
      const lookup = glyphs(v, cmap)
      const advances = new Uint16Array(metrics)
      for (let i = 0; i < metrics; i++) advances[i] = v.getUint16(hmtx + i * 4)
      const notdef = advances[0] ?? 0
      const last = metrics - 1
      return {
        unitsPerEm,
        ascent: v.getInt16(hhea + 4),
        descent: v.getInt16(hhea + 6),
        advance: (cp: number) => {
          const g = lookup(cp)
          return g === undefined ? notdef : advances[g < last ? g : last] ?? notdef
        },
        kern: () => 0
      }
    },
    catch: (e) => new Text.FontError({ family, reason: `${file}: its tables do not read: ${String(e)}` })
  })
}

/** Font MIME type from container magic bytes rather than filename extension. */
const mimeOf = (bytes: Uint8Array): string => {
  if (bytes.length < 4) return "font/ttf"
  const tag = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0)
  return tag === 0x4f54544f
    ? "font/otf"
    : tag === 0x774f4632
    ? "font/woff2"
    : tag === 0x774f4646
    ? "font/woff"
    : "font/ttf"
}

const loadFace =
  /*#__PURE__*/ (() =>
    Effect.fn("FontFiles.loadFace")(function*(fs: FileSystem.FileSystem, family: string, file: string) {
      const bytes = yield* Effect.mapError(fs.readFile(file), (e) => new Text.FontError({ family, reason: e.message }))
      const table = yield* tableOf(family, file, bytes)
      return { table, src: `data:${mimeOf(bytes)};base64,${Base64.encode(bytes)}` }
    }))()

const inlineFallback = (font: Text.Font): Text.Font => {
  if (font.src !== undefined && DATA_FONT.test(font.src)) return font
  if (font.family === geist.family) return { ...font, src: geist.src }
  if (font.src === undefined) return font
  const { src: _, ...rest } = font
  return rest
}

/**
 * The `Fonts` service from font files by family; other families measure as the bundled default face.
 * @stability unstable
 */
export const layer = (
  files: Readonly<Record<string, string>>
): Layer.Layer<Text.Fonts, Text.FontError, FileSystem.FileSystem> =>
  Layer.effect(
    Text.Fonts,
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const loaded = yield* Effect.forEach(
        Object.entries(files),
        ([family, file]) => Effect.map(loadFace(fs, family, file), (face) => [family, face] as const),
        { concurrency: "unbounded" }
      )
      const faces = new Map(loaded)
      return Text.Fonts.of({
        table: (font) => Effect.succeed(faces.get(font.family)?.table ?? Plain.builtin),
        inline: (font) => {
          const hit = faces.get(font.family)
          return Effect.succeed(hit !== undefined ? { ...font, src: hit.src } : inlineFallback(font))
        }
      })
    })
  )
