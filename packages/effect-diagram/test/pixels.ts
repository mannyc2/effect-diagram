/** resvg in the test itself: a picture drawn from SVG, and the pixels of a PNG read back by drawing it as a picture. */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as FileSystem from "effect/FileSystem"
import * as Url from "effect/http/Url"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { files, sizeOf } from "./host.ts"

/** resvg's WASM refusing to start, in its own words. */
class WasmStart extends Schema.TaggedError<WasmStart, { readonly brand: unique symbol }>()("WasmStart", {
  message: Schema.String
}) {}

/** resvg's WASM build, its WASM read from the platform's files; a second start is no failure. */
export const resvg = Effect.gen(function*() {
  const wasm = yield* Effect.promise(() => import("@resvg/resvg-wasm"))
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const wasmFile = yield* Effect.fromResult(Url.fromString(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm")))
  const file = yield* fs.readFile(yield* path.fromFileUrl(wasmFile))
  yield* Effect.tryPromise({
    try: () => wasm.initWasm(file),
    catch: (e) => new WasmStart({ message: globalThis.String(e) })
  }).pipe(Effect.catchIf((e) => String.includes(e.message, "Already initialized"), () => Effect.void))
  return wasm
}).pipe(Effect.orDie, Effect.provide(Layer.merge(files, Path.layer)))

/** An SVG drawn by resvg at its own size, as a PNG. */
export const drawn = (svg: string) => Effect.map(resvg, (r) => new r.Resvg(svg).render().asPng())

/** A PNG's pixel at x, y as "r,g,b,a". */
export const pixels = (png: Uint8Array) =>
  Effect.map(resvg, (r) => {
    const [w, h] = sizeOf(png)
    const drawn = new r.Resvg(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image width="${w}" height="${h}" href="data:image/png;base64,${
        Base64.encode(png)
      }"/></svg>`
    ).render()
    return (x: number, y: number) => {
      const at = (y * w + x) * 4
      return Array.join(Array.map(Array.fromIterable(drawn.pixels.slice(at, at + 4)), (b) => `${b}`), ",")
    }
  })
