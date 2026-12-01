/**
 * How wide a string is at a size and style, with no DOM. A measure has two sources:
 *
 * - **A table of widths** made from a font file by `scripts/font-table.ts`: each character's advance and the
 *   font's kerning. `DEFAULT` is Geist's, the font the site and `Svg.render` set words in, and it needs nothing
 *   from the runtime, so a layout made on a server or at build has the sizes the browser will draw. A page set in
 *   another font passes its own `measure` to a draw, any function from a run of text and its font to its width.
 * - **The DOM**, after the fact. The board measures each card it drew and sends the sizes as its `Measured`
 *   Message; they reach a layout as `sizes`, a node's least size by its id, and the box is drawn at the larger of
 *   the two. That is data the page hands in, so the layout stays a pure function of it, and a diagram whose widths
 *   the table got right moves nothing when the board measures.
 */
import * as Geist from "./fonts/Geist.ts"

export type Font = Readonly<{
  size: number
  /** 400 is regular, 600 the library's bold. */
  weight?: number | undefined
  italic?: boolean | undefined
  mono?: boolean | undefined
}>

/** The width of a string, in pixels, in the font given. */
export type Measure = (text: string, font: Font) => number

/**
 * A font's kerning by class, as the font itself keeps it: a pair's adjustment is
 * `values[left[a] * columns + right[b]]`, in font units. A character with no class is class 0, which kerns
 * with nothing.
 */
export type Kerning = Readonly<{
  left: Readonly<Record<number, number>>
  right: Readonly<Record<number, number>>
  /** How many right classes there are, counting class 0. */
  columns: number
  values: ReadonlyArray<number>
}>

/**
 * A font's advance widths at one weight, as `scripts/font-table.ts` writes them from a font file: units per
 * em, the width of each character by its code point, the width of any other, and kerning where the font has it.
 */
export type Table = Readonly<{
  family: string
  /** The weight the widths were read at: 400 for regular. */
  weight?: number | undefined
  unitsPerEm: number
  widths: Readonly<Record<number, number>>
  fallback: number
  /** The width of an arrow or a sign the table lacks: nine tenths of an em when left out, the fallback's in a monospaced font. */
  symbol?: number | undefined
  kerning?: Kerning | undefined
}>

export type Tables = Readonly<{ regular: Table; bold?: Table | undefined; mono?: Table | undefined }>

/** Chinese, Japanese and Korean characters and full-width forms, an em wide in any font that has them. */
const isWide = (code: number): boolean =>
  (code >= 0x1100 && code <= 0x115f) || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3)
  || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe4f) || (code >= 0xff00 && code <= 0xff60)
  || (code >= 0xffe0 && code <= 0xffe6) || (code >= 0x1f300 && code <= 0x1faff) || (code >= 0x20000 && code <= 0x3fffd)

/**
 * Arrows, math signs, shapes and dingbats. A font's Latin subset often lacks them, and the system font a
 * browser falls back to draws most of them about nine tenths of an em wide.
 */
const isSymbol = (code: number): boolean => (code >= 0x2190 && code <= 0x23ff) || (code >= 0x25a0 && code <= 0x27bf) || (code >= 0x2b00 && code <= 0x2bff)

/** Combining marks, joiners and variation selectors, which take no room of their own. */
const isZeroWidth = (code: number): boolean =>
  code === 0xad || (code >= 0x300 && code <= 0x36f) || (code >= 0x200b && code <= 0x200f) || (code >= 0xfe00 && code <= 0xfe0f)
  || code === 0xfeff || code < 32

/** A table made ready to read fast: plain arrays for the common characters, the pairs' classes beside them. */
type Compiled = Readonly<{
  unitsPerEm: number
  low: Float64Array
  high: ReadonlyMap<number, number>
  fallback: number
  symbol: number
  leftLow: Uint16Array | undefined
  rightLow: Uint16Array | undefined
  leftHigh: ReadonlyMap<number, number>
  rightHigh: ReadonlyMap<number, number>
  columns: number
  values: ReadonlyArray<number>
}>

const LOW = 0x250

const compile = (table: Table): Compiled => {
  const low = new Float64Array(LOW).fill(Number.NaN)
  const high = new Map<number, number>()
  for (const [key, width] of Object.entries(table.widths)) {
    const code = Number(key)
    if (code < LOW) low[code] = width
    else high.set(code, width)
  }
  const kerning = table.kerning
  const split = (classes: Readonly<Record<number, number>> | undefined) => {
    if (classes === undefined) return [undefined, new Map<number, number>()] as const
    const lowClasses = new Uint16Array(LOW)
    const highClasses = new Map<number, number>()
    for (const [key, value] of Object.entries(classes)) {
      const code = Number(key)
      if (code < LOW) lowClasses[code] = value
      else highClasses.set(code, value)
    }
    return [lowClasses, highClasses] as const
  }
  const [leftLow, leftHigh] = split(kerning?.left)
  const [rightLow, rightHigh] = split(kerning?.right)
  return {
    unitsPerEm: table.unitsPerEm,
    low,
    high,
    fallback: table.fallback,
    symbol: table.symbol ?? table.unitsPerEm * 0.9,
    leftLow,
    rightLow,
    leftHigh,
    rightHigh,
    columns: kerning?.columns ?? 0,
    values: kerning?.values ?? []
  }
}

/** A string's width in the table's font units. */
const unitsOf = (table: Compiled, text: string): number => {
  let units = 0
  let left = 0
  for (let index = 0; index < text.length; index++) {
    let code = text.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      code = text.codePointAt(index) ?? code
      index++
    }
    let width: number
    if (code < LOW) {
      width = table.low[code] ?? Number.NaN
      if (Number.isNaN(width)) width = isZeroWidth(code) ? 0 : table.fallback
    } else {
      width = table.high.get(code)
        ?? (isZeroWidth(code) ? 0 : isWide(code) ? table.unitsPerEm : isSymbol(code) ? table.symbol : table.fallback)
    }
    units += width
    if (table.leftLow !== undefined && table.rightLow !== undefined) {
      const right = code < LOW ? (table.rightLow[code] ?? 0) : (table.rightHigh.get(code) ?? 0)
      if (left !== 0 && right !== 0) units += table.values[left * table.columns + right] ?? 0
      left = code < LOW ? (table.leftLow[code] ?? 0) : (table.leftHigh.get(code) ?? 0)
    }
  }
  return units
}

/** The string's width at a size in one table's font. */
const widthIn = (table: Compiled, text: string, size: number): number => (unitsOf(table, text) / table.unitsPerEm) * size

/**
 * Widths from font tables: the mono one for code, and for words between the regular weight and the bold one,
 * the width between theirs, as a variable font draws them. With no bold table, bold is the regular width and a
 * twenty-fifth more. The tables are made ready to read when the measure is made, once for every string it measures.
 */
export const table = (tables: Tables): Measure => {
  const regular = compile(tables.regular)
  const bold = tables.bold === undefined ? undefined : compile(tables.bold)
  const mono = tables.mono === undefined ? undefined : compile(tables.mono)
  const from = tables.regular.weight ?? 400
  const to = tables.bold?.weight ?? 600
  return (text, font) => {
    if (font.mono === true && mono !== undefined) return widthIn(mono, text, font.size)
    const weight = font.weight ?? 400
    if (weight <= from) return widthIn(regular, text, font.size)
    if (bold === undefined) {
      const width = widthIn(regular, text, font.size)
      return weight >= 600 ? width * 1.04 : width
    }
    if (weight >= to) return widthIn(bold, text, font.size)
    const share = (weight - from) / (to - from)
    return widthIn(regular, text, font.size) * (1 - share) + widthIn(bold, text, font.size) * share
  }
}

// ---------------------------------------------------------------- writing a table small

/** Kerning by class from pairs of characters, `"left,right"` to the adjustment: the classes are the rows and columns that are the same. */
export const kerningOf = (pairs: ReadonlyMap<string, number>): Kerning => {
  const lefts = new Set<number>()
  const rights = new Set<number>()
  for (const key of pairs.keys()) {
    const parts = key.split(",")
    lefts.add(Number(parts[0]))
    rights.add(Number(parts[1]))
  }
  const leftList = [...lefts].sort((a, b) => a - b)
  const rightList = [...rights].sort((a, b) => a - b)
  const classesBy = (list: ReadonlyArray<number>, signature: (code: number) => string): Record<number, number> => {
    const seen = new Map<string, number>()
    const classes: Record<number, number> = {}
    for (const code of list) {
      const key = signature(code)
      let index = seen.get(key)
      if (index === undefined) {
        index = seen.size + 1
        seen.set(key, index)
      }
      classes[code] = index
    }
    return classes
  }
  const right = classesBy(rightList, (code) => leftList.map((left) => pairs.get(`${left},${code}`) ?? 0).join(","))
  const columns = Math.max(0, ...Object.values(right)) + 1
  const rightOf = new Map<number, number>()
  for (const code of rightList) if (!rightOf.has(right[code] ?? 0)) rightOf.set(right[code] ?? 0, code)
  const row = (code: number): ReadonlyArray<number> =>
    Array.from({ length: columns }, (_, column) => (column === 0 ? 0 : (pairs.get(`${code},${rightOf.get(column)}`) ?? 0)))
  const left = classesBy(leftList, (code) => row(code).join(","))
  const rows = Math.max(0, ...Object.values(left)) + 1
  const values = new Array<number>(rows * columns).fill(0)
  for (const code of leftList) {
    const cells = row(code)
    const index = left[code] ?? 0
    for (let column = 0; column < columns; column++) values[index * columns + column] = cells[column] ?? 0
  }
  return { left, right, columns, values }
}

/** A table as a module writes it: its characters as ranges, every number in base 36, signed ones offset. */
export type Packed = Readonly<{
  family: string
  weight?: number | undefined
  unitsPerEm: number
  fallback: number
  symbol?: number | undefined
  /** The characters, as ranges of code points: `32-126,160-255,8211`. */
  codes: string
  /** Each character's width, in its order, as base-36 numbers of `digits` digits each. */
  widths: string
  digits: number
  kerning?: Readonly<{ left: string; right: string; columns: number; values: string; offset: number }> | undefined
}>

const codesOf = (ranges: string): ReadonlyArray<number> =>
  ranges === ""
    ? []
    : ranges.split(",").flatMap((part) => {
      const parts = part.split("-")
      const from = Number(parts[0])
      const to = parts[1] === undefined ? from : Number(parts[1])
      return Array.from({ length: to - from + 1 }, (_, i) => from + i)
    })

const decode = (text: string, digits: number): ReadonlyArray<number> =>
  Array.from({ length: text.length / digits }, (_, i) => parseInt(text.slice(i * digits, i * digits + digits), 36))

const decodeTagged = (text: string): ReadonlyArray<number> => {
  const colon = text.indexOf(":")
  return decode(text.slice(colon + 1), Number(text.slice(0, colon)))
}

/** A table from what `pack` wrote. */
export const unpack = (packed: Packed): Table => {
  const codes = codesOf(packed.codes)
  const widths = decode(packed.widths, packed.digits)
  const record = (numbers: ReadonlyArray<number>): Record<number, number> => {
    const out: Record<number, number> = {}
    codes.forEach((code, index) => {
      const value = numbers[index] ?? 0
      if (value !== 0) out[code] = value
    })
    return out
  }
  const kerning = packed.kerning
  return {
    family: packed.family,
    ...(packed.weight === undefined ? {} : { weight: packed.weight }),
    unitsPerEm: packed.unitsPerEm,
    fallback: packed.fallback,
    ...(packed.symbol === undefined ? {} : { symbol: packed.symbol }),
    widths: Object.fromEntries(codes.map((code, index) => [code, widths[index] ?? packed.fallback])),
    ...(kerning === undefined
      ? {}
      : {
        kerning: {
          left: record(decodeTagged(kerning.left)),
          right: record(decodeTagged(kerning.right)),
          columns: kerning.columns,
          values: decodeTagged(kerning.values).map((value) => value - kerning.offset)
        }
      })
  }
}

// NOTE: Geist's measure is made the first time it measures, and kept. Unpacking its three tables takes about 1.3 ms,
// more than loading this module, so a program that loads the package and never measures pays nothing for them. No
// caller can tell: the measure kept measures as one made fresh.
let geistMeasure: Measure | undefined

/** Geist's widths and kerning, regular, bold and mono, read from the font files the site serves. */
export const geist: Measure = (text, font) => {
  geistMeasure ??= table({ regular: unpack(Geist.regular), bold: unpack(Geist.bold), mono: unpack(Geist.mono) })
  return geistMeasure(text, font)
}

/** The measure a layout uses when it's given none: Geist's table. */
export const DEFAULT: Measure = geist
