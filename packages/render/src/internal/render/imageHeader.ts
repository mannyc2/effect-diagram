/**
 * A picture's kind and size read from its own bytes, before any decoder sees them: its kind from the whole signature
 * its format defines (PNG, JPEG, WebP, GIF, AVIF; SVG is none), its size from the header a decoder reads, so a header
 * cut short, out of place or smuggled past a marker is no size at all, never a small one. Plain.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Number from "effect/Number"

/** The raster kinds a picture may be. */
export type Mime = "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/avif"

/** A picture's own size, in pixels. */
type Size = Scene.Size

const ENCODER = /*#__PURE__*/ new TextEncoder()
/** Whether the bytes at `at` spell `s`, a signature in ASCII. */
const ascii = (b: Uint8Array, at: number, s: string) => {
  const want = ENCODER.encode(s)
  for (let i = 0; i < want.length; i++) if (b[at + i] !== want[i]) return false
  return true
}
const u16be = (b: Uint8Array, at: number) => ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0)
const u16le = (b: Uint8Array, at: number) => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8)
const u24le = (b: Uint8Array, at: number) => u16le(b, at) | ((b[at + 2] ?? 0) << 16)
const u32be = (b: Uint8Array, at: number) => u16be(b, at) * 65536 + u16be(b, at + 2)

/** A picture's kind from its signature; none for anything else, SVG included. */
export const mimeOf = (b: Uint8Array): Mime | undefined =>
  b[0] === 0x89 && ascii(b, 1, "PNG\r\n\u001a\n")
    ? "image/png"
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
    ? "image/jpeg"
    : ascii(b, 0, "GIF87a") || ascii(b, 0, "GIF89a")
    ? "image/gif"
    : ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP")
    ? "image/webp"
    : ascii(b, 4, "ftyp") && (ascii(b, 8, "avif") || ascii(b, 8, "avis"))
    ? "image/avif"
    : undefined

/** Whether a JPEG marker is a frame header: SOF0 to SOF15, but DHT, JPG and DAC, which share their range. */
const isFrame = (m: number) =>
  Number.between(m, { minimum: 0xc0, maximum: 0xcf }) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc
/** Whether a JPEG marker stands alone, no length after it: TEM, RST0 to RST7, SOI. (EOI ends the picture.) */
const standsAlone = (m: number) => m === 0x01 || Number.between(m, { minimum: 0xd0, maximum: 0xd8 })

/**
 * Where a JPEG's next marker starts at or after `at`, as a decoder finds it: past entropy-coded data, its stuffed bytes
 * (FF 00) and restart markers, and past any other byte that is no marker.
 */
const nextMarker = (b: Uint8Array, at: number): number => {
  let i = at
  while (i + 1 < b.length) {
    const next = b[i + 1] ?? 0
    if (b[i] === 0xff && next !== 0x00 && !Number.between(next, { minimum: 0xd0, maximum: 0xd7 })) return i
    i++
  }
  return b.length
}

/** The larger of two sizes by their pixels. */
const larger = (
  a: Size | undefined,
  b: Size
): Size => (a !== undefined && a.width * a.height >= b.width * b.height ? a : b)

/**
 * A JPEG's size: the largest of its frame headers, every one a decoder may meet read, through its scans to EOI, and
 * markers with no length stepped over as such. A frame header cut short, or with no width or height (its height left
 * to a DNL marker), is no size.
 */
const jpegSize = (b: Uint8Array): Size | undefined => {
  let at = 2
  let size: Size | undefined
  while (at + 1 < b.length) {
    const marker = b[at + 1] ?? 0
    if (b[at] !== 0xff || marker === 0x00) at = nextMarker(b, at)
    else if (marker === 0xd9) break
    else if (marker === 0xff) at += 1
    else if (standsAlone(marker)) at += 2
    else {
      if (isFrame(marker)) {
        const frame = { width: u16be(b, at + 7), height: u16be(b, at + 5) }
        if (at + 9 > b.length || frame.width === 0 || frame.height === 0) return undefined
        size = larger(size, frame)
      }
      at += 2 + Math.max(2, u16be(b, at + 2))
      if (marker === 0xda) at = nextMarker(b, at)
    }
  }
  return size
}

/**
 * A WebP's size from its first chunk, read only where the chunk holds it whole: lossy (`VP8 `, its size after the start
 * code 9D 01 2A), lossless (`VP8L`, after its signature byte 2F) or extended (`VP8X`, its canvas). A header cut short is
 * no size, never 1 × 1.
 */
const webpSize = (b: Uint8Array): Size | undefined => {
  if (ascii(b, 12, "VP8 ")) {
    const whole = b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a
    return whole ? { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff } : undefined
  }
  if (ascii(b, 12, "VP8L")) {
    const bits = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24)
    return b.length >= 25 && b[20] === 0x2f
      ? { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) }
      : undefined
  }
  return ascii(b, 12, "VP8X") && b.length >= 30 ? { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) } : undefined
}

/** An AVIF's size from its first image spatial extents (`ispe`) box, within the first 64 KB. */
const avifSize = (b: Uint8Array): Size | undefined => {
  const end = Math.min(b.length - 16, 65536)
  for (let at = 4; at < end; at++) {
    if (b[at] === 0x69 && ascii(b, at, "ispe")) return { width: u32be(b, at + 8), height: u32be(b, at + 12) }
  }
  return undefined
}

/** A PNG's size from its IHDR, which must be its first chunk, 13 bytes long, as every decoder requires. */
const pngSize = (b: Uint8Array): Size | undefined =>
  u32be(b, 8) === 13 && ascii(b, 12, "IHDR") && b.length >= 24
    ? { width: u32be(b, 16), height: u32be(b, 20) }
    : undefined

/** Where each kind keeps its size. */
const SIZES: { readonly [K in Mime]: (b: Uint8Array) => Size | undefined } = {
  "image/png": pngSize,
  // The logical screen descriptor, whole: its width and height, then its flags, background and aspect bytes.
  "image/gif": (b) => (b.length >= 13 ? { width: u16le(b, 6), height: u16le(b, 8) } : undefined),
  "image/jpeg": jpegSize,
  "image/webp": webpSize,
  "image/avif": avifSize
}

/** A picture's own size from its header; none when the header does not read. */
export const sizeOf = (b: Uint8Array): Size | undefined => {
  const mime = mimeOf(b)
  const size = mime === undefined ? undefined : SIZES[mime](b)
  return size !== undefined && size.width > 0 && size.height > 0 ? size : undefined
}
