/**
 * What `Assets` reads from a picture's own bytes before any decoder sees them (spec 07 §2.2, items 3 and 5): its kind
 * from the whole signature its format defines, and its size from the header a decoder reads, so a picture whose header
 * is cut short, out of place or smuggled past a marker is no size at all, never a small one. Each fixture is written
 * byte by byte from its format's specification; the sizes expected are the ones written into it.
 */
import * as Assets from "@effect-diagram/render/Assets"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

/** A string's ASCII bytes. */
const ascii = (s: string): ReadonlyArray<number> => Array.fromIterable(new TextEncoder().encode(s))
/** Bytes from parts: a number is one byte, a string its ASCII bytes, an array its bytes. */
const bytes = (...parts: ReadonlyArray<number | string | ReadonlyArray<number>>): Uint8Array =>
  new Uint8Array(
    Array.flatMap(parts, (p) =>
      typeof p === "number"
        ? [p]
        : typeof p === "string"
        ? ascii(p)
        : p)
  )
const be16 = (n: number) => [n >> 8, n & 0xff]
const be32 = (n: number) => [...be16(Math.floor(n / 65536)), ...be16(n & 0xffff)]
const le16 = (n: number) => [n & 0xff, n >> 8]
const zeros = (n: number) => Array.makeBy(n, () => 0)

/** A JPEG frame header (SOF0, one component): `FF C0`, length 11, 8-bit samples, its height and width. */
const sof0 = (
  width: number,
  height: number
) => [0xff, 0xc0, ...be16(11), 8, ...be16(height), ...be16(width), 1, 1, 0x11, 0]
/** A JPEG scan header (SOS, one component), its entropy-coded data after it. */
const sos = [0xff, 0xda, ...be16(8), 1, 1, 0, 0, 0x3f, 0]
const SOI = [0xff, 0xd8]
const EOI = [0xff, 0xd9]
/** TEM, a marker with no length after it, like SOI, EOI and RST0–7. */
const TEM = [0xff, 0x01]

describe("Assets.sizeOf", () => {
  it("reads no size from a WebP whose header is cut short, where a decoder finds none", () => {
    const riff = (chunk: string, ...rest: ReadonlyArray<number>) => bytes("RIFF", ...be32(0), "WEBP", chunk, ...rest)
    // Each cut ends before the bytes that hold the canvas: an extended header's 24-bit sizes start at byte 24, a
    // lossless one's after its 0x2F signature at byte 20, a lossy one's after its start code 9D 01 2A at byte 23.
    expect(Assets.sizeOf(riff("VP8X"))).toStrictEqual(Option.none())
    expect(Assets.sizeOf(riff("VP8X", ...zeros(4), 0, 0, 0, 0))).toStrictEqual(Option.none())
    expect(Assets.sizeOf(riff("VP8L", ...zeros(4)))).toStrictEqual(Option.none())
    expect(Assets.sizeOf(riff("VP8L", ...zeros(4), 0x2f))).toStrictEqual(Option.none())
    expect(Assets.sizeOf(riff("VP8 ", ...zeros(4), 0, 0, 0, 0x9d, 0x01, 0x2a))).toStrictEqual(Option.none())
    // A lossless header with no 0x2F signature, and a lossy one with no start code, are no WebP a decoder reads.
    expect(Assets.sizeOf(riff("VP8L", ...zeros(4), 0x00, 0xff, 0xff, 0xff, 0xff))).toStrictEqual(Option.none())
    expect(Assets.sizeOf(riff("VP8 ", ...zeros(4), 0, 0, 0, 0, 0, 0, ...le16(300), ...le16(150)))).toStrictEqual(
      Option.none()
    )
    // Whole, each reads: 300 × 150 written as each format writes it.
    expect(Assets.sizeOf(riff("VP8X", ...zeros(8), 299 & 0xff, 299 >> 8, 0, 149, 0, 0))).toStrictEqual(
      Option.some({ width: 300, height: 150 })
    )
    expect(Assets.sizeOf(riff("VP8 ", ...zeros(4), 0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(300), ...le16(150))))
      .toStrictEqual(Option.some({ width: 300, height: 150 }))
    // Lossless: 14 bits of width − 1 (299), then 14 bits of height − 1 (149), least significant first.
    const packed = 299 | (149 << 14)
    expect(
      Assets.sizeOf(
        riff("VP8L", ...zeros(4), 0x2f, packed & 0xff, (packed >> 8) & 0xff, (packed >> 16) & 0xff, packed >> 24)
      )
    )
      .toStrictEqual(Option.some({ width: 300, height: 150 }))
  })

  it("reads a PNG's size only from an IHDR that is its first chunk, as a decoder requires", () => {
    const signature = [0x89, ...ascii("PNG\r\n\u001a\n")]
    const chunk = (type: string, data: ReadonlyArray<number>) => bytes(...be32(data.length), type, data, ...zeros(4))
    const ihdr = (w: number, h: number) => chunk("IHDR", [...be32(w), ...be32(h), 8, 6, 0, 0, 0])
    const png = (...chunks: ReadonlyArray<Uint8Array>) =>
      bytes(signature, ...Array.map(chunks, (c) => Array.fromIterable(c)))
    expect(Assets.sizeOf(png(ihdr(300, 150)))).toStrictEqual(Option.some({ width: 300, height: 150 }))
    // A first chunk that is not IHDR, its data shaped as a 1 × 1 header, with the true 30,000 × 30,000 IHDR after it.
    expect(Assets.sizeOf(png(chunk("tEXt", [...be32(1), ...be32(1), 8, 6, 0, 0, 0]), ihdr(30_000, 30_000))))
      .toStrictEqual(Option.none())
    // An IHDR of the wrong length is no header.
    expect(Assets.sizeOf(png(chunk("IHDR", [...be32(300), ...be32(150), 8, 6, 0, 0])))).toStrictEqual(Option.none())
  })

  it("steps over a JPEG's markers that have no length, and reads every frame header a decoder may meet", () => {
    // TEM has no length: a frame header straight after it is the picture's.
    expect(Assets.sizeOf(bytes(SOI, TEM, sof0(300, 150), EOI))).toStrictEqual(Option.some({ width: 300, height: 150 }))
    // Read as if TEM (at byte 2) had a length, the FF C0 after it would be one, and the next marker would be at byte
    // 4 + 0xFFC0, where a 1 × 1 header is put; the decoder reads the 30,000 × 30,000 one first, so that is the size.
    const smuggled = 4 + 0xffc0
    const head = [...SOI, ...TEM, ...sof0(30_000, 30_000)]
    expect(Assets.sizeOf(bytes(head, zeros(smuggled - head.length), sof0(1, 1), EOI))).toStrictEqual(
      Option.some({ width: 30_000, height: 30_000 })
    )
    // A second frame after a scan (its data with a stuffed FF 00 and a restart marker, FF D0): the larger is the size.
    expect(
      Assets.sizeOf(bytes(SOI, sof0(2, 2), sos, 0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, sof0(30_000, 30_000), EOI))
    )
      .toStrictEqual(Option.some({ width: 30_000, height: 30_000 }))
  })
})

describe("Assets.mimeOf", () => {
  it("names a GIF only by its whole signature, GIF87a or GIF89a, and reads its logical screen", () => {
    // `GIF8` then markup: a GIF/SVG polyglot, which no GIF decoder reads.
    expect(Assets.mimeOf(bytes("GIF8<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>"))).toStrictEqual(
      Option.none()
    )
    expect(Assets.mimeOf(bytes("GIF8", ...le16(3), ...le16(2), 0, 0, 0))).toStrictEqual(Option.none())
    for (const version of ["GIF87a", "GIF89a"]) {
      const gif = bytes(version, ...le16(3), ...le16(2), 0, 0, 0)
      expect([Assets.mimeOf(gif), Assets.sizeOf(gif)]).toStrictEqual([
        Option.some("image/gif"),
        Option.some({ width: 3, height: 2 })
      ])
    }
    // A logical screen descriptor cut short is no size.
    expect(Assets.sizeOf(bytes("GIF89a", ...le16(3)))).toStrictEqual(Option.none())
  })
})
