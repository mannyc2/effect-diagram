/**
 * Packet, part 4 of 4: the Mermaid grammar and codec. `packet` (or `packet-beta`), then a field a line, each starting
 * where the one before ends: `0-15: "Source Port"`, `106: "URG"` (one bit) or `+16: "Window"` (the next 16 bits);
 * `title`, `accTitle:` and `accDescr:` (a line, or `{ ... }`). Front matter's `config.packet` gives `bitsPerRow` (up
 * to 4096), `bitWidth` (up to 1024), `showBits` and `bitOrder`.
 *
 * Ids: the label made a part id (characters other than letters, digits, `_`, `.` and `-` become `_`; a repeat gets
 * `_2`, `_3`). The text has no ids, so the writer cannot keep a model's own.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/packet/parser.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Packet } from "./index.ts"
import type { Packet as Model } from "./model.ts"

type P = Grammar.Pattern<Model>

const FIELD = /^(?:(\d+)(?:\s*-\s*(\d+))?|\+(\d+))\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')$/
const META = /^(?:title\s+(.*)|accTitle\s*:\s*(.*)|accDescr\s*(?::\s*(.*)|\{([^}]*)\}))$/s
const slug = (s: string): string => s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-/, "_") || "_"
/** The id the reader gives a label: its part id, `_2` and on for a repeat. */
const idOf = (label: string, taken: (id: string) => boolean) => {
  let id = slug(label)
  for (let k = 2, first = id; taken(id); k++) id = `${first}_${k}`
  return id
}

const header: P = { pattern: "{kw}", slots: { kw: { _tag: "Word", of: ["packet-beta", "packet"] } }, read: (m) => m }

const line: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v) => {
    const t = String(v["s"] ?? "").trim()
    const meta = META.exec(t)
    if (meta !== null) {
      const [, title, acc, said, block] = meta
      return title !== undefined || acc !== undefined
        ? { ...m, title: (title ?? acc ?? "").trim() }
        : { ...m, description: (said ?? block ?? "").trim().replace(/\n\s+/g, "\n") }
    }
    const [, from, to, plus, quoted] = FIELD.exec(t) ?? []
    if (quoted === undefined) throw new Error("expected a field, such as 0-15: \"Source Port\", or a title")
    const next = m.fields.reduce((s, f) => s + f.bits, 0)
    const start = plus === undefined ? Number(from) : next
    const end = plus === undefined ? Number(to ?? from) : next + Number(plus) - 1
    const span = start === end ? `${start}` : `${start}-${end}`
    if (end < start) throw new Error(`the field ${span} ends before it starts`)
    if (start !== next) throw new Error(`the field ${span} does not start where the one before it ends, at bit ${next}`)
    const label = quoted.slice(1, -1).replace(/\\(.)/g, (_, c: string) => (c === "n" ? "\n" : c))
    const id = idOf(label, (id) => m.fields.some((f) => f.id === id))
    return { ...m, fields: [...m.fields, { id, label, bits: end - start + 1 }] }
  }
}

const quote = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n")}"`

/** The packet grammar: the header, then a field a line from bit 0. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "packet",
  aliases: ["packet-beta"],
  empty: () => ({ fields: [] }),
  patterns: [header, line],
  readFront: (m, path, value) => {
    const key = path.startsWith("config.packet.") ? path.slice(14) : ""
    const n = typeof value === "number" && value >= 1 ? value : undefined
    if (key === "bitsPerRow" && n !== undefined) return { ...m, bitsPerRow: Math.floor(Math.min(n, 4096)) }
    if (key === "bitWidth" && n !== undefined) return { ...m, bitWidth: Math.min(n, 1024) }
    if (key === "showBits" && typeof value === "boolean") return { ...m, showBits: value }
    return key === "bitOrder" && (value === "ascending" || value === "descending")
      ? { ...m, bitOrder: value }
      : undefined
  },
  writeFront: (m) => {
    const config = {
      ...(m.bitsPerRow === undefined ? {} : { bitsPerRow: m.bitsPerRow }),
      ...(m.bitWidth === undefined ? {} : { bitWidth: m.bitWidth }),
      ...(m.showBits === undefined ? {} : { showBits: m.showBits }),
      ...(m.bitOrder === undefined ? {} : { bitOrder: m.bitOrder })
    }
    return {
      ...(m.title === undefined ? {} : { title: m.title }),
      ...(m.description === undefined ? {} : { description: m.description }),
      ...(Object.keys(config).length === 0 ? {} : { config: { packet: config } })
    }
  },
  rows: (m, report) => {
    const given = new Set<string>()
    let at = 0
    const fields = m.fields.map((f) => {
      const [start, end] = [at, at + f.bits - 1]
      at = end + 1
      const id = idOf(f.label, (id) => given.has(id))
      given.add(id)
      if (id !== f.id) {
        report({ code: "lossy", severity: "warning", at: `/fields/${f.id}`, message: `${f.id} reads back as ${id}` })
      }
      return { pattern: line, values: { s: `${start === end ? start : `${start}-${end}`}: ${quote(f.label)}` } }
    })
    return [{ pattern: header, values: { kw: "packet" }, children: fields }]
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Packet, grammar)
