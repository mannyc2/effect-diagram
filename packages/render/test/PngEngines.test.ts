/**
 * resvg itself behind `Png`'s layers, on drawings of a few pixels: when its files are read, the pixels and pictures its
 * sessions give, how large a PNG may be, and which faces it reads.
 */
import * as Assets from "@effect-diagram/render/Assets"
import * as Png from "@effect-diagram/render/Png"
import { describe, expect, it, layer } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { broken, packageFiles } from "./packageFiles.ts"

const svgOf = (width: number, height: number, inside: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${inside}</svg>`

/** Three pixels by two: the left one of `fill`, half seen; the rest clear. */
const half = (fill: string) => svgOf(3, 2, `<rect width="1" height="2" fill="${fill}" fill-opacity="0.5"/>`)

const sizeOf = (png: Uint8Array) => Option.getOrNull(Assets.sizeOf(png))

const open = (options: Png.SessionOptions) =>
  Effect.flatMap(
    Png.Rasterizer,
    (r) => r.session === undefined ? Effect.die("this engine opens no sessions") : r.session(options)
  )

/** The name of a file, whatever folder it is in. */
const nameOf = (file: string) => String.split(file, "/").at(-1)

const real = packageFiles()
layer(Png.layerWasm.pipe(Layer.provide(real.layer)))("resvg in WASM", (it) => {
  it.effect("draws a PNG of the SVG's size at the scale", () =>
    Effect.gen(function*() {
      const r = yield* Png.Rasterizer
      expect(r.engine).toBe("resvg-wasm")
      expect(sizeOf(yield* r.rasterize(half("#c86432"), { scale: 4 }))).toEqual({ width: 12, height: 8 })
    }))

  it.effect.each(
    [
      [5000, 10, 2, 8000, 16],
      [10, 5000, 2, 16, 8000],
      [4000, 10, 2, 8000, 20],
      [40, 1, 300, 8000, 200]
    ] as const
  )(
    "keeps the longer side within 8,000 px: %d by %d at %d is %d by %d",
    ([width, height, scale, w, h]) =>
      Effect.gen(function*() {
        const r = yield* Png.Rasterizer
        expect(sizeOf(yield* r.rasterize(svgOf(width, height, ""), { scale }))).toEqual({ width: w, height: h })
      })
  )

  it.effect("draws a session's raw frames with straight alpha, one at a time", () =>
    Effect.scoped(Effect.gen(function*() {
      const session = yield* open({ scale: 1, format: "rgba" })
      expect(session.concurrency).toBe(1)
      const frame = yield* session.render(half("#c86432"))
      expect([frame.width, frame.height, frame.data.length, frame.filled]).toEqual([3, 2, 24, false])
      // Half of 200, 100 and 50 is kept as 100, 50 and 25 of 128: divided by the alpha it is what it was, to a level.
      for (const [i, v] of [200, 100, 50, 128].entries()) {
        expect(Math.abs((frame.data[i] ?? 0) - v), `channel ${i}`).toBeLessThanOrEqual(1)
      }
      expect([...frame.data.subarray(4, 12)]).toEqual(Array.makeBy(8, () => 0))
      // The next row's first pixel is as the first row's.
      expect(frame.data.subarray(12)).toEqual(frame.data.subarray(0, 12))
      const white = yield* session.render(half("#fff"))
      expect([...white.data.subarray(0, 3)]).toEqual([255, 255, 255])
    })))

  it.effect("draws into a buffer of a frame's size, all of it, and leaves one of another size", () =>
    Effect.scoped(Effect.gen(function*() {
      const session = yield* open({ scale: 1, format: "rgba" })
      const own = yield* session.render(half("#c86432"))
      const target = new Uint8Array(24).fill(9)
      const filled = yield* session.render(half("#c86432"), undefined, target)
      expect(filled.data).toBe(target)
      expect(filled.filled).toBe(true)
      expect(filled.data).toEqual(own.data)
      const larger = new Uint8Array(28).fill(9)
      const other = yield* session.render(half("#c86432"), undefined, larger)
      expect(other.filled).toBe(false)
      expect(other.data).toEqual(own.data)
      expect(larger).toEqual(new Uint8Array(28).fill(9))
    })))

  it.effect("draws a session's PNG frames, their size in pixels beside them", () =>
    Effect.scoped(Effect.gen(function*() {
      const session = yield* open({ scale: 3, format: "png" })
      const frame = yield* session.render(half("#c86432"))
      expect([frame.width, frame.height]).toEqual([9, 6])
      expect(sizeOf(frame.data)).toEqual({ width: 9, height: 6 })
    })))

  it.effect("draws the pictures of the session in each frame, and a frame's own in that frame alone", () =>
    Effect.scoped(Effect.gen(function*() {
      const r = yield* Png.Rasterizer
      const full = (fill: string) =>
        r.rasterize(svgOf(3, 2, `<rect width="3" height="2" fill="${fill}"/>`), { scale: 1 })
      const at = (n: number) => `https://pictures.invalid/${n}`
      const shows = (n: number) => svgOf(3, 2, `<image href="${at(n)}" width="3" height="2"/>`)
      const session = yield* open({ scale: 1, format: "rgba", images: new Map([[at(0), yield* full("#f00")]]) })
      const first = (frame: Png.Raster) => [...frame.data.subarray(0, 4)]
      const blue = new Map([[at(1), yield* full("#00f")]])
      expect(first(yield* session.render(shows(0)))).toEqual([255, 0, 0, 255])
      expect(first(yield* session.render(shows(0), blue))).toEqual([255, 0, 0, 255])
      expect(first(yield* session.render(shows(1), blue))).toEqual([0, 0, 255, 255])
      expect(first(yield* session.render(shows(1)))).toEqual([0, 0, 0, 0])
      // A PNG drawn alone is handed its pictures the same way.
      const alone = yield* r.rasterize(shows(1), { scale: 1, images: blue })
      expect(first(yield* session.render(shows(2), new Map([[at(2), alone]])))).toEqual([0, 0, 255, 255])
    })))

  it.effect.each([0, -1, NaN, Infinity])(
    "refuses a scale of %s, for a PNG and for a session",
    (scale) =>
      Effect.gen(function*() {
        const r = yield* Png.Rasterizer
        const said = `scale must be a positive finite number, got ${scale}`
        expect((yield* Effect.flip(r.rasterize(half("#000"), { scale }))).message).toBe(said)
        expect((yield* Effect.flip(Effect.scoped(open({ scale, format: "rgba" })))).message).toBe(said)
      })
  )

  it.effect("says what resvg said of an SVG it can't read, and keeps it as the cause", () =>
    Effect.scoped(Effect.gen(function*() {
      const r = yield* Png.Rasterizer
      const session = yield* open({ scale: 1, format: "rgba" })
      const whys = [
        yield* Effect.flip(r.rasterize("<svg", { scale: 1 })),
        yield* Effect.flip(session.render("<svg"))
      ]
      for (const why of whys) {
        expect(why).toBeInstanceOf(Png.PngError)
        expect(why.cause).toBeInstanceOf(Error)
        expect(why.message).toBe(why.cause instanceof Error ? why.cause.message : "")
      }
      expect((yield* session.render(half("#000"))).width).toBe(3)
    })))

  it.effect("reads a face it is given, one the SVG holds, and no other", () =>
    Effect.gen(function*() {
      const r = yield* Png.Rasterizer
      const file = Array.findFirst(real.read, (f) => nameOf(f) === "geist-600.ttf")
      const bold = yield* real.bytes(Option.getOrElse(file, () => ""))
      const face = renamed(bold)
      const words = `<text x="1" y="16" font-family="Other ED" font-size="16">HHH</text>`
      const withFace = (kind: string) =>
        svgOf(
          50,
          20,
          `<style>@font-face{font-family:"Other ED";src:url("data:${kind};base64,${
            Base64.encode(face)
          }")}</style>${words}`
        )
      const plain = yield* r.rasterize(svgOf(50, 20, words), { scale: 1 })
      const given = yield* r.rasterize(svgOf(50, 20, words), { scale: 1, fonts: [face] })
      expect(given).not.toEqual(plain)
      expect(yield* r.rasterize(withFace("font/ttf"), { scale: 1 })).toEqual(given)
      expect(yield* r.rasterize(withFace("font/woff2"), { scale: 1 })).toEqual(plain)
      // Given some, it looks for none in the SVG.
      expect(yield* r.rasterize(withFace("font/ttf"), { scale: 1, fonts: [] })).toEqual(plain)
      const session = yield* open({ scale: 1, format: "png", fonts: [face] })
      expect((yield* session.render(svgOf(50, 20, words))).data).toEqual(given)
    }).pipe(Effect.scoped))
})

/** A face of the default family by another name as long, so that only who is given it draws in it. */
const renamed = (font: Uint8Array): Uint8Array => {
  // UTF-16, as a face writes its names.
  const from = [0, 71, 0, 101, 0, 105, 0, 115, 0, 116] // Geist
  const to = [0, 79, 0, 116, 0, 104, 0, 101, 0, 114] // Other
  const out = Uint8Array.from(font)
  for (let i = 0; i < out.length - 10; i++) {
    if (Array.every(from, (b, k) => out[i + k] === b)) out.set(to, i)
  }
  return out
}

describe("resvg's files in WASM", () => {
  it.effect("are read on the first PNG, once; a read that fails is told and tried again on the next", () =>
    Effect.gen(function*() {
      let fails = true
      const { layer, read } = packageFiles()
      const flaky = Layer.effect(
        FileSystem.FileSystem,
        Effect.map(FileSystem.FileSystem, (fs) =>
          FileSystem.FileSystem.of({
            ...fs,
            readFile: (file: string) =>
              Effect.suspend(() => {
                if (!fails || nameOf(file) !== "geist-500.ttf") return fs.readFile(file)
                fails = false
                return Effect.fail(broken("readFile", file))
              })
          }))
      )
      yield* Effect.gen(function*() {
        const r = yield* Png.Rasterizer
        expect(read).toEqual([])
        const why = yield* Effect.flip(r.rasterize(half("#000"), { scale: 1 }))
        expect(why).toBeInstanceOf(Png.PngError)
        expect(why.message).toContain("geist-500.ttf")
        expect(Array.map(read, nameOf)).toEqual(["index_bg.wasm", "geist-400.ttf"])
        read.length = 0
        const all = ["index_bg.wasm", "geist-400.ttf", "geist-500.ttf", "geist-600.ttf"]
        yield* r.rasterize(half("#000"), { scale: 1 })
        expect(Array.map(read, nameOf)).toEqual(all)
        yield* r.rasterize(half("#000"), { scale: 1 })
        yield* Effect.scoped(open({ scale: 1, format: "png" }))
        expect(read).toHaveLength(4)
      }).pipe(Effect.provide(Png.layerWasm.pipe(Layer.provide(flaky), Layer.provide(layer))))
    }))
})
