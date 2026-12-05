/**
 * Font files read with `FileSystem`, which no page can: a host's own faces for measuring and for embedding in the SVG
 * and PNG files the bins write. Each family's file is read once, when the layer is built; its tables come from the
 * file itself (TrueType or OpenType: `head`, `hhea`, `hmtx` and a Unicode `cmap`; no kerning). A family the files do
 * not name measures and embeds as the bundled default face. Paths come from flags or options, never the environment.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import { geist } from "./fonts/geist.ts"
import * as Plain from "./internal/text.ts"
import * as Text from "./Text.ts"

/** A face's glyph ids by code point, from its best Unicode `cmap` subtable (format 12, else format 4). */
const glyphs = (v: DataView, cmap: number): Map<number, number> => {
  const out = new Map<number, number>()
  const subtables = Array.from({ length: v.getUint16(cmap + 2) }, (_, i) => cmap + v.getUint32(cmap + 8 + i * 8))
  const at = subtables.find((o) => v.getUint16(o) === 12) ?? subtables.find((o) => v.getUint16(o) === 4)
  if (at !== undefined && v.getUint16(at) === 12) {
    for (let g = 0, n = v.getUint32(at + 12); g < n; g++) {
      const [start, end, first] = [0, 4, 8].map((k) => v.getUint32(at + 16 + g * 12 + k))
      for (let cp = start ?? 0; cp <= (end ?? -1); cp++) out.set(cp, (first ?? 0) + cp - (start ?? 0))
    }
  } else if (at !== undefined) {
    const segs = v.getUint16(at + 6) / 2
    for (let s = 0; s < segs; s++) {
      const [end, start] = [v.getUint16(at + 14 + s * 2), v.getUint16(at + 16 + segs * 2 + s * 2)]
      const [delta, rangeAt] = [v.getInt16(at + 16 + segs * 4 + s * 2), at + 16 + segs * 6 + s * 2]
      const range = v.getUint16(rangeAt)
      for (let cp = start; cp <= end && cp !== 0xffff; cp++) {
        const g = range === 0 ? cp + delta : v.getUint16(rangeAt + range + (cp - start) * 2)
        if (g !== 0) out.set(cp, (range === 0 ? g : g + delta) & 0xffff)
      }
    }
  }
  return out
}

/** A face's tables from its file, failing with `FontError` when invalid or unreadable. */
const tableOf = (family: string, file: string, bytes: Uint8Array): Effect.Effect<Text.Table, Text.FontError> => {
  const fail = (reason: string) => Effect.fail(new Text.FontError({ family, reason: `${file}: ${reason}` }))
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 12) return fail("the file is too short to be a font")
  const tag = v.getUint32(0)
  if (tag === 0x774f4632 || tag === 0x774f4646) return fail("a WOFF file: give the TrueType or OpenType file")
  const dir = new Map<string, number>()
  for (let i = 0, n = v.getUint16(4); i < n && 28 + i * 16 <= bytes.length; i++) {
    dir.set(String.fromCharCode(...bytes.subarray(12 + i * 16, 16 + i * 16)), v.getUint32(20 + i * 16))
  }
  const [head, hhea, hmtx, cmap] = ["head", "hhea", "hmtx", "cmap"].map((t) => dir.get(t))
  if (head === undefined || hhea === undefined || hmtx === undefined || cmap === undefined) {
    return fail("not a TrueType or OpenType font: no head, hhea, hmtx or cmap table")
  }
  return Effect.try({
    try: () => {
      const [metrics, map] = [v.getUint16(hhea + 34), glyphs(v, cmap)]
      const notdef = v.getUint16(hmtx)
      return {
        unitsPerEm: v.getUint16(head + 18),
        ascent: v.getInt16(hhea + 4),
        descent: v.getInt16(hhea + 6),
        advance: (cp: number) => {
          const g = map.get(cp)
          return g === undefined ? notdef : v.getUint16(hmtx + 4 * Math.min(g, metrics - 1))
        },
        kern: () => 0
      }
    },
    catch: (e) => new Text.FontError({ family, reason: `${file}: its tables do not read: ${String(e)}` })
  })
}

const MIME: Readonly<Record<string, string>> = {
  ttf: "font/ttf",
  otf: "font/otf",
  woff2: "font/woff2",
  woff: "font/woff"
}

const loadFace =
  /*#__PURE__*/ (() =>
    Effect.fn("FontFiles.loadFace")(function*(fs: FileSystem.FileSystem, family: string, file: string) {
      const bytes = yield* Effect.mapError(fs.readFile(file), (e) => new Text.FontError({ family, reason: e.message }))
      const table = yield* tableOf(family, file, bytes)
      const mime = MIME[/\.(\w+)$/.exec(file)?.[1]?.toLowerCase() ?? ""] ?? "font/ttf"
      return { table, src: `data:${mime};base64,${Base64.encode(bytes)}` }
    }))()

/**
 * The `Fonts` service from font files by family; other families are the bundled default face.
 * @stability unstable
 */
export const layer = (
  files: Readonly<Record<string, string>>
): Layer.Layer<Text.Fonts, Text.FontError, FileSystem.FileSystem> =>
  Layer.effect(
    Text.Fonts,
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const faces = new Map<string, { readonly table: Text.Table; readonly src: string }>()
      for (const [family, file] of Object.entries(files)) faces.set(family, yield* loadFace(fs, family, file))
      return Text.Fonts.of({
        table: (font) => Effect.succeed(faces.get(font.family)?.table ?? Plain.builtin),
        inline: (font) => Effect.succeed({ ...font, src: faces.get(font.family)?.src ?? geist.src })
      })
    })
  )
