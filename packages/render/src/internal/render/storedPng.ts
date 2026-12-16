/**
 * PNG without compression, from straight-alpha RGBA: the bytes resvg reads back fastest, for a picture a frame draws
 * and the next one reads again (`Frames`' layers). Its rows are stored as they are (filter none) in deflate's stored
 * blocks, so writing it is a copy and two checksums, and reading it is a copy. Plain.
 */

/** CRC-32 (ISO 3309) of each byte value, as PNG's chunks are checked. */
const CRC = /*#__PURE__*/ (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

// pattern-exception: PAT-04 — checksums over a picture's every byte (no Effect form: typed-array math)
const crc = (bytes: Uint8Array, from: number, to: number): number => {
  let c = 0xffffffff
  for (let i = from; i < to; i++) c = (CRC[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Adler-32, as zlib checks what it holds: its sums folded every 5552 bytes, the most that cannot overflow. */
const adler = (bytes: Uint8Array): number => {
  let a = 1
  let b = 0
  for (let i = 0; i < bytes.length;) {
    const end = Math.min(i + 5552, bytes.length)
    for (; i < end; i++) {
      a += bytes[i] ?? 0
      b += a
    }
    a %= 65_521
    b %= 65_521
  }
  return ((b << 16) | a) >>> 0
}

/** A chunk's type as its bytes. */
const ASCII = /*#__PURE__*/ new TextEncoder()

/** The largest stored block deflate allows. */
const BLOCK = 65_535

/**
 * `rgba` (straight alpha, `width * height * 4` bytes, row by row) as a PNG whose image data is stored, not
 * compressed.
 */
export const stored = (width: number, height: number, rgba: Uint8Array): Uint8Array => {
  const row = width * 4
  // The image data as PNG reads it: each row its filter byte (none) and its pixels.
  const raw = new Uint8Array((row + 1) * height)
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * row, (y + 1) * row), y * (row + 1) + 1)
  const blocks = Math.max(1, Math.ceil(raw.length / BLOCK))
  const zlib = 2 + blocks * 5 + raw.length + 4
  const out = new Uint8Array(8 + (12 + 13) + (12 + zlib) + 12)
  const view = new DataView(out.buffer)
  out.set([137, 80, 78, 71, 13, 10, 26, 10], 0)
  let at = 8
  const chunk = (type: string, length: number, fill: (from: number) => void) => {
    view.setUint32(at, length)
    out.set(ASCII.encode(type), at + 4)
    fill(at + 8)
    view.setUint32(at + 8 + length, crc(out, at + 4, at + 8 + length))
    at += 12 + length
  }
  chunk("IHDR", 13, (p) => {
    view.setUint32(p, width)
    view.setUint32(p + 4, height)
    out.set([8, 6, 0, 0, 0], p + 8)
  })
  chunk("IDAT", zlib, (p) => {
    out.set([0x78, 0x01], p)
    let o = p + 2
    for (let done = 0; done < raw.length || done === 0;) {
      const left = Math.min(BLOCK, raw.length - done)
      out[o] = done + left >= raw.length ? 1 : 0
      view.setUint16(o + 1, left, true)
      view.setUint16(o + 3, ~left & 0xffff, true)
      out.set(raw.subarray(done, done + left), o + 5)
      o += 5 + left
      done += left
      if (left === 0) break
    }
    view.setUint32(o, adler(raw))
  })
  chunk("IEND", 0, () => {})
  return out
}
