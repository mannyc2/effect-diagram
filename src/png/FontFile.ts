/**
 * A font file read as a table of its advance widths, with its kerning where the font has a `kern` or a GPOS pair
 * table, as `Measure.table` reads one, and its family from its name table. It reads TrueType and OpenType files, WOFF
 * and WOFF2. A variable font is read at the weight asked for, through its `fvar`, `avar` and `HVAR` tables, and its
 * kerning through GDEF's variations, so one file gives the regular and the bold table. `scripts/font-table.ts` writes
 * the package's own table of Geist's widths with it, and `Fonts.fromFiles` reads a host's font with it at run time.
 *
 * The table keeps Latin and the common punctuation. Any other character is the fallback's width (the mean of a to z),
 * a wide one (Chinese, Japanese, Korean) an em, an arrow or a sign nine tenths of an em (or the fallback's width in a
 * monospaced font), and a combining mark none. A file that can't be read is refused with why, as a `Result`.
 *
 * @since 0.1.0
 */
import { Brand, Result } from "effect"
import { brotliDecompressSync, inflateSync } from "node:zlib"
import { Font, Problem } from "effect-diagram"

// ---------------------------------------------------------------- reading bytes

class Bytes {
  readonly view: DataView
  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  u8 = (at: number): number => this.view.getUint8(at)
  u16 = (at: number): number => this.view.getUint16(at)
  i16 = (at: number): number => this.view.getInt16(at)
  u32 = (at: number): number => this.view.getUint32(at)
  i32 = (at: number): number => this.view.getInt32(at)
  /** A 16.16 fixed-point number. */
  fixed = (at: number): number => this.view.getInt32(at) / 65536
  /** A 2.14 fixed-point number. */
  f2dot14 = (at: number): number => this.view.getInt16(at) / 16384
  tag = (at: number): string => String.fromCharCode(this.u8(at), this.u8(at + 1), this.u8(at + 2), this.u8(at + 3))
}

type Tables = ReadonlyMap<string, Bytes>

const WOFF2_TAGS = [
  "cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ",
  "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS",
  "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc",
  "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd", "prop",
  "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill"
]

/** A TrueType or OpenType file's tables. */
const sfntTables = (data: Bytes): Tables => {
  const count = data.u16(4)
  const tables = new Map<string, Bytes>()
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16
    const offset = data.u32(at + 8)
    tables.set(data.tag(at), new Bytes(data.bytes.subarray(offset, offset + data.u32(at + 12))))
  }
  return tables
}

/** A WOFF file's tables, each inflated where it was compressed. */
const woffTables = (data: Bytes): Tables => {
  const count = data.u16(12)
  const tables = new Map<string, Bytes>()
  for (let i = 0; i < count; i++) {
    const at = 44 + i * 20
    const offset = data.u32(at + 4)
    const compressed = data.u32(at + 8)
    const original = data.u32(at + 12)
    const raw = data.bytes.subarray(offset, offset + compressed)
    tables.set(data.tag(at), new Bytes(compressed < original ? new Uint8Array(inflateSync(raw)) : raw))
  }
  return tables
}

/**
 * A WOFF2 file's tables. Its one brotli stream holds them in the directory's order. `glyf` and `loca` may be
 * transformed, which a table of widths doesn't need; a transformed `hmtx` is written back as a plain one.
 */
const woff2Tables = (data: Bytes): Result.Result<Tables, string> => {
  if (data.tag(4) === "ttcf") return Result.fail("A WOFF2 font collection isn't read; give one font")
  const count = data.u16(12)
  let at = 48
  // A length runs over five bytes in no WOFF2 file, so one that does is no number.
  const base128 = (): number => {
    let value = 0
    for (let i = 0; i < 5; i++) {
      const byte = data.u8(at++)
      value = value * 128 + (byte & 0x7f)
      if ((byte & 0x80) === 0) return value
    }
    return Number.NaN
  }
  const entries: Array<{ tag: string; length: number; transformed: boolean }> = []
  for (let i = 0; i < count; i++) {
    const flags = data.u8(at++)
    let tag = WOFF2_TAGS[flags & 0x3f] ?? ""
    if ((flags & 0x3f) === 0x3f) {
      tag = data.tag(at)
      at += 4
    }
    const original = base128()
    const version = flags >> 6
    const transformed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0
    entries.push({ tag, length: transformed ? base128() : original, transformed })
  }
  if (entries.some((entry) => Number.isNaN(entry.length))) return Result.fail("A WOFF2 length runs over five bytes")
  const stream = new Uint8Array(brotliDecompressSync(data.bytes.subarray(at, at + data.u32(20))))
  const tables = new Map<string, Bytes>()
  let offset = 0
  for (const entry of entries) {
    tables.set(entry.tag, new Bytes(stream.subarray(offset, offset + entry.length)))
    offset += entry.length
  }
  const hmtx = entries.find((entry) => entry.tag === "hmtx")
  const hhea = tables.get("hhea")
  const transformed = tables.get("hmtx")
  if (hmtx?.transformed === true && hhea !== undefined && transformed !== undefined) {
    const metrics = hhea.u16(34)
    const plain = new Uint8Array(metrics * 4)
    const view = new DataView(plain.buffer)
    for (let i = 0; i < metrics; i++) view.setUint16(i * 4, transformed.u16(1 + i * 2))
    tables.set("hmtx", new Bytes(plain))
  }
  return Result.succeed(tables)
}

/** A font file's tables, by their tags, or why the file isn't one this reads. */
const tablesOf = (file: Uint8Array): Result.Result<Tables, string> => {
  if (file.byteLength < 12) return Result.fail(`Not a font file: it is ${file.byteLength} bytes long`)
  const data = new Bytes(file)
  const signature = data.tag(0)
  if (signature === "wOF2") return woff2Tables(data)
  if (signature === "wOFF") return Result.succeed(woffTables(data))
  if (signature === "OTTO" || signature === "true" || data.u32(0) === 0x00010000) return Result.succeed(sfntTables(data))
  return Result.fail(`Not a font file this reads: it starts "${signature}", where TrueType, OpenType, WOFF or WOFF2 was expected`)
}

/** A table the font must have, or the words for its lack. */
const need = (tables: Tables, tag: string): Result.Result<Bytes, string> => Result.fromNullishOr(tables.get(tag), () => `The font has no ${tag} table`)

// ---------------------------------------------------------------- its name

/** How sure a name record is to be the name: Windows' and Unicode's, in UTF-16, before the Mac's. */
const rankOf = (platform: number): number => (platform === 3 ? 2 : platform === 0 ? 1 : 0)

/**
 * The font's family, as its name table names it: its typographic family (name 16) where it has one, else its family
 * (name 1), so a file of one weight, such as Geist SemiBold, is of the family its other weights are.
 */
const familyOf = (name: Bytes): string | undefined => {
  const storage = name.u16(4)
  const best = new Map<number, Readonly<{ rank: number; text: string }>>()
  for (let i = 0; i < name.u16(2); i++) {
    const at = 6 + i * 12
    const id = name.u16(at + 6)
    const platform = name.u16(at)
    if (id !== 1 && id !== 16) continue
    const rank = rankOf(platform)
    if ((best.get(id)?.rank ?? -1) >= rank) continue
    const length = name.u16(at + 8)
    const start = storage + name.u16(at + 10)
    const text = platform === 1
      ? String.fromCharCode(...name.bytes.subarray(start, start + length))
      : String.fromCharCode(...Array.from({ length: length >> 1 }, (_, k) => name.u16(start + k * 2)))
    best.set(id, { rank, text })
  }
  return (best.get(16) ?? best.get(1))?.text
}

// ---------------------------------------------------------------- characters to glyphs

/** The font's map from a character to its glyph: the full-Unicode subtable where there is one, else the BMP one. */
const cmapOf = (cmap: Bytes): ((code: number) => number) | undefined => {
  let format4 = -1
  let format12 = -1
  for (let i = 0; i < cmap.u16(2); i++) {
    const record = 4 + i * 8
    const platform = cmap.u16(record)
    const encoding = cmap.u16(record + 2)
    const offset = cmap.u32(record + 4)
    const format = cmap.u16(offset)
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))
    if (!unicode) continue
    if (format === 12) format12 = offset
    else if (format === 4) format4 = offset
  }
  if (format12 !== -1) {
    const groups = cmap.u32(format12 + 12)
    return (code) => {
      for (let i = 0; i < groups; i++) {
        const at = format12 + 16 + i * 12
        const start = cmap.u32(at)
        if (code >= start && code <= cmap.u32(at + 4)) return cmap.u32(at + 8) + code - start
      }
      return 0
    }
  }
  if (format4 === -1) return undefined
  const segments2 = cmap.u16(format4 + 6)
  const ends = format4 + 14
  const starts = ends + segments2 + 2
  const deltas = starts + segments2
  const ranges = deltas + segments2
  return (code) => {
    for (let s = 0; s < segments2; s += 2) {
      if (cmap.u16(ends + s) < code) continue
      const start = cmap.u16(starts + s)
      if (start > code) return 0
      const delta = cmap.i16(deltas + s)
      const range = cmap.u16(ranges + s)
      if (range === 0) return (code + delta) & 0xffff
      const glyph = cmap.u16(ranges + s + range + (code - start) * 2)
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff
    }
    return 0
  }
}

// ---------------------------------------------------------------- variations

type Axis = Readonly<{ tag: string; min: number; default: number; max: number }>

/** A variable font's axes, from its `fvar`: none in a font of one weight. */
const axesOf = (tables: Tables): ReadonlyArray<Axis> => {
  const fvar = tables.get("fvar")
  if (fvar === undefined) return []
  const start = fvar.u16(4)
  const size = fvar.u16(10)
  return Array.from({ length: fvar.u16(8) }, (_, i) => {
    const at = start + i * size
    return { tag: fvar.tag(at), min: fvar.fixed(at + 4), default: fvar.fixed(at + 8), max: fvar.fixed(at + 12) }
  })
}

/** A span of an axis, or 1 where the axis has none, so a coordinate on it is 0. */
const spanOf = (span: number): number => (span === 0 ? 1 : span)

/** The font's coordinates for the axis values asked for, from -1 to 1, through `avar` where the font has one. */
const coordinatesOf = (tables: Tables, values: Readonly<Record<string, number>>): ReadonlyArray<number> => {
  const axes = axesOf(tables)
  const avar = tables.get("avar")
  let at = 8
  return axes.map((axis) => {
    const value = values[axis.tag] ?? axis.default
    let coordinate = value < axis.default
      ? (Math.max(value, axis.min) - axis.default) / spanOf(axis.default - axis.min)
      : (Math.min(value, axis.max) - axis.default) / spanOf(axis.max - axis.default)
    if (avar !== undefined) {
      const count = avar.u16(at)
      const pairs = Array.from({ length: count }, (_, i) => [avar.f2dot14(at + 2 + i * 4), avar.f2dot14(at + 4 + i * 4)] as const)
      at += 2 + count * 4
      for (let i = 1; i < pairs.length; i++) {
        const [fromA, toA] = pairs[i - 1] ?? [0, 0]
        const [fromB, toB] = pairs[i] ?? [0, 0]
        if (coordinate <= fromB) {
          coordinate = fromB === fromA ? toA : toA + ((coordinate - fromA) * (toB - toA)) / (fromB - fromA)
          break
        }
      }
    }
    return coordinate
  })
}

/** An ItemVariationStore's delta for an item at the coordinates given. */
const variationStore = (table: Bytes, start: number, coordinates: ReadonlyArray<number>) => {
  const regionList = start + table.u32(start + 2)
  const axisCount = table.u16(regionList)
  const scalars = Array.from({ length: table.u16(regionList + 2) }, (_, region) => {
    let scalar = 1
    for (let axis = 0; axis < axisCount; axis++) {
      const at = regionList + 4 + (region * axisCount + axis) * 6
      const from = table.f2dot14(at)
      const peak = table.f2dot14(at + 2)
      const to = table.f2dot14(at + 4)
      const coordinate = coordinates[axis] ?? 0
      if (from > peak || peak > to || (from < 0 && to > 0 && peak !== 0) || peak === 0 || coordinate === peak) continue
      if (coordinate <= from || coordinate >= to) return 0
      scalar *= coordinate < peak ? (coordinate - from) / (peak - from) : (to - coordinate) / (to - peak)
    }
    return scalar
  })
  const dataCount = table.u16(start + 6)
  return (outer: number, inner: number): number => {
    if (outer >= dataCount) return 0
    const data = start + table.u32(start + 8 + outer * 4)
    const items = table.u16(data)
    if (inner >= items) return 0
    const words = table.u16(data + 2)
    const long = (words & 0x8000) !== 0
    const wordCount = words & 0x7fff
    const regionCount = table.u16(data + 4)
    const rowSize = wordCount * (long ? 4 : 2) + (regionCount - wordCount) * (long ? 2 : 1)
    let at = data + 6 + regionCount * 2 + inner * rowSize
    let delta = 0
    for (let i = 0; i < regionCount; i++) {
      const region = table.u16(data + 6 + i * 2)
      let value: number
      if (i < wordCount) {
        value = long ? table.i32(at) : table.i16(at)
        at += long ? 4 : 2
      } else {
        value = long ? table.i16(at) : table.view.getInt8(at)
        at += long ? 2 : 1
      }
      delta += (scalars[region] ?? 0) * value
    }
    return delta
  }
}

// ---------------------------------------------------------------- widths

/**
 * Each glyph's advance at the coordinates given: hmtx's, moved by HVAR's deltas in a variable font, or nothing where a
 * variable font has no HVAR to read its widths at another weight by.
 */
const advancesOf = (tables: Tables, hmtx: Bytes, hhea: Bytes, coordinates: ReadonlyArray<number>): ((glyph: number) => number) | undefined => {
  const metrics = hhea.u16(34)
  const base = (glyph: number): number => hmtx.u16(Math.min(glyph, metrics - 1) * 4)
  if (coordinates.every((coordinate) => coordinate === 0)) return base
  const hvar = tables.get("HVAR")
  if (hvar === undefined) return undefined
  const delta = variationStore(hvar, hvar.u32(4), coordinates)
  const mapping = hvar.u32(8)
  return (glyph) => {
    let outer = 0
    let inner = glyph
    if (mapping !== 0) {
      const format = hvar.u8(mapping)
      const entry = hvar.u8(mapping + 1)
      const count = format === 0 ? hvar.u16(mapping + 2) : hvar.u32(mapping + 2)
      const data = mapping + (format === 0 ? 4 : 6)
      const size = ((entry & 0x30) >> 4) + 1
      const innerBits = (entry & 0x0f) + 1
      let value = 0
      for (let i = 0; i < size; i++) value = value * 256 + hvar.u8(data + Math.min(glyph, count - 1) * size + i)
      outer = value >>> innerBits
      inner = value & ((1 << innerBits) - 1)
    }
    return base(glyph) + delta(outer, inner)
  }
}

// ---------------------------------------------------------------- kerning

const coverageOf = (table: Bytes, at: number): ((glyph: number) => number) => {
  const format = table.u16(at)
  const count = table.u16(at + 2)
  if (format === 1) {
    const index = new Map<number, number>()
    for (let i = 0; i < count; i++) index.set(table.u16(at + 4 + i * 2), i)
    return (glyph) => index.get(glyph) ?? -1
  }
  return (glyph) => {
    for (let i = 0; i < count; i++) {
      const range = at + 4 + i * 6
      const start = table.u16(range)
      if (glyph >= start && glyph <= table.u16(range + 2)) return table.u16(range + 4) + glyph - start
    }
    return -1
  }
}

const classDefOf = (table: Bytes, at: number): ((glyph: number) => number) => {
  const format = table.u16(at)
  if (format === 1) {
    const start = table.u16(at + 2)
    const count = table.u16(at + 4)
    return (glyph) => (glyph >= start && glyph < start + count ? table.u16(at + 6 + (glyph - start) * 2) : 0)
  }
  const count = table.u16(at + 2)
  return (glyph) => {
    for (let i = 0; i < count; i++) {
      const range = at + 4 + i * 6
      if (glyph >= table.u16(range) && glyph <= table.u16(range + 2)) return table.u16(range + 4)
    }
    return 0
  }
}

const popcount = (value: number): number => {
  let count = 0
  for (let v = value; v !== 0; v >>= 1) count += v & 1
  return count
}

type Pair = (left: number, right: number) => number | undefined

/**
 * GPOS's pair adjustments under the `kern` feature, lookup by lookup in the font's order. A lookup's first
 * subtable that holds the pair gives its value, and the values of every lookup add up. A value that varies
 * with the weight is read through GDEF's variation store.
 */
const gposKerning = (tables: Tables, coordinates: ReadonlyArray<number>): Pair | undefined => {
  const gpos = tables.get("GPOS")
  if (gpos === undefined) return undefined
  const gdef = tables.get("GDEF")
  const varied = gdef !== undefined && gdef.u16(2) >= 3 && gdef.u32(14) !== 0 ? variationStore(gdef, gdef.u32(14), coordinates) : undefined
  const scripts = gpos.u16(4)
  const features = gpos.u16(6)
  const lookups = gpos.u16(8)
  let langSys = -1
  const scriptTags = Array.from({ length: gpos.u16(scripts) }, (_, i) => [gpos.tag(scripts + 2 + i * 6), scripts + gpos.u16(scripts + 6 + i * 6)] as const)
  const script = scriptTags.find(([tag]) => tag === "latn") ?? scriptTags.find(([tag]) => tag === "DFLT") ?? scriptTags[0]
  if (script !== undefined && gpos.u16(script[1]) !== 0) langSys = script[1] + gpos.u16(script[1])
  const featureIndices = langSys === -1
    ? Array.from({ length: gpos.u16(features) }, (_, i) => i)
    : Array.from({ length: gpos.u16(langSys + 4) }, (_, i) => gpos.u16(langSys + 6 + i * 2))
  const lookupIndices = new Set<number>()
  for (const index of featureIndices) {
    const record = features + 2 + index * 6
    if (gpos.tag(record) !== "kern") continue
    const feature = features + gpos.u16(record + 4)
    for (let i = 0; i < gpos.u16(feature + 2); i++) lookupIndices.add(gpos.u16(feature + 4 + i * 2))
  }
  const valueOf = (subtable: number, format: number, at: number): number => {
    let value = 0
    let offset = at
    for (let bit = 1; bit <= 0x80; bit <<= 1) {
      if ((format & bit) === 0) continue
      if (bit === 0x0004) value += gpos.i16(offset)
      if (bit === 0x0040 && varied !== undefined) {
        const device = gpos.u16(offset)
        if (device !== 0 && gpos.u16(subtable + device + 4) === 0x8000) {
          value += varied(gpos.u16(subtable + device), gpos.u16(subtable + device + 2))
        }
      }
      offset += 2
    }
    return value
  }
  type Subtable = (left: number, right: number) => number | undefined
  const subtables: Array<ReadonlyArray<Subtable>> = []
  for (const index of [...lookupIndices].sort((a, b) => a - b)) {
    const lookup = lookups + gpos.u16(lookups + 2 + index * 2)
    let type = gpos.u16(lookup)
    const list: Array<Subtable> = []
    for (let i = 0; i < gpos.u16(lookup + 4); i++) {
      let subtable = lookup + gpos.u16(lookup + 6 + i * 2)
      if (type === 9) {
        type = gpos.u16(subtable + 2)
        subtable = subtable + gpos.u32(subtable + 4)
      }
      if (type !== 2) continue
      const covered = coverageOf(gpos, subtable + gpos.u16(subtable + 2))
      const format1 = gpos.u16(subtable + 4)
      const format2 = gpos.u16(subtable + 6)
      const size1 = popcount(format1) * 2
      const size2 = popcount(format2) * 2
      const at = subtable
      if (gpos.u16(subtable) === 1) {
        list.push((left, right) => {
          const index = covered(left)
          if (index === -1) return undefined
          const set = at + gpos.u16(at + 10 + index * 2)
          const count = gpos.u16(set)
          const record = 2 + size1 + size2
          let low = 0
          let high = count - 1
          while (low <= high) {
            const middle = (low + high) >> 1
            const second = gpos.u16(set + 2 + middle * record)
            if (second === right) {
              const values = set + 4 + middle * record
              return valueOf(at, format1, values) + valueOf(at, format2, values + size1)
            }
            if (second < right) low = middle + 1
            else high = middle - 1
          }
          return undefined
        })
      } else {
        const class1 = classDefOf(gpos, subtable + gpos.u16(subtable + 8))
        const class2 = classDefOf(gpos, subtable + gpos.u16(subtable + 10))
        const count1 = gpos.u16(subtable + 12)
        const count2 = gpos.u16(subtable + 14)
        list.push((left, right) => {
          if (covered(left) === -1) return undefined
          const c1 = class1(left)
          const c2 = class2(right)
          if (c1 >= count1 || c2 >= count2) return undefined
          const values = at + 16 + (c1 * count2 + c2) * (size1 + size2)
          return valueOf(at, format1, values) + valueOf(at, format2, values + size1)
        })
      }
    }
    subtables.push(list)
  }
  if (subtables.length === 0) return undefined
  return (left, right) => {
    let total: number | undefined
    for (const list of subtables) {
      for (const subtable of list) {
        const value = subtable(left, right)
        if (value !== undefined) {
          total = (total ?? 0) + value
          break
        }
      }
    }
    return total
  }
}

/** The old `kern` table's horizontal pairs, format 0. */
const kernKerning = (tables: Tables): Pair | undefined => {
  const kern = tables.get("kern")
  if (kern === undefined || kern.u16(0) !== 0) return undefined
  const pairs = new Map<number, number>()
  let at = 4
  for (let i = 0; i < kern.u16(2); i++) {
    const length = kern.u16(at + 2)
    const coverage = kern.u16(at + 4)
    if (coverage >> 8 === 0 && (coverage & 1) === 1) {
      for (let p = 0; p < kern.u16(at + 6); p++) {
        const pair = at + 14 + p * 6
        pairs.set(kern.u16(pair) * 65536 + kern.u16(pair + 2), kern.i16(pair + 4))
      }
    }
    at += length
  }
  return (left, right) => pairs.get(left * 65536 + right)
}

// ---------------------------------------------------------------- the table

/** Latin, Latin-1 and the punctuation labels use: dashes, quotes, bullets, arrows, signs. */
const CHARACTERS: ReadonlyArray<number> = [
  ...Array.from({ length: 95 }, (_, i) => 32 + i),
  ...Array.from({ length: 96 }, (_, i) => 160 + i),
  0x131, 0x152, 0x153, 0x2009, 0x200a, 0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2020,
  0x2021, 0x2022, 0x2026, 0x2030, 0x2032, 0x2033, 0x2039, 0x203a, 0x2044, 0x20ac, 0x2122, 0x2190, 0x2191, 0x2192,
  0x2193, 0x2212, 0x2248, 0x2260, 0x2264, 0x2265
]

/**
 * What a table is read at: the weight of a variable font, and the characters it keeps.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{
  /** The weight to read a variable font at, 400 when left out. */
  weight?: number | undefined
  /** The characters the table keeps, by their code points: Latin, Latin-1 and the common punctuation when left out. */
  characters?: ReadonlyArray<number> | undefined
}>

/**
 * The table of widths and kerning of a font file, for the characters asked for that the font has, in the family its
 * name table names, or why the file can't be read as one.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
const parseTable = (file: Uint8Array, options: Options): Result.Result<Font.Table, string> =>
  Result.gen(function*() {
    const tables = yield* tablesOf(file)
    const cmap = yield* need(tables, "cmap")
    const head = yield* need(tables, "head")
    const hhea = yield* need(tables, "hhea")
    const hmtx = yield* need(tables, "hmtx")
    const family = yield* Result.fromNullishOr(familyOf(yield* need(tables, "name")), () => "The font's name table names no family")
    const glyphOf = yield* Result.fromNullishOr(cmapOf(cmap), () => "The font has no Unicode cmap subtable of format 4 or 12")
    const weight = options.weight ?? 400
    const coordinates = coordinatesOf(tables, { wght: weight })
    const advance = yield* Result.fromNullishOr(
      advancesOf(tables, hmtx, hhea, coordinates),
      () => "The variable font has no HVAR table, so its widths at another weight can't be read"
    )
    const pair = gposKerning(tables, coordinates) ?? kernKerning(tables)
    const codes = (options.characters ?? CHARACTERS).filter((code) => glyphOf(code) !== 0)
    const widths: Record<number, number> = {}
    for (const code of codes) widths[code] = Math.round(advance(glyphOf(code)))
    const lower = Array.from({ length: 26 }, (_, i) => widths[97 + i]).filter((width) => width !== undefined)
    const fallback = Math.round(lower.reduce((sum, width) => sum + width, 0) / Math.max(1, lower.length))
    const post = tables.get("post")
    const monospaced = post !== undefined && post.u32(12) !== 0
    const table: Font.Table = {
      family,
      weight,
      unitsPerEm: head.u16(18),
      widths,
      fallback,
      ...(monospaced ? { symbol: fallback } : {})
    }
    if (pair === undefined) return table
    const values = new Map<string, number>()
    for (const left of codes) {
      if (left === 32) continue
      for (const right of codes) {
        if (right === 32) continue
        const value = Math.round(pair(glyphOf(left), glyphOf(right)) ?? 0)
        if (value !== 0) values.set(`${left},${right}`, value)
      }
    }
    return values.size === 0 ? table : { ...table, kerning: Font.kerningOf(values) }
  })

/**
 * The table of widths and kerning of a font file, for the characters asked for that the font has, in the family its
 * name table names, or why the file can't be read as one. Truncated buffers and corrupt compressed tables fail as
 * `Result.fail` instead of throwing.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const tableOf = (file: Uint8Array, options: Options = {}): Result.Result<Font.Table, string> =>
  Result.flatMap(
    Result.try({
      try: () => parseTable(file, options),
      catch: (cause) => Problem.messageOf(cause)
    }),
    (result) => result
  )

// ---------------------------------------------------------------- a face

/** The faces a font has: its words, its bold words and its code. */
const ROLES = ["regular", "bold", "mono"] as const

type Int = number & Brand.Brand<"Int">
const Int = /* @__PURE__ */ Brand.make<Int>((n) => Number.isInteger(n) || "must be a whole number")

type WeightRange = number & Brand.Brand<"FontWeightRange">
const WeightRange = /* @__PURE__ */ Brand.make<WeightRange>((n) => (n >= 1 && n <= 1000) || "a weight is from 1 to 1000")

/**
 * A validated font weight, a whole number from 1 to 1000, built by combining `Int` and `WeightRange` brands.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const FontWeight = /* @__PURE__ */ Brand.all(Int, WeightRange)

/**
 * A validated font weight, a whole number from 1 to 1000.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type FontWeight = Brand.Brand.FromConstructor<typeof FontWeight>

/**
 * A non-empty path to a font file.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type FacePath = string & Brand.Brand<"FacePath">

/**
 * Validates that a font face path is non-empty.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const FacePath = /* @__PURE__ */ Brand.make<FacePath>((path) => path.length > 0 || "a path to a font file")

/**
 * A face of a font, as a command line names it: the face it is, its file, and the weight to read the file at, which
 * picks a weight out of a variable font.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Face = Readonly<{ role: (typeof ROLES)[number]; path: string; weight: number }>

/** What a face is, for a refusal. */
const FACE = "a face is role=path[@weight], its role regular, bold or mono"

/**
 * A face from its words, `role=path[@weight]`, such as `bold=fonts/Geist.woff2@600`, or why they name none. Only a
 * number after the last `@` is a weight, so a path through a scoped package or Bun's store (`.bun/geist@1.9.2/...`) is
 * read whole. A weight left out is 600 for bold and 400 for the others.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const faceOf = (text: string): Result.Result<Readonly<{ role: (typeof ROLES)[number]; path: FacePath; weight: FontWeight }>, string> => {
  const equals = text.indexOf("=")
  const role = equals === -1 ? undefined : ROLES.find((each) => each === text.slice(0, equals))
  if (role === undefined) return Result.fail(`"${text}" is no face: ${FACE}`)
  const rest = text.slice(equals + 1)
  const weighted = /^(.*)@(\d+)$/.exec(rest)
  const rawPath = weighted?.[1] ?? rest
  const rawWeight = weighted === null ? (role === "bold" ? 600 : 400) : Number(weighted[2])
  const path = FacePath.result(rawPath)
  if (Result.isFailure(path)) return Result.fail(`"${text}" names no file: ${FACE}, with a path to a font file`)
  const weight = FontWeight.result(rawWeight)
  if (Result.isFailure(weight)) return Result.fail(`"${text}" has a weight of ${rawWeight}: a weight is from 1 to 1000`)
  return Result.succeed({ role, path: path.success, weight: weight.success })
}
