/**
 * Where a grain's tile is laid: on a grid for a page, so the noise stays where it is as what it falls on moves; and for
 * a rasterizer, which repeats a tile from the pixel its region starts in, as far into the tile as the pixels that were
 * cut off the region would have gone. `Frames` hands the rasterizer such tiles; the one here only keeps what it is given.
 */
import * as Frames from "@effect-diagram/render/Frames"
import * as Png from "@effect-diagram/render/Png"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { pngOf } from "./pictures.ts"
import type { Node } from "./svgText.ts"
import { inside, named, read, rect, sceneOf, tagged, written } from "./svgText.ts"

/** A tile is 256 px square. */
const SIDE = 256

const defs = { effects: { grain: { _tag: "Grain", amount: 0.3, size: 2, seed: 7 } } } as const
const grainy = (over: Partial<Omit<Scene.Rect, "_tag">>) =>
  sceneOf([rect({ paint: { fill: "ink", effect: "grain" }, ...over })], { defs })

/** Where the one grain of a drawing is laid, and the maps its tile is drawn through there: none where it is as it is. */
const laidIn = (root: Node) => {
  const numbers = (n: Node | undefined) => Array.map(["x", "y", "width", "height"], (k) => Number(n?.attributes[k]))
  const [filter] = tagged(root, "filter")
  const [image] = tagged(root, "feImage")
  const tile = image && named(root, image, "href")
  const maps = tile?.name === "g"
    ? Array.map(
      inside(tile),
      (use) => Array.map([...String.matchAll(use.attributes["transform"] ?? "", /-?[\d.]+/g)], ([n]) => Number(n))
    )
    : []
  return { region: numbers(filter), laid: numbers(image), tile: tile?.name, maps }
}

/** What a rasterizer is handed for a film of one frame, each px of it `scale` device pixels: each text in turn. */
const filmed = (scene: Scene.Scene, scale: number) =>
  Effect.gen(function*() {
    const seen: Array<string> = []
    const rasterizer = Png.Rasterizer.of({
      rasterize: (svg) => Effect.sync(() => (seen.push(svg), pngOf(200 * scale, 120 * scale)))
    })
    yield* Stream.runDrain(
      Frames.stream({ durationMs: 0, sample: () => scene }, { reuse: "none", scale, format: "png" })
    ).pipe(
      Effect.provideService(Png.Rasterizer, rasterizer),
      Effect.provide(Text.layerFontsBuiltin)
    )
    return seen
  })

/** The grain of a film's only frame. */
const frameOf = (scene: Scene.Scene, scale = 1) =>
  Effect.map(filmed(scene, scale), (seen) => laidIn(read(seen.at(-1) ?? "")))

describe("a grain's tile on a page", () => {
  it("is laid on a grid of tiles, at or before the corner it covers", () => {
    const at = (x: number, y: number) =>
      laidIn(
        written(grainy({ x, y, transform: [1, 0, 0, 1, 0, 0] }), { noise: () => "data:image/png;base64,iVBORw0KGgo=" })
      ).laid
    // The grain covers the box and a px around it.
    expect(at(300, -20)).toEqual([256, -256, SIDE, SIDE])
    expect(at(257, 513)).toEqual([256, 512, SIDE, SIDE])
    expect(at(256, 512)).toEqual([0, 256, SIDE, SIDE])
  })
})

describe("a grain's tile in a film", () => {
  it.effect("is drawn once, as fine as the frames, from noise whose edges meet", () =>
    Effect.gen(function*() {
      const [tile, frame, ...more] = yield* filmed(grainy({}), 2)
      const root = read(tile ?? "")
      expect([root.attributes["width"], root.attributes["height"]]).toEqual([`${SIDE}`, `${SIDE}`])
      // 0.65 of a speck a px at size 1, half of it at size 2.
      expect(tagged(root, "feTurbulence")[0]?.attributes).toMatchObject({
        baseFrequency: "0.325",
        seed: "7",
        stitchTiles: "stitch"
      })
      expect([tagged(read(frame ?? ""), "feTurbulence"), more]).toEqual([[], []])
    }))

  it.effect("is laid as it is at the corner of what it covers, where all of that shows", () =>
    Effect.gen(function*() {
      const { laid, maps, region, tile } = yield* frameOf(grainy({}))
      // The box from (11, 23) and a px around it, from the middle of the pixel it starts in.
      expect([region.slice(0, 2), laid.slice(0, 2), tile, maps]).toEqual([[10.5, 22.5], [10.5, 22.5], "image", []])
      // It ends in the middle of its last pixel, which the rasterizer counts as whole.
      expect([Math.ceil(laid[2] ?? 0), Math.ceil(laid[3] ?? 0)]).toEqual([SIDE, SIDE])
    }))

  const scales: ReadonlyArray<readonly [string, number, Scene.Matrix | undefined]> = [
    ["a px a pixel", 1, undefined],
    ["a px two pixels", 2, undefined],
    ["a px a pixel, through a camera that doubles it", 1, [2, 0, 0, 2, 0, 0]]
  ]
  for (const [what, scale, camera] of scales) {
    it.effect(`starts as far into itself as what was cut off would have taken it: ${what}`, () =>
      Effect.gen(function*() {
        const scene = { ...grainy({ x: -1000, y: -700, width: 3000, height: 2000 }), camera }
        const { laid, maps, region } = yield* frameOf(scene, scale)
        const pixels = scale * (camera?.[0] ?? 1)
        const every = SIDE * pixels
        expect(laid.slice(0, 2)).toEqual(region.slice(0, 2))
        // All of it starts a px before the box; what is left starts near the canvas. How many pixels lie between them,
        // over a tile's: what is left over is how far into the tile it starts, and the next one starts where that ends.
        const starts = (whole: number, left: number) => {
          const into = (Math.floor(left * pixels) - whole * pixels) % every
          return [-into / pixels, (every - into) / pixels]
        }
        const xs = starts(-1001, laid[0] ?? 0)
        const ys = starts(-701, laid[1] ?? 0)
        expect([Math.abs(laid[0] ?? 99) < 10, Math.abs(laid[1] ?? 99) < 10]).toEqual([true, true])
        const wanted = Array.flatMap(ys, (y) => Array.map(xs, (x) => [1, 0, 0, 1, x, y]))
        const byPlace = Array.sort(Order.Array(Order.Number))
        expect(byPlace(maps)).toEqual(byPlace(wanted))
      }))
  }

  it.effect("is laid smaller where its map turns, for the box around it to be no larger than the tile", () =>
    Effect.gen(function*() {
      const { laid } = yield* frameOf({
        ...grainy({ x: 40, y: 0 }),
        groups: undefined,
        camera: [0.6, 0.8, -0.8, 0.6, 60, 0]
      })
      const [, , side = 0] = laid
      // The box around a square turned so is 0.6 + 0.8 of its side.
      const around = side * 1.4
      expect([around > SIDE - 1, around <= SIDE]).toEqual([true, true])
    }))
})
