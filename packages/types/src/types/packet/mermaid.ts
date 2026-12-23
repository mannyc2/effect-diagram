/**
 * Mermaid `packet`: a field a line, its bits from where the one before it ends.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Form"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import { Packet } from "./index.ts"

const lines = /*#__PURE__*/ F.of(Packet)

/** The first bit after the fields so far. */
const next = (cx: { readonly parts: (coll: string) => Iterable<F.Fields> }): number =>
  Number.sumAll(Array.map(Array.fromIterable(cx.parts("fields")), (f) => globalThis.Number(f["bits"])))

/** A field's bits: `0-15`, `16`, or `+8` for the next eight. */
const BITS: F.Piece<{ readonly bits: number }> = {
  re: "(?:(\\d+)(?:\\s*-\\s*(\\d+))?|\\+(\\d+))",
  read: (to, [first, last, count], cx) => {
    const at = next(cx)
    const start = globalThis.Number(first ?? at)
    const end = count === undefined ? globalThis.Number(last ?? first) : at + globalThis.Number(count) - 1
    const span = start === end ? `${start}` : `${start}-${end}`
    if (end < start) return cx.fail(`the field ${span} ends before it starts`)
    if (start !== at) return cx.fail(`the field ${span} does not start where the one before it ends, at bit ${at}`)
    to["bits"] = end - start + 1
  },
  write: ({ bits }, out) => {
    const at = next(out)
    return bits === 1 ? `${at}` : `${at}-${at + globalThis.Number(bits) - 1}`
  }
}

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "packet",
  aliases: ["packet-beta"],
  expects: "a field, such as 0-15: \"Source Port\", or a title",
  lines: R.descrLines,
  statements: [
    K.meta("front"),
    lines.add("fields", F.line`${BITS}: ${F.text("label", K.QUOTED)}`, {
      id: (f) => R.slug(globalThis.String(f["label"]))
    })
  ],
  config: {
    section: "packet",
    keys: { bitsPerRow: "bitsPerRow", bitWidth: "bitWidth", showBits: "showBits", bitOrder: "bitOrder" }
  }
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Packet, grammar)
