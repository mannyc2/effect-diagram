/**
 * What `Frames` sets up once before a video's first frame: each picture read once and scaled down once to the most
 * pixels any frame draws it at, each grain's tile drawn once, and the drawing a sprite or a picture goes through (the
 * session's, or one PNG at a time where the rasterizer opens no sessions).
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Effect from "effect/Effect"
import { noiseTile } from "../svg/defs.ts"
import { resolveAll } from "./assets.ts"
import { toDataUrl } from "./dataUrl.ts"
import { sizeOf } from "./imageHeader.ts"
import type { Format, PngError, Rasterizer, Session } from "./rasterizer.ts"
import { pictureAt, reserved } from "./resvg.ts"
import { stored } from "./storedPng.ts"

/** How far past its own size a picture is kept: a quarter, so a frame that draws it a little larger stays sharp. */
const SPARE = 1.25

/** SVG drawn at the frames' scale into bytes a later drawing reads as a picture, with the pictures it names. */
export type Draw = (svg: string, images: ReadonlyMap<string, Uint8Array>) => Effect.Effect<Uint8Array, PngError>

/** Through a session: PNG, stored as it is when the session gives raw pixels (the fastest PNG to read back). */
export const drawIn = (session: Session, format: Format): Draw => (svg, images) =>
  Effect.map(session.render(svg, images), (s) => (format === "rgba" ? stored(s.width, s.height, s.data) : s.data))

/**
 * A picture scaled to `width` by `height` px, in halves first so that each step reads every pixel it drops (a
 * photograph keeps its detail).
 */
const shrink = (
  draw: Draw,
  scale: number,
  bytes: Uint8Array,
  from: Scene.Size,
  to: Scene.Size
): Effect.Effect<Uint8Array, PngError> =>
  Effect.gen(function*() {
    let now = bytes
    let size = from
    while (size.width > 2 * to.width && size.height > 2 * to.height) {
      const half = { width: Math.ceil(size.width / 2), height: Math.ceil(size.height / 2) }
      now = yield* drawn(draw, scale, now, half)
      size = half
    }
    return yield* drawn(draw, scale, now, to)
  })

/** A picture drawn to fill `size` px exactly, at the frames' scale. */
const drawn = (
  draw: Draw,
  scale: number,
  bytes: Uint8Array,
  size: Scene.Size
): Effect.Effect<Uint8Array, PngError> => {
  const w = size.width / scale
  const h = size.height / scale
  return draw(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image href="${
      pictureAt(0)
    }" width="${w}" height="${h}" preserveAspectRatio="none"/></svg>`,
    new Map([[pictureAt(0), bytes]])
  )
}

const entry = (href: string, bytes: Uint8Array): readonly [string, Uint8Array] => [href, bytes]

/**
 * Each picture's bytes under its reserved address: read once, and scaled down once where every frame draws it smaller
 * than it is, `concurrency` at a time. Pictures nothing resolves are left out (they draw as placeholders).
 */
export const picturesFor = (draw: Draw, scale: number, wanted: Scene.Manifest["images"], concurrency: number) =>
  Effect.gen(function*() {
    const found = yield* resolveAll([...wanted.keys()])
    const kept = yield* Effect.forEach(found, ([href, picture]) => {
      const own = sizeOf(picture.bytes)
      const css = wanted.get(href)
      if (own === undefined || css === undefined || !(own.width > 0 && own.height > 0)) {
        return Effect.succeed(entry(href, picture.bytes))
      }
      const k = Math.min(1, Math.max((css.width * scale) / own.width, (css.height * scale) / own.height) * SPARE)
      const to = { width: Math.max(1, Math.ceil(own.width * k)), height: Math.max(1, Math.ceil(own.height * k)) }
      return to.width < own.width && to.height < own.height
        ? Effect.map(shrink(draw, scale, picture.bytes, own, to), (bytes) => entry(href, bytes))
        : Effect.succeed(entry(href, picture.bytes))
    }, { concurrency })
    return reserved(kept)
  })

/** Each grain's tile, drawn once at the frames' scale, as a data URL. */
export const tilesFor = (r: Rasterizer["Service"], grains: Scene.Manifest["grains"], scale: number) =>
  Effect.gen(function*() {
    const tiles = new Map<string, string>()
    for (const [size, seed] of grains) {
      const png = yield* r.rasterize(noiseTile(size, seed), { scale })
      tiles.set(`${size} ${seed}`, toDataUrl("image/png", png))
    }
    return tiles
  })

/** A session over a rasterizer without one: each frame a PNG, one at a time. */
export const oneByOne = (r: Rasterizer["Service"], scale: number): Session => ({
  concurrency: 1,
  render: (svg, images) =>
    Effect.map(r.rasterize(svg, { scale, ...(images !== undefined && { images }) }), (data) => {
      const size = sizeOf(data)
      return { data, width: size?.width ?? 0, height: size?.height ?? 0 }
    })
})

/**
 * The pictures a scene's marks name (`hrefs`, read off the marks, never the SVG), each once, by its reserved address:
 * what a drawing is handed beside its SVG.
 */
export const picturesNamed =
  (named: ReadonlyMap<string, string>, images: ReadonlyMap<string, Uint8Array>) =>
  (hrefs: Iterable<string>): Array<readonly [string, Uint8Array]> => {
    const out: Array<readonly [string, Uint8Array]> = []
    const seen = new Set<string>()
    for (const href of hrefs) {
      const address = named.get(href)
      const bytes = address === undefined ? undefined : images.get(address)
      if (address === undefined || bytes === undefined || seen.has(address)) continue
      seen.add(address)
      out.push([address, bytes])
    }
    return out
  }
