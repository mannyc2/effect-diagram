/**
 * `Assets` with no web and no files: a picture's kind and size from its own bytes, pictures held in memory or written
 * as data, what is said of an address that gives none, and what an event tells of an address.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Assets from "@effect-diagram/render/Assets"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Logger from "effect/Logger"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as String from "effect/String"
import { pngOf } from "./pictures.ts"
import { sceneOf } from "./svgText.ts"

/** Bytes from parts: a number is one byte, a string its letters' bytes. */
const bytes = (...parts: ReadonlyArray<number | string>): Uint8Array =>
  new Uint8Array(
    Array.flatMap(parts, (p) => (typeof p === "number" ? [p] : Array.fromIterable(new TextEncoder().encode(p))))
  )
const zeros = (n: number) => Array.makeBy(n, () => 0)

describe("Assets.mimeOf", () => {
  const kinds: ReadonlyArray<readonly [Assets.Mime, Uint8Array]> = [
    ["image/png", bytes(0x89, "PNG\r\n", 0x1a, "\n")],
    ["image/jpeg", bytes(0xff, 0xd8, 0xff)],
    ["image/gif", bytes("GIF87a")],
    ["image/gif", bytes("GIF89a")],
    ["image/webp", bytes("RIFF", 1, 2, 3, 4, "WEBP")],
    ["image/avif", bytes(0, 0, 0, 28, "ftypavif")],
    ["image/avif", bytes(0, 0, 0, 28, "ftypavis")]
  ]
  for (const [mime, signature] of kinds) {
    it(`names ${mime} by all of ${JSON.stringify(new TextDecoder("latin1").decode(signature))}, and by no less`, () => {
      expect(Assets.mimeOf(signature)).toEqual(Option.some(mime))
      expect(Assets.mimeOf(signature.slice(0, -1))).toEqual(Option.none())
      // One byte of it wrong, whichever it is but the length a WebP or an AVIF starts with, and it is no picture.
      const free = mime === "image/webp" ? [4, 5, 6, 7] : mime === "image/avif" ? [0, 1, 2, 3] : []
      for (const at of Array.filter(Array.range(0, signature.length - 1), (i) => !Array.contains(free, i))) {
        const wrong = Uint8Array.from(signature, (b, i) => (i === at ? b ^ 0x40 : b))
        expect([at, Assets.mimeOf(wrong)]).toEqual([at, Option.none()])
      }
    })
  }

  it("names nothing else: no bytes, SVG, or a picture's name in words", () => {
    for (
      const other of [bytes(), bytes("<svg xmlns=\"http://www.w3.org/2000/svg\"/>"), bytes("PNG"), bytes(0, "GIF89a")]
    ) {
      expect(Assets.mimeOf(other)).toEqual(Option.none())
    }
  })
})

describe("Assets.sizeOf", () => {
  const JPEG = [0xff, 0xd8]
  /** A JPEG's frame header by its marker: 11 bytes long, its height before its width. */
  const frame = (
    marker: number,
    width: number,
    height: number
  ) => [0xff, marker, 0, 11, 8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0]
  const size = (width: number, height: number) => Option.some({ width, height })

  it("reads a PNG's width before its height, each of four bytes", () => {
    expect(Assets.sizeOf(pngOf(70_000, 600))).toEqual(size(70_000, 600))
    expect(Assets.sizeOf(pngOf(70_000, 600).slice(0, 24))).toEqual(size(70_000, 600))
    expect(Assets.sizeOf(pngOf(70_000, 600).slice(0, 23))).toEqual(Option.none())
  })

  it("reads no size where a side is nothing", () => {
    expect([Assets.sizeOf(pngOf(0, 5)), Assets.sizeOf(pngOf(5, 0))]).toEqual([Option.none(), Option.none()])
  })

  it("reads a GIF's screen, each side's low byte first", () => {
    const gif = bytes("GIF89a", 0x2c, 0x01, 0x90, 0x02, 0, 0, 0)
    expect(Assets.sizeOf(gif)).toEqual(size(300, 656))
    expect(Assets.sizeOf(gif.slice(0, -1))).toEqual(Option.none())
  })

  const frames: ReadonlyArray<readonly [number, boolean]> = [
    [0xc0, true],
    [0xc2, true],
    [0xc3, true],
    [0xc4, false],
    [0xc5, true],
    [0xc7, true],
    [0xc8, false],
    [0xc9, true],
    [0xcb, true],
    [0xcc, false],
    [0xcd, true],
    [0xcf, true],
    [0xe0, false]
  ]
  for (const [marker, is] of frames) {
    it(`${is ? "reads a JPEG's size from" : "takes no size from"} its marker ${marker.toString(16)}`, () => {
      expect(Assets.sizeOf(bytes(...JPEG, ...frame(marker, 300, 656)))).toEqual(is ? size(300, 656) : Option.none())
    })
  }

  const jpegs: ReadonlyArray<readonly [string, ReadonlyArray<number>, Option.Option<Scene.Size>]> = [
    [
      "after a segment stepped over by its length",
      [0xff, 0xe0, 0, 4, 0xff, 0xc0, ...frame(0xc0, 30, 20)],
      size(30, 20)
    ],
    ["after bytes that only fill", [0xff, 0xff, 0xff, ...frame(0xc0, 30, 20)], size(30, 20)],
    ["after stray bytes that are no marker", [1, 2, 0xff, 0, 3, ...frame(0xc0, 30, 20)], size(30, 20)],
    ["after a restart marker, which has no length", [0xff, 0xd7, ...frame(0xc0, 30, 20)], size(30, 20)],
    [
      "after a segment that says it is shorter than its length",
      [0xff, 0xe0, 0, 0, ...frame(0xc0, 30, 20)],
      size(30, 20)
    ],
    ["the larger of two, the first", [...frame(0xc0, 30, 20), ...frame(0xc0, 40, 10)], size(30, 20)],
    ["the larger of two, the second", [...frame(0xc0, 40, 10), ...frame(0xc0, 30, 20)], size(30, 20)],
    ["not after the picture's end", [0xff, 0xd9, ...frame(0xc0, 30, 20)], Option.none()],
    ["the one before the picture's end", [...frame(0xc0, 30, 20), 0xff, 0xd9, ...frame(0xc0, 300, 200)], size(30, 20)],
    ["none where one has no height", [...frame(0xc0, 30, 20), ...frame(0xc0, 40, 0)], Option.none()],
    ["none where one has no width", frame(0xc0, 0, 40), Option.none()],
    ["one that ends with its width", frame(0xc0, 30, 20).slice(0, 9), size(30, 20)],
    ["none where it is cut in its width", frame(0xc0, 300, 20).slice(0, 8), Option.none()]
  ]
  for (const [what, after, expected] of jpegs) {
    it(`reads a JPEG's frame: ${what}`, () => {
      // The first marker after the start is what names the kind: FF D8 FF.
      expect(Assets.sizeOf(bytes(...JPEG, 0xff, 0xfe, 0, 2, ...after))).toEqual(expected)
    })
  }

  it("reads a WebP's largest sides, of 14 bits and of 24", () => {
    const riff = (...rest: ReadonlyArray<number | string>) => Assets.sizeOf(bytes("RIFF", ...zeros(4), "WEBP", ...rest))
    // Lossy: 14 bits of width, then of height; the two bits over each are a scale, no part of it.
    expect(riff("VP8 ", ...zeros(7), 0x9d, 0x01, 0x2a, 0xff, 0xff, 0x02, 0x41)).toEqual(size(16_383, 258))
    // Extended: each side less one, in three bytes, low first: 0x010203 and 0x040506.
    expect(riff("VP8X", ...zeros(8), 3, 2, 1, 6, 5, 4)).toEqual(size(0x010204, 0x040507))
    // Lossless: each side less one in 14 bits, all of them set, then the low bit of the height alone.
    expect(riff("VP8L", ...zeros(4), 0x2f, 0xff, 0x7f, 0, 0)).toEqual(size(16_384, 2))
    expect(riff("VP8L", ...zeros(4), 0x2f, 0, 0xc0, 0xff, 0x0f)).toEqual(size(1, 16_384))
    expect(riff("ALPH", ...zeros(20))).toEqual(Option.none())
  })

  it("reads an AVIF's size from its first extents, wherever these stand", () => {
    const extents = (width: number, height: number) => ["ispe", 0, 0, 0, 0, 0, 0, 1, width, 0, 0, 2, height] as const
    // 0x010000 + 7 by 0x0200 + 9.
    const avif = bytes(0, 0, 0, 28, "ftypavif", ...zeros(5), "ispe", ...zeros(4), 0, 1, 0, 7, 0, 0, 2, 9, 0)
    expect(Assets.sizeOf(avif)).toEqual(size(65_543, 521))
    const two = bytes(0, 0, 0, 28, "ftypavif", ...extents(1, 5), ...extents(3, 6), ...zeros(4))
    // 256 + 1 by 512 + 5.
    expect(Assets.sizeOf(two)).toEqual(size(257, 517))
    expect(Assets.sizeOf(bytes(0, 0, 0, 28, "ftypavif", ...zeros(40)))).toEqual(Option.none())
    // One cut in its height, and one past the first 64 KB, are not looked for.
    expect(Assets.sizeOf(avif.slice(0, 32))).toEqual(Option.none())
    const far = bytes(0, 0, 0, 28, "ftypavif", ...zeros(65_536), ...extents(1, 5), ...zeros(4))
    expect(Assets.sizeOf(far)).toEqual(Option.none())
  })
})

const refusal = (href: string) =>
  Effect.gen(function*() {
    const assets = yield* Assets.Assets
    return yield* Effect.flip(assets.resolve(href))
  })

describe("Assets.layerMemory", () => {
  const held = { "asset:logo": pngOf(300, 150), "asset:svg": bytes("<svg/>"), "asset:cut": pngOf(3, 2).slice(0, 20) }
  const data = (kind: string, b: Uint8Array) => `data:${kind};base64,${Base64.encode(b)}`

  it.effect("serves a picture by its address, from a record or a map", () =>
    Effect.gen(function*() {
      const read = Effect.gen(function*() {
        const assets = yield* Assets.Assets
        return [yield* assets.resolve("asset:logo"), yield* assets.probe("asset:logo")]
      })
      const expected = [{ bytes: pngOf(300, 150), mime: "image/png" }, { width: 300, height: 150 }]
      expect(yield* read.pipe(Effect.provide(Assets.layerMemory(held)))).toEqual(expected)
      expect(yield* read.pipe(Effect.provide(Assets.layerMemory(new Map(Record.toEntries(held)))))).toEqual(expected)
    }))

  it.effect("reads a picture written as data in its place, by its bytes and not by the kind it says", () =>
    Effect.gen(function*() {
      const assets = yield* Assets.Assets
      const { bytes: read, mime } = yield* assets.resolve(data("image/jpeg", pngOf(5, 4)))
      expect([read, mime]).toEqual([pngOf(5, 4), "image/png"])
    }).pipe(Effect.provide(Assets.layerMemory({}))))

  const refused: ReadonlyArray<readonly [string, string, string]> = [
    ["an address it does not hold", "asset:none", "no picture has this address"],
    ["a name every record has", "toString", "no picture has this address"],
    ["an address no drawing may load", "javascript:alert(1)", "the address is refused"],
    ["bytes that are no picture", "asset:svg", "it is not a PNG, JPEG, WebP, GIF or AVIF picture"],
    ["data that is no picture", data("image/png", bytes("<svg/>")), "it is not a PNG, JPEG, WebP, GIF or AVIF picture"],
    // Five letters: base64 comes in fours, and one over holds no byte.
    ["data that does not decode", "data:image/png;base64,iVBOR", "its data does not decode"]
  ]
  for (const [what, href, reason] of refused) {
    it.effect(`says why it gives none for ${what}`, () =>
      Effect.gen(function*() {
        const e = yield* refusal(href)
        expect([e.reason, e.message]).toEqual([reason, `${href}: ${reason}`])
      }).pipe(Effect.provide(Assets.layerMemory(held))))
  }

  it.effect("gives no size for a picture whose header is cut, though it gives the picture", () =>
    Effect.gen(function*() {
      const assets = yield* Assets.Assets
      expect((yield* assets.resolve("asset:cut")).mime).toBe("image/png")
      expect((yield* Effect.flip(assets.probe("asset:cut"))).reason).toBe("its size does not read")
    }).pipe(Effect.provide(Assets.layerMemory(held))))

  it.effect("names a long address by its start and its length", () =>
    Effect.gen(function*() {
      const long = `https://a.test/${String.repeat("x", 66)}`
      expect((yield* refusal(long)).href).toBe(`${String.slice(long, 0, 64)}… (81 characters)`)
      expect((yield* refusal(String.slice(long, 0, 80))).href).toBe(String.slice(long, 0, 80))
    }).pipe(Effect.provide(Assets.layerMemory({}))))
})

describe("a scene's pictures", () => {
  const image = (id: string, href: string): Scene.Mark => ({
    _tag: "Image",
    id,
    role: "node",
    x: 0,
    y: 0,
    width: 9,
    height: 5,
    href
  })
  const held = Assets.layerMemory({ "asset:a": pngOf(3, 2), "asset:b": pngOf(5, 4) })

  it.effect("are found by address, and each miss with why, nothing logged", () =>
    Effect.gen(function*() {
      const found = yield* Assets.findAll(["asset:b", "asset:gone", "asset:a"])
      expect(Array.fromIterable(found.pictures)).toEqual([
        ["asset:b", { bytes: pngOf(5, 4), mime: "image/png" }],
        ["asset:a", { bytes: pngOf(3, 2), mime: "image/png" }]
      ])
      expect(Array.map([...found.missing], ([href, e]) => [href, e.reason])).toEqual([
        ["asset:gone", "no picture has this address"]
      ])
    }).pipe(Effect.provide(held)))

  it.effect("are read with a warning for each address that gives none, said once however many marks show it", () =>
    Effect.gen(function*() {
      const warnings: Array<readonly [string, string]> = []
      const kept = Logger.layer([Logger.make((o) => void warnings.push([o.logLevel, globalThis.String(o.message)]))])
      const scene = sceneOf([image("1", "asset:gone"), image("2", "asset:a"), image("3", "asset:gone")])
      const pictures = yield* Assets.pictures(scene).pipe(Effect.provide(kept))
      expect([...pictures.keys()]).toEqual(["asset:a"])
      expect(warnings).toEqual([
        ["Warn", "missing-image: asset:gone: no picture has this address; drawn as a placeholder"]
      ])
    }).pipe(Effect.provide(held)))

  it.effect("are read from their own data alone where the program has no Assets", () =>
    Effect.gen(function*() {
      const own = `data:image/png;base64,${Base64.encode(pngOf(3, 2))}`
      const { missing, pictures } = yield* Assets.findAll([own, "asset:a"])
      expect([[...pictures.keys()], missing.get("asset:a")?.reason]).toEqual([[own], "no Assets service resolves it"])
    }))
})

describe("what an event tells of an address", () => {
  const isCacheOp = /*#__PURE__*/ Data.taggedEnum<Observe.Event>().$is("CacheOp")
  const data = `data:image/png;base64,${Base64.encode(pngOf(3, 2))}`
  const long = `a/${String.repeat("x", 300)}`
  const keys: ReadonlyArray<readonly [string, string, string]> = [
    [
      "a web address without its query, its fragment or who asks",
      "https://a.test:81/b/c.png?key=1#d",
      "https://a.test:81/b/c.png"
    ],
    ["any other address without its query", "art/c.png?key=1", "art/c.png"],
    ["any other address without its fragment", "art/c.png#d", "art/c.png"],
    // 33 bytes are 44 letters in base64, after the 22 that say what they are.
    ["data by its kind and length", data, "data:image/png (66 characters)"],
    ["a long address by its first 199 letters", long, `${String.slice(long, 0, 199)}…`],
    ["an address of 200 letters whole", String.slice(long, 0, 200), String.slice(long, 0, 200)]
  ]
  for (const [what, href, key] of keys) {
    it.effect(`is ${what}`, () =>
      Effect.gen(function*() {
        const told = yield* Observe.make({ mask: Observe.ALL, capacity: 16 })
        const assets = yield* Assets.Assets
        yield* Effect.exit(assets.resolve(href)).pipe(Observe.withSink(told))
        expect(Array.flatMap(told.snapshot(), ({ event: e }) => (isCacheOp(e) ? [`${e.op} ${e.key}`] : [])))
          .toEqual([`miss ${key}`])
      }).pipe(Effect.provide(Assets.layerMemory({}))))
  }
})
