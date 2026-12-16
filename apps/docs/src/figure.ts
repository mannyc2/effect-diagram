/**
 * Header figures as RFCs draw them, read into fields: the examples that draw a protocol's header write their text
 * from the RFC's own figure, committed under `examples/data`, so a field's width is the figure's and not a copy.
 */
import * as Array from "effect/Array"
import * as String from "effect/String"

/** One field of a header, in order from bit 0. */
export interface Field {
  readonly label: string
  readonly bits: number
}

const rule = /^\s*\+(?:-\+)+\s*$/

/**
 * The fields of a figure in RFC 791's style: `+-+-+` rules between rows, `|` between fields, two characters a bit,
 * each row 32 bits. A field's words are joined across the lines of its row (`Data` `Offset`), letters written down a
 * column into one word (`C` `W` `R`). A row edged with `:` (data of no fixed length) ends the header. Throws when a
 * row does not fill 32 bits.
 */
export const fields = (text: string): ReadonlyArray<Field> => {
  const lines = String.split(text, "\n")
  const rules = Array.flatMap(lines, (line, i) => (rule.test(line) ? [i] : []))
  const out: Array<Field> = []
  for (const [k, at] of rules.slice(0, -1).entries()) {
    const rows = lines.slice(at + 1, rules[k + 1])
    const first = rows[0]
    if (first === undefined || Array.some(rows, (r) => String.includes(r, ":"))) break
    const bars = Array.flatMap(Array.fromIterable(first), (c, i) => (c === "|" ? [i] : []))
    const span = ((bars[bars.length - 1] ?? 0) - (bars[0] ?? 0)) / 2
    if (span !== 32) throw new Error(`a row of the figure holds ${span} bits, not 32: ${String.trim(first)}`)
    for (const [b, from] of bars.slice(0, -1).entries()) {
      const to = bars[b + 1] ?? from
      const words = Array.filter(Array.map(rows, (r) => String.trim(String.slice(r, from + 1, to))), (w) => w !== "")
      if (words.length === 0) throw new Error(`a field of the figure has no name: ${String.trim(first)}`)
      out.push({
        label: Array.join(words, Array.every(words, (w) => w.length === 1) ? "" : " "),
        bits: (to - from) / 2
      })
    }
  }
  return out
}

/** Mermaid's packet lines for fields in order from bit 0: `0-3: "Version"`, a one-bit field as `106: "URG"`. */
export const packetLines = (list: ReadonlyArray<Field>): ReadonlyArray<string> => {
  let bit = 0
  return Array.map(list, (f) => {
    const from = bit
    const to = bit + f.bits - 1
    bit += f.bits
    return `  ${from === to ? from : `${from}-${to}`}: "${f.label}"`
  })
}
