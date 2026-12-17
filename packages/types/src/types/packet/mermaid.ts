/**
 * Packet, part 4 of 4: the Mermaid grammar and codec. `packet` (or `packet-beta`), bit-range fields starting at bit 0,
 * `title`/`accTitle`/`accDescr`, and `config.packet` front matter.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/packet/parser.ts), Copyright (c) 2026 kepano, MIT License; the
 * licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as M from "@effect-diagram/core/kit/Model"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { Packet } from "./index.ts"
import type { Packet as Model } from "./model.ts"

const FIELD = /^(?:(\d+)(?:\s*-\s*(\d+))?|\+(\d+))\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')$/

/** A label's one escape besides `\x` for `x`: `\n`, a line break. */
const NEWLINE: Readonly<Record<string, string>> = { n: "\n" }

const line = /*#__PURE__*/ R.stmt<Model>((m, raw, cx) => {
  const t = String.trim(raw)
  const meta = R.readMeta(m, t)
  if (meta !== undefined) return meta
  const [, from, to, plus, quoted] = FIELD.exec(t) ?? []
  if (quoted === undefined) return cx.fail("expected a field, such as 0-15: \"Source Port\", or a title")
  const next = Number.sumAll(Array.map(m.fields, (f) => f.bits))
  const start = plus === undefined ? globalThis.Number(from) : next
  const end = plus === undefined ? globalThis.Number(to ?? from) : next + globalThis.Number(plus) - 1
  const span = start === end ? `${start}` : `${start}-${end}`
  if (end < start) return cx.fail(`the field ${span} ends before it starts`)
  if (start !== next) return cx.fail(`the field ${span} does not start where the one before it ends, at bit ${next}`)
  const label = R.unescape(String.slice(quoted, 1, -1), NEWLINE)
  const id = R.uniqueId(new Set(Array.map(m.fields, (f) => f.id)), label)
  return { ...m, fields: [...m.fields, { id, label, bits: end - start + 1 }] }
})

/** The packet grammar: the header, then a field a line from bit 0. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "packet",
  aliases: ["packet-beta"],
  empty: () => ({ fields: [] }),
  header: /*#__PURE__*/ R.header("packet-beta", "packet"),
  patterns: [line],
  front: {
    section: "packet",
    fields: {
      bitsPerRow: /*#__PURE__*/ R.num("bitsPerRow", /*#__PURE__*/ M.bounds(Packet, "bitsPerRow", { round: "floor" })),
      bitWidth: /*#__PURE__*/ R.num("bitWidth", /*#__PURE__*/ M.bounds(Packet, "bitWidth")),
      showBits: /*#__PURE__*/ R.bool("showBits"),
      bitOrder: /*#__PURE__*/ R.oneOf("bitOrder", ["ascending", "descending"] as const)
    },
    write: R.plainFront
  },
  write: (m, w, report) =>
    w.block("packet", () => {
      const given = new Set<string>()
      let at = 0
      for (const f of m.fields) {
        const start = at
        const end = at + f.bits - 1
        at = end + 1
        R.checkId(R.uniqueId(given, f.label), f.id, "fields", report)
        w.line(`${start === end ? start : `${start}-${end}`}: ${R.escapeQuote(f.label)}`)
      }
    })
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Packet, grammar)
