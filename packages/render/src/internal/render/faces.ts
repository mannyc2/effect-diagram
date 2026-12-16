/**
 * The faces a rasterizer is handed beside the SVG: each face the scene's text names, inlined once through
 * `Text.Fonts`, kept where resvg reads it (TrueType, OpenType). `Png.write` and `Frames` hand them over as bytes, so
 * the SVG they write embeds none.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Result from "effect/Result"
import * as String from "effect/String"

/** A face's key: its family, weight and style. */
export const fontKey = (font: Text.Font): string => `${font.family}\n${font.weight ?? 400}\n${font.style ?? "normal"}`

/** Each face a scene's text names, once, into `into`. */
export const fontsInto = (into: Map<string, Text.Font>, scene: Scene.Scene): void => {
  for (const m of scene.marks) if (m._tag === "Text") into.set(fontKey(m.font), m.font)
}

const DATA_FONT = /^data:font\/(?:ttf|otf|sfnt);base64,/

/** The faces' files resvg reads (TrueType, OpenType), each inlined once through `Text.Fonts`. */
export const facesOf = (
  fonts: Iterable<Text.Font>
): Effect.Effect<ReadonlyArray<Uint8Array>, Text.FontError, Text.Fonts> =>
  Effect.gen(function*() {
    const service = yield* Text.Fonts
    const seen = new Set<string>()
    const out: Array<Uint8Array> = []
    for (const font of fonts) {
      const src = (yield* service.inline(font)).src
      if (src === undefined || seen.has(src) || !DATA_FONT.test(src)) continue
      seen.add(src)
      const bytes = Base64.decode(String.replace(src, DATA_FONT, ""))
      if (Result.isSuccess(bytes)) out.push(bytes.success)
    }
    return out
  })

/** FNV-1a over every byte of some faces: the key their files are kept under. */
const digestOf = (fonts: ReadonlyArray<Uint8Array>): string => {
  let h = 0x811c9dc5
  // pattern-exception: PAT-04 — a hash over a face's every byte (no Effect form: typed-array math)
  for (const bytes of fonts) {
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ (bytes[i] ?? 0), 0x01000193)
    h = Math.imul(h ^ bytes.length, 0x01000193)
  }
  return `${fonts.length}:${(h >>> 0).toString(36)}`
}

/** Whether two lists of faces hold the same bytes, face by face. */
const sameBytes = (a: ReadonlyArray<Uint8Array>, b: ReadonlyArray<Uint8Array>): boolean => {
  if (a.length !== b.length) return false
  // pattern-exception: PAT-04 — a comparison over a face's every byte (no Effect form: typed-array math)
  for (let k = 0; k < a.length; k++) {
    const [x, y] = [a[k], b[k]]
    if (x === y) continue
    if (x === undefined || y === undefined || x.length !== y.length) return false
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
  }
  return true
}

/**
 * Some faces, equal to others by their bytes: the key `layerNative` keeps their files under. The digest is only the
 * hash: two sets whose digests collide are told apart by their bytes.
 */
export class FontSet implements Equal.Equal {
  readonly fonts: ReadonlyArray<Uint8Array>
  readonly digest: string
  constructor(fonts: ReadonlyArray<Uint8Array>) {
    this.fonts = fonts
    this.digest = digestOf(fonts)
  }
  [Equal.symbol](that: Equal.Equal): boolean {
    return that instanceof FontSet && that.digest === this.digest && sameBytes(this.fonts, that.fonts)
  }
  [Hash.symbol](): number {
    return Hash.string(this.digest)
  }
}
