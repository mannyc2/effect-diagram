/** A measure of one unit a character, and small font files written byte by byte, that the tests of this package share. */
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as String from "effect/String"

/** A code point each, however many UTF-16 units it takes. */
export const length = (text: string): number => Array.length(Array.fromIterable(text))

/** A table of one unit a character: at size 1 a line is as wide as it has characters. */
export const unit: Text.Table = { unitsPerEm: 1, ascent: 1, descent: 0, advance: () => 1, kern: () => 0 }

/** The font `unit` measures. */
export const one: Text.Font = { family: "one", size: 1 }

/** The measure of one unit a character. */
export const measureOne: Text.Measure = Text.fromTables(new Map([["one", unit]]))

const u16 = (n: number): ReadonlyArray<number> => [(n >>> 8) & 255, n & 255]
const u32 = (n: number): ReadonlyArray<number> => [...u16(n >>> 16), ...u16(n & 0xffff)]
const words = (ns: ReadonlyArray<number>): ReadonlyArray<number> => Array.flatMap(ns, u16)
const tagBytes = (tag: string): ReadonlyArray<number> =>
  Array.makeBy(4, (i) => Option.getOrElse(String.charCodeAt(tag, i), () => 32))

/** A segment of a format 4 subtable: its code points, and either a delta or the glyph ids it lists. */
export interface Segment {
  readonly start: number
  readonly end: number
  readonly delta?: number
  readonly ids?: ReadonlyArray<number>
}

/** A format 4 `cmap` subtable, as the OpenType specification lays it out. */
export const format4 = (segments: ReadonlyArray<Segment>): ReadonlyArray<number> => {
  const count = segments.length
  const ids = Array.flatMap(segments, (s) => s.ids ?? [])
  const ranges = Array.map(segments, (s, i) => {
    if (s.ids === undefined) return 0
    const before = Array.flatMap(Array.take(segments, i), (p) => p.ids ?? []).length
    // From this `idRangeOffset` word to the segment's first id in the array after all of them.
    return 2 * (count - i + before)
  })
  const body = words([
    count * 2,
    0,
    0,
    0,
    ...Array.map(segments, (s) => s.end),
    0,
    ...Array.map(segments, (s) => s.start),
    ...Array.map(segments, (s) => (s.delta ?? 0) & 0xffff),
    ...ranges,
    ...ids
  ])
  return [...words([4, body.length + 6, 0]), ...body]
}

/** A format 12 `cmap` subtable: groups of `[first code point, last code point, first glyph]`. */
export const format12 = (groups: ReadonlyArray<readonly [number, number, number]>): ReadonlyArray<number> => [
  ...words([12, 0]),
  ...u32(16 + 12 * groups.length),
  ...u32(0),
  ...u32(groups.length),
  ...Array.flatMap(groups, (group) => Array.flatMap(group, u32))
]

/** A `cmap` subtable under its platform and encoding. */
export interface Subtable {
  readonly platform: number
  readonly encoding: number
  readonly bytes: ReadonlyArray<number>
}

/** A `cmap` table of these subtables, one after the other behind its directory. */
export const cmapOf = (subtables: ReadonlyArray<Subtable>): ReadonlyArray<number> => {
  const head = 4 + 8 * subtables.length
  const records = Array.flatMap(subtables, (s, i) => {
    const before = Array.flatMap(Array.take(subtables, i), (p) => p.bytes).length
    return [...words([s.platform, s.encoding]), ...u32(head + before)]
  })
  return [...words([0, subtables.length]), ...records, ...Array.flatMap(subtables, (s) => s.bytes)]
}

/** A font file of these tables, one after the other behind the table directory. */
export const sfnt = (tables: ReadonlyArray<readonly [string, ReadonlyArray<number>]>, tag = 0x00010000): Uint8Array => {
  const head = 12 + 16 * tables.length
  const records = Array.flatMap(tables, ([name, bytes], i) => {
    const before = Array.flatMap(Array.take(tables, i), ([, b]) => b).length
    return [...tagBytes(name), ...u32(0), ...u32(head + before), ...u32(bytes.length)]
  })
  return Uint8Array.from([
    ...u32(tag),
    ...words([tables.length, 0, 0, 0]),
    ...records,
    ...Array.flatMap(tables, ([, bytes]) => bytes)
  ])
}

/** What a small face is made of; every table is as short as the parser may read it. */
export interface Face {
  readonly unitsPerEm?: number
  readonly ascent?: number
  readonly descent?: number
  /** `numberOfHMetrics`, when it is not the number of advances. */
  readonly metrics?: number
  readonly advances?: ReadonlyArray<number>
  readonly cmap?: ReadonlyArray<number>
  readonly tag?: number
  /** Tables to put in the place of the made ones; `undefined` leaves a table out. */
  readonly tables?: Readonly<Record<string, ReadonlyArray<number> | undefined>>
}

/** `A` is glyph 1 and `B` glyph 2. */
export const ab = cmapOf([{ platform: 3, encoding: 1, bytes: format4([{ start: 65, end: 66, delta: -64 }]) }])

/** The tables of a face: 100 units an em, glyph 0 five tenths of it wide, `A` six and `B` seven. */
export const tablesOf = (face: Face = {}): ReadonlyArray<readonly [string, ReadonlyArray<number>]> => {
  const advances = face.advances ?? [50, 60, 70]
  const made: ReadonlyArray<readonly [string, ReadonlyArray<number>]> = [
    ["head", [...Array.replicate(0, 18), ...u16(face.unitsPerEm ?? 100)]],
    [
      "hhea",
      [
        ...u32(0x00010000),
        ...words([(face.ascent ?? 80) & 0xffff, (face.descent ?? -20) & 0xffff]),
        ...Array.replicate(0, 26),
        ...u16(face.metrics ?? advances.length)
      ]
    ],
    ["hmtx", Array.flatMap(advances, (a) => words([a, 0]))],
    ["cmap", face.cmap ?? ab]
  ]
  return Array.flatMap(made, ([name, bytes]) => {
    if (face.tables === undefined || !(name in face.tables)) return [[name, bytes] as const]
    const own = face.tables[name]
    return own === undefined ? [] : [[name, own] as const]
  })
}

/** The bytes of a small face. */
export const font = (face: Face = {}): Uint8Array => sfnt(tablesOf(face), face.tag)
