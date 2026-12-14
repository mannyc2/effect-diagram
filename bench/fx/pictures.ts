/**
 * The pictures compare.ts sets beside Chrome's, drawn without a browser: resvg's through `Png.write`, a video's first
 * frame through `Frames`, the live view's HTML through `DiagramView`; and any PNG's pixels read back by resvg.
 */
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Str from "effect/String"
import { Html, HtmlServer } from "effect/ui/html"
import * as Frames from "../../packages/effect-diagram/src/Frames.ts"
import * as Png from "../../packages/effect-diagram/src/Png.ts"
import type * as Scene from "../../packages/effect-diagram/src/Scene.ts"
import * as Text from "../../packages/effect-diagram/src/Text.ts"
import { DiagramView } from "../../packages/effect-diagram/src/ui/BoardView.ts"
import { ROOT } from "../lib/workspace.ts"
import { H, W } from "./cases.ts"

/** resvg through WASM and the built-in fonts, for `Png.write` and `Frames`. */
export const layer = Layer.merge(Png.layerWasm, Text.layerFontsBuiltin)

/** resvg's picture of the scene, as `Png.write` draws it at scale 1. */
export const png = Effect.fn("bench/fx/png")(function*(scene: Scene.Scene, scheme: "light" | "dark") {
  return yield* Png.write(scene, { scale: 1, scheme })
})

/** The scene as a video's first frame: held for two frames, so that a layer rests and is pasted from its sprite. */
export const frame = Effect.fn("bench/fx/frame")(function*(scene: Scene.Scene, scheme: "light" | "dark") {
  const first = yield* Stream.runHead(Frames.stream({ durationMs: 40, sample: () => scene }, { scheme, format: "png" }))
  return Option.match(first, { onNone: () => new Uint8Array(), onSome: (still) => still.data })
})

/** The live view's HTML: `DiagramView` rendered on the server, its defs inline. */
export const view = Effect.fn("bench/fx/view")(function*(scene: Scene.Scene, scheme: "light" | "dark") {
  const page = Html.component({ name: "Page", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => DiagramView(h, scene, { scheme })
  })
  return (yield* HtmlServer.renderToHtml(page, {}, { budget: 0 })).html
})

/** resvg could not load or start. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
export class ResvgFailed extends Schema.TaggedError<ResvgFailed>()("ResvgFailed", { error: Schema.String }) {
  override get message(): string {
    return this.error
  }
}

/** A W by H PNG's RGBA pixels, read back by resvg drawing it as a picture; resvg started once for them. */
export const pixels = Effect.fn("bench/fx/pixels")(function*() {
  const [fs, path] = [yield* FileSystem.FileSystem, yield* Path.Path]
  const failed = (error: unknown) => new ResvgFailed({ error: globalThis.String(error) })
  const wasm = yield* Effect.tryPromise({ try: () => import("@resvg/resvg-wasm"), catch: failed })
  const module = yield* fs.readFile(path.join(ROOT, "node_modules/@resvg/resvg-wasm/index_bg.wasm"))
  yield* Effect.tryPromise({ try: () => wasm.initWasm(module), catch: failed }).pipe(
    Effect.catchIf((e) => Str.includes(e.error, "Already initialized"), () => Effect.void)
  )
  return (picture: Uint8Array): Uint8Array =>
    new wasm.Resvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><image width="${W}" height="${H}" `
        + `image-rendering="optimizeSpeed" href="data:image/png;base64,${Base64.encode(picture)}"/></svg>`
    ).render().pixels
})

/** The mean difference of a colour channel, and the share of pixels apart by more than 24 in one. */
export const apart = (a: Uint8Array, b: Uint8Array) => {
  let [sum, far] = [0, 0]
  for (let i = 0; i < a.length; i += 4) {
    let most = 0
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(a[i + c]! - b[i + c]!)
      sum += d
      most = Math.max(most, d)
    }
    if (most > 24) far++
  }
  const pixels = a.length / 4
  return { mean: sum / (pixels * 3), far: far / pixels }
}

export type Apart = ReturnType<typeof apart>
