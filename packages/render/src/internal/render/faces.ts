/**
 * The faces a rasterizer is handed beside the SVG: each face the scene's text names, inlined once through
 * `Text.Fonts`, kept where resvg reads it (TrueType, OpenType). `Png.write` and `Frames` hand them over as bytes, so
 * the SVG they write embeds none.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import { resvgFace } from "./dataUrl.ts"

/** A face's key: its family, weight and style. */
export const fontKey = (font: Text.Font): string => `${font.family}\n${font.weight ?? 400}\n${font.style ?? "normal"}`

/** Each face a scene's text names, once, into `into`. */
export const fontsInto = (into: Map<string, Text.Font>, scene: Scene.Scene): void => {
  for (const m of scene.marks) if (Scene.isText(m)) into.set(fontKey(m.font), m.font)
}

/** The faces' files resvg reads (TrueType, OpenType), each inlined once through `Text.Fonts`. */
export const facesOf = (
  fonts: Iterable<Text.Font>
): Effect.Effect<ReadonlyArray<Uint8Array>, Text.FontError, Text.Fonts> =>
  Effect.gen(function*() {
    const service = yield* Text.Fonts
    const seen = new Set<string>()
    const out: globalThis.Array<Uint8Array> = []
    for (const font of fonts) {
      const src = (yield* service.inline(font)).src
      if (src === undefined || seen.has(src)) continue
      seen.add(src)
      const bytes = resvgFace(src)
      if (bytes !== undefined) out.push(bytes)
    }
    return out
  })

/**
 * Some faces, equal to others by their bytes: the key `layerNative` keeps their files under. Hashed by their lengths
 * alone, enough to tell apart the few sets a layer keeps: only a set as long is read byte by byte, and one of the very
 * same arrays not at all, so bytes changed in place are not seen (`RasterizeOptions.fonts`).
 */
export class FontSet implements Equal.Equal {
  readonly fonts: ReadonlyArray<Uint8Array>
  constructor(fonts: ReadonlyArray<Uint8Array>) {
    this.fonts = fonts
  }
  [Equal.symbol](that: Equal.Equal): boolean {
    return that instanceof FontSet && Equal.equals(this.fonts, that.fonts)
  }
  [Hash.symbol](): number {
    return Hash.array(Array.map(this.fonts, (bytes) => bytes.length))
  }
}
