/**
 * The faces a rasterizer is handed beside the SVG: each face the scene's text names, inlined once through
 * `Text.Fonts`, kept where resvg reads it (TrueType, OpenType). `Png.write` and `Frames` hand them over as bytes, so
 * the SVG they write embeds none.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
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
