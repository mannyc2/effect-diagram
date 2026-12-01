/**
 * Mermaid's `sankey` (or `sankey-beta`) as a model, and a model back as Mermaid: one `source,target,value`
 * row for each flow, a field in double quotes when it holds a comma (a quote inside doubled), and blank
 * lines and `%%` comments between them. Front matter's `config.sankey` gives the size (`width`, `height`,
 * `nodeWidth`, `nodePadding`), `showValues`, `prefix` and `suffix`, `labelStyle: outlined`, `nodeAlignment`,
 * `linkColor` and `nodeColors`. A name's blanks at its ends are dropped, as Mermaid does.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/sankey/parser.ts, lexer.ts, render.ts's options),
 * Copyright (c) 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Array, Result, Schema } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Link, Model } from "../types/Sankey.ts"
import { ALIGNMENTS, type as sankey } from "../types/Sankey.ts"
import { isSpace } from "../internal/mermaid/Chars.ts"
import * as Jison from "../internal/mermaid/Jison.ts"
import * as Run from "../internal/mermaid/chart/Run.ts"
import { type Unread, unread } from "../internal/mermaid/Tokenizer.ts"
import * as Source from "./Source.ts"
import * as ConfigSection from "./ConfigSection.ts"
import * as Grammar from "./Grammar.ts"

/** A blank inside a row: any of the spaces `\s` reads but a line break. */
const isBlank = (c: number): boolean => c !== 10 && c !== 13 && isSpace(c)

const INVALID_XML = /[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/u

/** The text with its numeric entities as characters, which is what Mermaid checks a name's characters of. */
const decoded = (text: string): string =>
  text.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+));/g, (match, dec?: string, hex?: string) => {
    const code = dec !== undefined ? Number(dec) : parseInt(hex ?? "", 16)
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : match
  })

type Prepared = Readonly<{ text: string; origin: ReadonlyArray<number> }>

/**
 * The text the grammar reads: blanks at the edges of each row dropped outside quotes, runs of line breaks one
 * line break, and the whole trimmed; with, for each character kept, where it was in the text given.
 */
const prepare = (text: string): Prepared => {
  const removed = new Uint8Array(text.length)
  let end = text.length
  while (end > 0 && isBlank(text.charCodeAt(end - 1))) end--
  for (let i = end; i < text.length; i++) removed[i] = 1
  let quoted = false
  for (let i = 0; i < end; ) {
    const c = text.charCodeAt(i)
    if (quoted) {
      if (c === 34) {
        if (i + 1 < end && text.charCodeAt(i + 1) === 34) i++
        else quoted = false
      }
      i++
    } else if (c === 34) {
      quoted = true
      i++
    } else if (isBlank(c)) {
      let j = i + 1
      while (j < end && isBlank(text.charCodeAt(j))) j++
      const p = i > 0 ? text.charCodeAt(i - 1) : -1
      const q = j < end ? text.charCodeAt(j) : -1
      // A blank first field is a name Mermaid accepts, so the blanks before a comma stay.
      if (i === 0 || q === 10 || q === 13 || ((p === 10 || p === 13) && q !== 44)) for (let k = i; k < j; k++) removed[k] = 1
      i = j
    } else i++
  }
  const kept: Array<number> = []
  for (let i = 0; i < text.length; i++) {
    if (removed[i] === 1) continue
    const c = text.charCodeAt(i)
    // A run of line breaks is one.
    if ((c === 10 || c === 13) && kept.length > 0) {
      const last = text.charCodeAt(kept[kept.length - 1] ?? 0)
      if (last === 10 || last === 13) continue
    }
    kept.push(i)
  }
  let from = 0
  let to = kept.length
  const trims = (at: number): boolean => /\s/.test(text.charAt(kept[at] ?? 0))
  while (from < to && trims(from)) from++
  while (to > from && trims(to - 1)) to--
  const origin = kept.slice(from, to)
  return { text: origin.map((at) => (text.charCodeAt(at) === 13 ? "\n" : text.charAt(at))).join(""), origin }
}

// ---------------------------------------------------------------------------------------------- lexer

const rule = Jison.rule

const RULES: ReadonlyArray<Jison.Rule> = [
  rule("INITIAL", /sankey-beta\b/, { token: "SANKEY", enter: "csv" }),
  rule("INITIAL", /sankey\b/, { token: "SANKEY", enter: "csv" }),
  rule("INITIAL csv", /\r?\n/, { token: "NEWLINE" }),
  rule("INITIAL csv", /,/, { token: "COMMA" }),
  rule("INITIAL csv", /"/, { token: "DQUOTE", enter: "escaped_text" }),
  rule("INITIAL csv", /(?:[\x20-\x21\x23-\x2b\x2d-\x7e\xa0-\ud7ff\ue000-\ufffd]|[\ud800-\udbff][\udc00-\udfff])+/, { token: "NON_ESCAPED_TEXT" }),
  rule("INITIAL csv", /$/, { token: "EOF" }),
  rule("escaped_text", /"(?!")/, { token: "DQUOTE", leave: true }),
  rule("escaped_text", /(?:[\x20-\x21\x23-\x7e\xa0-\ud7ff\ue000-\ufffd\r\n]|[\ud800-\udbff][\udc00-\udfff]|"")+/, { token: "ESCAPED_TEXT" }),
  rule("escaped_text", /$/, { token: "ESCAPED_TEXT" })
]

const lex = Jison.lexer(RULES, { anyCase: true })

// ---------------------------------------------------------------------------------------------- config & parser

/** Words, or a finite number, read as its digits. */
const Words = /* @__PURE__ */ Schema.Union([Schema.String, Schema.Finite])

/** The Sankey diagram's section of the config. Each size is taken up to the most the reader allows. */
const SANKEY = /* @__PURE__ */ ConfigSection.make("sankey", {
  width: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(1)),
  height: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(1)),
  nodeWidth: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(1)),
  nodePadding: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  showValues: Schema.Boolean,
  prefix: Words,
  suffix: Words,
  labelStyle: Schema.Literal("outlined"),
  nodeAlignment: Schema.Literals(ALIGNMENTS),
  linkColor: Schema.String,
  nodeColors: Schema.Record(Schema.String, Schema.Unknown)
})

const parse = (src: string, source: Source.Source): Result.Result<Model, Unread> =>
  Result.gen(function*() {
    const prepared = prepare(src)
    const tokens = lex(prepared.text)
    const last = Array.lastNonEmpty(tokens)
    let i = 0
    const now = (): Jison.Token => tokens[i] ?? last
    const place = (at: number): number => {
      const origin = prepared.origin
      if (origin.length === 0) return 0
      return at >= origin.length ? (origin[origin.length - 1] ?? 0) + 1 : (origin[at] ?? 0)
    }
    const error = (at: number, detail: string): Result.Result<never, Unread> => Result.fail(unread(place(at), detail))
    const fail = (expected: string): Result.Result<never, Unread> => {
      const token = now()
      const got = token.name === Jison.ERROR ? (tokens[i - 1]?.name ?? "$end") : token.name
      return error(token.at, `Expecting ${expected}, got '${got}'`)
    }
    const expect = (name: string, also = ""): Result.Result<void, Unread> => {
      if (now().name !== name) return fail(`'${name}'${also}`)
      i++
      return Result.void
    }
    const readField = (): Result.Result<string, Unread> =>
      Result.gen(function*() {
        if (now().name === "NON_ESCAPED_TEXT") return tokens[i++]?.text ?? ""
        if (now().name !== "DQUOTE") return yield* fail("'DQUOTE', 'NON_ESCAPED_TEXT'")
        i++
        if (now().name !== "ESCAPED_TEXT") return yield* fail("'ESCAPED_TEXT'")
        const text = tokens[i++]?.text ?? ""
        yield* expect("DQUOTE")
        return text
      })
    const readName = (): Result.Result<string, Unread> =>
      Result.gen(function*() {
        const start = now().at
        const text = (yield* readField()).trim().replaceAll('""', '"')
        if (INVALID_XML.test(decoded(text))) return yield* error(start, "Invalid XML character in node name")
        return text
      })

    const links: Array<Link> = []
    yield* expect("SANKEY")
    yield* expect("NEWLINE")
    for (;;) {
      const from = yield* readName()
      yield* expect("COMMA", ", 'NEWLINE', 'EOF'")
      const to = yield* readName()
      yield* expect("COMMA", ", 'NEWLINE', 'EOF'")
      const start = now().at
      // Mermaid's numeric prefixes are kept, but a value that isn't finite is refused.
      const value = parseFloat(yield* readField())
      if (!Number.isFinite(value)) return yield* error(start, "Expecting a number")
      links.push({ source: from, target: to, value })
      if (now().name !== "NEWLINE") break
      i++
    }
    if (now().name === "EOF") i++
    if (now().name !== Jison.END) return yield* fail("'NEWLINE', 'EOF'")

    const config = SANKEY(source.config)
    const palette: Record<string, string> = {}
    for (const [key, color] of Object.entries(config.nodeColors ?? {})) if (typeof color === "string") palette[key] = color
    const prefix = config.prefix === undefined ? "" : String(config.prefix)
    const suffix = config.suffix === undefined ? "" : String(config.suffix)
    const alignment = config.nodeAlignment
    const link = config.linkColor
    return {
      ...(source.title === undefined ? {} : { title: source.title }),
      links,
      ...(config.width === undefined ? {} : { width: Math.min(config.width, 10000) }),
      ...(config.height === undefined ? {} : { height: Math.min(config.height, 10000) }),
      ...(config.nodeWidth === undefined ? {} : { nodeWidth: Math.min(config.nodeWidth, 200) }),
      ...(config.nodePadding === undefined ? {} : { nodePadding: Math.min(config.nodePadding, 200) }),
      ...(config.showValues === false ? { showValues: false } : {}),
      ...(prefix === "" ? {} : { prefix }),
      ...(suffix === "" ? {} : { suffix }),
      ...(config.labelStyle === undefined ? {} : { outlined: true }),
      ...(alignment === undefined || alignment === "justify" ? {} : { alignment }),
      ...(link === undefined || link === "gradient" || link === "source" ? {} : { linkColor: link }),
      ...(Object.keys(palette).length === 0 ? {} : { colors: palette })
    }
  })

// ---------------------------------------------------------------------------------------------- encode

const field = (value: string): string => (/[",\r\n]|^\s|\s$/.test(value) ? `"${value.replace(/"/g, '""')}"` : value)

const written = (value: number): string => {
  const text = String(value)
  return /e/i.test(text) ? value.toFixed(20).replace(/0+$/, "").replace(/\.$/, "") : text
}

const encode = (model: Model): string => {
  const config: Array<string> = []
  const add = (key: string, value: unknown): void => {
    if (value !== undefined) config.push(`    ${key}: ${JSON.stringify(value)}`)
  }
  add("width", model.width)
  add("height", model.height)
  add("nodeWidth", model.nodeWidth)
  add("nodePadding", model.nodePadding)
  add("showValues", model.showValues)
  add("prefix", model.prefix)
  add("suffix", model.suffix)
  add("labelStyle", model.outlined === true ? "outlined" : undefined)
  add("nodeAlignment", model.alignment)
  add("linkColor", model.linkColor)
  if (model.colors !== undefined && Object.keys(model.colors).length > 0) {
    config.push("    nodeColors:", ...Object.entries(model.colors).map(([key, color]) => `      ${JSON.stringify(key)}: ${JSON.stringify(color)}`))
  }
  const heading = model.title === undefined ? [] : [`title: ${JSON.stringify(model.title)}`]
  const front = config.length === 0 && heading.length === 0 ? [] : ["---", ...heading, ...(config.length === 0 ? [] : ["config:", "  sankey:", ...config]), "---"]
  return [...front, "sankey", "", ...model.links.map((link) => `${field(link.source)},${field(link.target)},${written(link.value)}`)].join("\n") + "\n"
}

/**
 * Mermaid's `sankey` or `sankey-beta`, read into the Sankey diagram's model and written back, with the type it reads
 * into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: sankey,
  keywords: [["sankey", /^\s*sankey(-beta)?/]],
  decode: (text) => Run.readResult("sankey", "a Sankey diagram", text, parse),
  encode: Reader.always(encode)
})
