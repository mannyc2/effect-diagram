/**
 * Mermaid's `packet` text as a packet, and a packet back as Mermaid. Reading takes `packet` or `packet-beta`,
 * a title as a `title` line or front matter, fields as `0-15: "Label"`, `106: "Label"` or `+16: "Label"` (the
 * next 16 bits), and `bitsPerRow`, `bitWidth`, `showBits` and `bitOrder` from the config. Fields must follow each other
 * from bit 0 with no gap. `accTitle` and `accDescr` are read and left out.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/packet/parser.ts, src/diagrams/packet/model.ts), Copyright (c)
 * 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Field, Model } from "../types/Packet.ts"
import { type as packet } from "../types/Packet.ts"
import * as T from "../internal/mermaid/Tokenizer.ts"
import { LANGIUM_TITLE, read as readSource, titled } from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

const enum K {
  packetBeta,
  packet,
  dash,
  plus,
  colon,
  accDescr,
  accTitle,
  title,
  int,
  string,
  newline
}

const TOKENS: ReadonlyArray<T.TokenType> = [
  { name: "packet-beta", pattern: "packet-beta" },
  T.keyword("packet"),
  { name: "-", pattern: "-", longer: [T.YAML] },
  { name: "+", pattern: "+" },
  { name: ":", pattern: ":" },
  T.ACC_DESCR,
  T.ACC_TITLE,
  T.TITLE,
  { name: "INT", pattern: /0|[1-9][0-9]*(?!\.)/y },
  T.STRING,
  T.NEWLINE,
  T.WHITESPACE,
  T.YAML,
  T.DIRECTIVE,
  T.SINGLE_LINE_COMMENT
]

type Block = { at: number; start?: number; end?: number; bits?: number; label: string }

/** The packet's section of the config: a row's bits and a bit's width, each at least 1, up to 4096 and 1024. */
const PACKET = /* @__PURE__ */ ConfigSection.make("packet", {
  bitsPerRow: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(1)),
  bitWidth: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(1)),
  showBits: Schema.Boolean,
  bitOrder: Schema.Literals(["ascending", "descending"])
})

/**
 * Mermaid's `packet` or `packet-beta`, read into the packet's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: packet,
  keywords: [["packet", /^\s*packet(-beta)?/]],
  decode: (text) => {
    const source = readSource(text)
    return T.stopped(source, "packet-syntax", "Write each field as `0-15: \"Label\"`, one to a line, after a line that says `packet`", (src) => {
      const tokens = T.tokenize(src, TOKENS, T.OUTLINE)
      if (Result.isFailure(tokens)) return Result.fail(tokens.failure)
      const r = new T.Cursor(tokens.success, TOKENS, T.OUTLINE)
      let title = ""
      const blocks: Array<Block> = []
      const endOfLine = (): void => {
        if (r.kind === -1) return
        if (r.kind !== K.newline) {
          r.fail("a line break or the end of the text")
          return
        }
        while (r.kind === K.newline) r.i++
      }
      while (r.kind === K.newline) r.i++
      if (!r.accept(K.packetBeta)) r.expect(K.packet)
      while (r.kind !== -1) {
        switch (r.kind) {
          case K.newline:
            r.i++
            break
          case K.accDescr:
            r.take()
            endOfLine()
            break
          case K.accTitle:
            r.take()
            endOfLine()
            break
          case K.title:
            title = T.titleValue(r.take())
            endOfLine()
            break
          case K.int:
          case K.plus: {
            const block: Block = { at: r.start(), label: "" }
            if (r.accept(K.plus)) block.bits = Number(r.expect(K.int))
            else {
              block.start = Number(r.take())
              if (r.accept(K.dash)) block.end = Number(r.expect(K.int))
            }
            r.expect(K.colon)
            block.label = T.stringValue(r.expect(K.string))
            blocks.push(block)
            endOfLine()
            break
          }
          default:
            r.fail("a field, a title, or a line break")
        }
      }
      if (r.error !== undefined) return Result.fail(r.error)
      const config = PACKET(source.config)
      const fields: Array<Field> = []
      let last = -1
      for (const block of blocks) {
        let { start, end, bits } = block
        if (start !== undefined && end !== undefined && end < start) {
          return Result.fail(T.unread(block.at, `The field ${start}-${end} ends before it starts, and a field's end can't be less than its start`))
        }
        start ??= last + 1
        if (start !== last + 1) {
          return Result.fail(T.unread(block.at, `The field ${start}-${end ?? start} doesn't start where the one before it ended, which is bit ${last + 1}`))
        }
        if (bits === 0) return Result.fail(T.unread(block.at, `The field at bit ${start} takes 0 bits, and a field takes at least 1`))
        end ??= start + (bits ?? 1) - 1
        bits ??= end - start + 1
        last = end
        fields.push({ label: block.label, bits: end - start + 1 })
      }
      return Result.succeed<Model>({
        title: title || source.title || "",
        bitsPerRow: Math.floor(Math.min(config.bitsPerRow ?? 32, 4096)),
        ...(config.bitWidth === undefined ? {} : { bitWidth: Math.min(config.bitWidth, 1024) }),
        showBits: config.showBits !== false,
        bitOrder: config.bitOrder ?? "ascending",
        fields
      })
    })
  },
  encode: Reader.always((model) => {
    const quote = (label: string): string => `"${label.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n")}"`
    const config = [
      model.bitsPerRow === 32 ? "" : `    bitsPerRow: ${model.bitsPerRow}`,
      model.bitWidth === undefined ? "" : `    bitWidth: ${model.bitWidth}`,
      model.showBits ? "" : "    showBits: false",
      model.bitOrder === "descending" ? "    bitOrder: descending" : ""
    ].filter((line) => line !== "")
    const title = titled(model.title, LANGIUM_TITLE, config.length === 0 ? [] : ["config:", "  packet:", ...config])
    const lines = [...title.front, "packet"]
    if (title.line !== undefined) lines.push(`title ${title.line}`)
    let at = 0
    for (const field of model.fields) {
      const end = at + field.bits - 1
      lines.push(`${at === end ? at : `${at}-${end}`}: ${quote(field.label)}`)
      at = end + 1
    }
    return `${lines.join("\n")}\n`
  })
})
