/**
 * `plugins.copy`: Control or Command with C on the board puts its picture on the clipboard as a PNG the page makes,
 * and the live region says whether it was copied (feature 65).
 */
import type * as Png from "@effect-diagram/render/Png"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { copied, isDark } from "../copy.ts"
import type { BoardPlugin } from "../definition.ts"

/**
 * Copy as an image: Control or Command with C on the board puts its picture on the clipboard as the PNG `png` makes,
 * such as `Png.write` with the page's `Rasterizer` and `Text.Fonts` provided, at the screen's scale and in the board's
 * scheme; the live region says whether it was copied. A page that never copies loads no rasterizer.
 * @stability experimental
 */
export const copy = <M>(
  png: (scene: Scene.Scene, options: Png.WriteOptions) => Effect.Effect<Uint8Array, Png.PngError | Text.FontError>
): BoardPlugin<M> => ({
  id: "copy",
  chord: (key, adapter, scheme) =>
    key !== "c" ? undefined : Effect.suspend(() => {
      const options: Png.WriteOptions = {
        scale: globalThis.devicePixelRatio || 2,
        scheme: isDark(scheme) ? "dark" : "light",
        look: SubscriptionRef.getUnsafe(adapter.state).look
      }
      return copied(() => png(adapter.onScreen(), options))
    })
})
