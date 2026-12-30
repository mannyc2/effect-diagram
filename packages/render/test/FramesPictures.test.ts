/**
 * What `Frames` sets up once for all of a film's frames: each picture read once and scaled down once, to the most any
 * frame draws it at; each face its text names; each grain's tile. Over a rasterizer of the tests' own.
 */
import * as Assets from "@effect-diagram/render/Assets"
import * as Frames from "@effect-diagram/render/Frames"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { crc32 } from "node:zlib"
import { pngOf } from "./pictures.ts"
import { chunksOf, collected, type Drawing, imagesIn, numberIn, over, type Studio, studio, unpacked } from "./studio.ts"
import { read, rect, sceneOf, tagged, text } from "./svgText.ts"

const image = (over: Partial<Omit<Scene.Image, "_tag">> = {}): Scene.Image => ({
  _tag: "Image",
  id: "photo",
  role: "node",
  x: 10,
  y: 5,
  width: 60,
  height: 30,
  href: "asset:photo",
  ...over
})

/** The pictures of the tests' own, by address; `asked` notes each address read. */
const assets = (files: Readonly<Record<string, Uint8Array>>) => {
  const asked: Array<string> = []
  const layer = Layer.succeed(
    Assets.Assets,
    Assets.Assets.of({
      resolve: (href) =>
        Effect.suspend(() => {
          asked.push(href)
          const bytes = files[href]
          return bytes === undefined
            ? Effect.fail(new Assets.AssetError({ href, reason: "not here" }))
            : Effect.succeed({ bytes, mime: "image/png" as const })
        }),
      probe: () => Effect.die("no size is asked for")
    })
  )
  return { asked, layer }
}

/** A film of these scenes, ten a second. */
const film = (scenes: ReadonlyArray<Scene.Scene>): Frames.Seekable =>
  over((scenes.length - 1) * 100, (ms) => scenes[Math.round(ms / 100)] ?? sceneOf([]))

/** Whether a drawing is of a scene, as the SVG writer writes one, and not a picture scaled down. */
const isScene = ({ svg }: Drawing) => read(svg).attributes["class"] === "ed-root"

/** The drawings that scale a picture down, and those of frames. */
const parted = (by: Studio) => ({
  shrinks: Array.filter(by.drawings, (d) => !isScene(d)),
  frames: Array.filter(by.drawings, isScene)
})

/** The size of a drawing in pixels at `scale`. */
const sizeOf = ({ svg }: Drawing, scale: number) => {
  const { height, width } = read(svg).attributes
  return [Number(width) * scale, Number(height) * scale]
}

describe("a picture larger than any frame draws it", () => {
  it.effect("is read once and scaled down once, in halves, to a quarter more than the most it is drawn at", () =>
    Effect.gen(function*() {
      const by = studio()
      const big = pngOf(800, 500)
      const { asked, layer } = assets({ "asset:photo": big })
      // At two pixels a px, 60 by 30 px is 120 by 60; the second frame draws it at 1.5 times that, 180 by 90: 0.225 of
      // its width, 0.18 of its height. A quarter more than the larger is 0.28125: 225 by 140.625, whole 225 by 141.
      const scenes = [
        sceneOf([image()]),
        sceneOf([image({ transform: [1.5, 0, 0, 1.5, 0, 0] })]),
        sceneOf([image({ x: 12 })])
      ]
      yield* collected(Frames.stream(film(scenes), { fps: 10, scale: 2, reuse: "none" }), by).pipe(
        Effect.provide(layer)
      )
      expect(asked).toEqual(["asset:photo"])
      const { frames, shrinks } = parted(by)
      expect(Array.map(shrinks, (d) => sizeOf(d, 2))).toEqual([[400, 250], [225, 141]])
      // Each draws the one before to fill it, the first the picture as it was read.
      for (const [i, d] of shrinks.entries()) {
        const [drawn] = imagesIn(d.svg)
        const { height, width } = read(d.svg).attributes
        expect(drawn?.attributes).toMatchObject({ width, height, preserveAspectRatio: "none" })
        const handed = d.images?.get(drawn?.attributes["href"] ?? "") ?? new Uint8Array()
        if (i === 0) expect(handed).toBe(big)
        else expect(numberIn(unpacked(handed).rgba)).toBe(i)
      }
      // Every frame names it by an address and is handed the last of them.
      expect(frames).toHaveLength(3)
      for (const d of frames) {
        const href = imagesIn(d.svg)[0]?.attributes["href"] ?? ""
        expect(href).toMatch(/^https:\/\/effect-diagram\.invalid\//)
        const handed = unpacked(d.images?.get(href) ?? new Uint8Array())
        expect([handed.width, handed.height, numberIn(handed.rgba)]).toEqual([225, 141, 2])
      }
    }))

  // Drawn at 40 by 20 px, a pixel each: kept at a quarter more, 50 by 25. It is halved while it is over twice that.
  const halved: ReadonlyArray<readonly [number, number, ReadonlyArray<ReadonlyArray<number>>]> = [
    [100, 50, [[50, 25]]],
    [104, 52, [[52, 26], [50, 25]]],
    [200, 100, [[100, 50], [50, 25]]],
    [202, 101, [[101, 51], [51, 26], [50, 25]]]
  ]
  it.effect.each(halved)(
    "is halved while it is over twice as large: %d by %d",
    ([width, height, sizes]) =>
      Effect.gen(function*() {
        const by = studio()
        yield* collected(Frames.stream(film([sceneOf([image({ width: 40, height: 20 })])]), { reuse: "none" }), by)
          .pipe(
            Effect.provide(assets({ "asset:photo": pngOf(width, height) }).layer)
          )
        expect(Array.map(parted(by).shrinks, (d) => sizeOf(d, 1))).toEqual(sizes)
      })
  )

  it.effect("is handed over as the session draws it when it draws PNG", () =>
    Effect.gen(function*() {
      const by = studio()
      const options = { format: "png", reuse: "none" } as const
      yield* collected(Frames.stream(film([sceneOf([image()])]), options), by).pipe(
        Effect.provide(assets({ "asset:photo": pngOf(120, 60) }).layer)
      )
      const { frames, shrinks } = parted(by)
      // 60 by 30 and a quarter more.
      expect(Array.map(shrinks, (d) => sizeOf(d, 1))).toEqual([[75, 38]])
      const [bytes] = frames[0]?.images?.values() ?? []
      expect(bytes).toHaveLength(37)
      expect(Option.getOrNull(Assets.sizeOf(bytes ?? new Uint8Array()))).toEqual({ width: 75, height: 38 })
    }))
})

describe("a picture handed over as it was read", () => {
  const cases: ReadonlyArray<readonly [string, Uint8Array, Partial<Scene.Image>]> = [
    ["is no larger than it is drawn", pngOf(60, 30), {}],
    ["is larger by less than the quarter to spare", pngOf(74, 37), {}],
    ["is much wider than its box, and no higher", pngOf(900, 30), {}],
    ["is much higher than its box, and no wider", pngOf(60, 900), {}],
    ["has no size to read", new Uint8Array([1, 2, 3]), {}]
  ]
  it.effect.each(cases)("%s", ([, bytes, over]) =>
    Effect.gen(function*() {
      const by = studio()
      yield* collected(Frames.stream(film([sceneOf([image(over)])]), { reuse: "none" }), by).pipe(
        Effect.provide(assets({ "asset:photo": bytes }).layer)
      )
      const { frames, shrinks } = parted(by)
      expect(shrinks).toEqual([])
      expect([...(frames[0]?.images?.values() ?? [])][0]).toBe(bytes)
    }))
})

it.effect("each frame is handed the pictures it names, by address, and no other", () =>
  Effect.gen(function*() {
    const by = studio()
    const cat = pngOf(31, 17)
    const dog = pngOf(8, 40)
    const { layer } = assets({ cat, dog })
    const one = (href: string, id: string) => image({ id, href })
    const scenes = [
      sceneOf([one("cat", "a"), one("gone", "b"), one("cat", "c")]),
      sceneOf([one("dog", "a")]),
      sceneOf([rect()])
    ]
    yield* collected(Frames.stream(film(scenes), { fps: 10, reuse: "none" }), by).pipe(Effect.provide(layer))
    const handed = Array.map(by.drawings, (d) =>
      Array.map(imagesIn(d.svg), (i) => d.images?.get(i.attributes["href"] ?? "")))
    // What nothing finds is no picture at all.
    expect(handed).toEqual([[cat, cat], [dog], []])
    expect(Array.map(by.drawings, (d) =>
      d.images?.size)).toEqual([1, 1, undefined])
  }))

it.effect("pictures inside the scene need no Assets", () =>
  Effect.gen(function*() {
    const by = studio()
    const bytes = pngOf(31, 17)
    const href = `data:image/png;base64,${Base64.encode(bytes)}`
    yield* collected(Frames.stream(film([sceneOf([image({ href })])]), { reuse: "none" }), by)
    expect([...(by.drawings[0]?.images?.values() ?? [])]).toEqual([bytes])
    expect(by.drawings[0]?.svg).not.toContain("data:image")
  }))

it.effect("the session is given each face the film's text names, once, and no frame carries one", () =>
  Effect.gen(function*() {
    const by = studio()
    const inlined: Array<string> = []
    const fonts = Layer.succeed(
      Text.Fonts,
      Text.Fonts.of({
        table: () => Effect.succeed(Text.builtin),
        inline: (font) =>
          Effect.sync(() => {
            inlined.push(`${font.family} ${font.weight}`)
            // "AAEAAA==" is the four bytes a TrueType file starts with; resvg reads no WOFF2.
            return font.weight === 700
              ? { ...font, src: "data:font/woff2;base64,d09GMg==" }
              : { ...font, src: "data:font/ttf;base64,AAEAAA==" }
          })
      })
    )
    const said = (weight: number, x: number) => sceneOf([text({ x, font: { family: "Inter", size: 10, weight } })])
    const frames = Frames.stream(film([said(400, 1), said(700, 2), said(400, 3)]), { fps: 10 })
    yield* Stream.runDrain(frames).pipe(Effect.provide([by.layer, fonts]))
    expect(inlined).toEqual(["Inter 400", "Inter 700"])
    expect(by.sessions[0]?.options.fonts).toEqual([new Uint8Array([0, 1, 0, 0])])
    expect(Array.some(by.drawings, (d) => String.includes(d.svg, "@font-face"))).toBe(false)
  }))

it.effect("a rasterizer that opens no sessions is given the film's faces with every frame", () =>
  Effect.gen(function*() {
    const by = studio({ sessions: false })
    const fonts = Layer.succeed(
      Text.Fonts,
      Text.Fonts.of({
        table: () => Effect.succeed(Text.builtin),
        inline: (font) => Effect.succeed({ ...font, src: "data:font/ttf;base64,AAEAAA==" })
      })
    )
    const said = (x: number) => sceneOf([text({ x, font: { family: "Inter", size: 10, weight: 400 } })])
    const frames = Frames.stream(film([said(1), said(2)]), { fps: 10, format: "png" })
    yield* Stream.runDrain(frames).pipe(Effect.provide([by.layer, fonts]))
    const face = new Uint8Array([0, 1, 0, 0])
    expect(Array.map(by.rasterized, (r) => r.options.fonts)).toEqual([[face], [face]])
  }))

it.effect("each grain's tile is drawn once, at the frames' scale, and every frame repeats it", () =>
  Effect.gen(function*() {
    const by = studio()
    const grain = (size: number, seed: number): Scene.EffectDef => ({ _tag: "Grain", amount: 0.4, size, seed })
    const grainy = (x: number) =>
      sceneOf([
        rect({ id: "a", x, paint: { fill: "ink", effect: "fine" } }),
        rect({ id: "b", x, paint: { fill: "ink", effect: "coarse" } }),
        rect({ id: "c", x, paint: { fill: "ink", effect: "fine" } })
      ], { defs: { effects: { fine: grain(1, 3), coarse: grain(5, 2) } } })
    yield* collected(Frames.stream(film([grainy(1), grainy(2)]), { fps: 10, scale: 1.5, reuse: "none" }), by)
    // The noise of size 1 is of 0.65 a px, that of size 5 of 0.13.
    const noise = Array.map(by.rasterized, ({ options, svg }) => {
      const [n] = tagged(read(svg), "feTurbulence")
      return [n?.attributes["baseFrequency"], n?.attributes["seed"], n?.attributes["stitchTiles"], options.scale]
    })
    expect(noise).toEqual([["0.65", "3", "stitch", 1.5], ["0.13", "2", "stitch", 1.5]])
    expect(by.calls.slice(0, 3)).toEqual(["rasterize", "rasterize", "open"])
    for (const { svg } of by.drawings) {
      expect(tagged(read(svg), "feTurbulence")).toEqual([])
      const tiles = Array.map(imagesIn(svg), (n) => String.slice(n.attributes["href"] ?? "", 0, 22))
      expect(new Set(tiles)).toEqual(new Set(["data:image/png;base64,"]))
    }
  }))

describe("the picture a session's raw pixels are kept as", () => {
  // The last fills one of deflate's blocks to its last byte: 255 rows of 64 pixels and a byte more, 65,535 in all.
  it.effect.each([[60, 30, 1], [201, 100, 2], [64, 255, 1]] as const)(
    "is a PNG of the same %d by %d pixels, not compressed",
    ([width, height, blocks]) =>
      Effect.gen(function*() {
        // No two rows and no two channels alike.
        const pixels = (i: number) => (i * 37 + (i >> 8) * 11) % 256
        const by = studio({ pixels })
        const shown = sceneOf([image({ width: width / 1.25, height: height / 1.25 })])
        yield* collected(Frames.stream(film([shown]), { reuse: "none" }), by).pipe(
          Effect.provide(assets({ "asset:photo": pngOf(width * 2, height * 2) }).layer)
        )
        const [png = new Uint8Array()] = parted(by).frames[0]?.images?.values() ?? []
        expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
        const chunks = chunksOf(png)
        expect(Array.map(chunks, (c) => c.type)).toEqual(["IHDR", "IDAT", "IEND"])
        for (const c of chunks) expect(c.crc, c.type).toBe(crc32(c.of))
        // Eight bits, RGBA, deflated, no filter, not interlaced.
        expect([...(chunks[0]?.data.subarray(8) ?? [])]).toEqual([8, 6, 0, 0, 0])
        const raw = (width * 4 + 1) * height
        // zlib's two bytes, five for each block, and the checksum's four.
        expect(chunks[1]?.data.length).toBe(2 + 5 * blocks + raw + 4)
        const read = unpacked(png)
        expect([read.width, read.height, read.size]).toEqual([width, height, raw])
        expect(read.filters).toEqual(Array.makeBy(height, () => 0))
        expect(numberIn(read.rgba)).toBe(1)
        expect(read.rgba.subarray(4)).toEqual(
          Uint8Array.from({ length: width * height * 4 - 4 }, (_, i) => pixels(i + 4))
        )
      })
  )
})
