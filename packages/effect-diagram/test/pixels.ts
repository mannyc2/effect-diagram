/** resvg in the test itself: a picture drawn from SVG, and the pixels of a PNG read back by drawing it as a picture. */
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as fs from "node:fs"
import { sizeOf } from "./host.ts"

export const resvg = Effect.promise(async () => {
  const wasm = await import("@resvg/resvg-wasm")
  const file = fs.readFileSync(new URL(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm")))
  await wasm.initWasm(file).catch((e: unknown) => {
    if (!String(e).includes("Already initialized")) throw e
  })
  return wasm
})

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
    return (x: number, y: number) => Array.from(drawn.pixels.slice((y * w + x) * 4, (y * w + x) * 4 + 4)).join(",")
  })
