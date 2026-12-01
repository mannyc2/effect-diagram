/**
 * Mermaid's `venn-beta` as a model, and a model back as Mermaid: its title, `set` lines with a label in
 * brackets and a size after a colon, `union` lines naming two or more sets, `text` lines written inside the
 * set or union above them (indented) or inside the sets they name, and `style` lines for a set, a union or a
 * text. A set or union stated twice keeps the later statement. A set or union with no size has the default
 * the model leaves out.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/venn/parser.ts, lexer.ts, db.ts), Copyright (c) 2026 kepano,
 * MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import type { Model, Overlap, Rule, Text, VennSet } from "../types/Venn.ts"
import { keyOf, type as venn } from "../types/Venn.ts"
import * as Run from "../internal/mermaid/chart/Run.ts"
import { type Unread, unread } from "../internal/mermaid/Tokenizer.ts"
import * as Source from "./Source.ts"
import * as Grammar from "./Grammar.ts"

// ---------------------------------------------------------------------------------------------- scanner

type Kind =
  | "$end" | "INVALID" | "EOF" | "NEWLINE" | "VENN" | "TITLE" | "SET" | "UNION" | "TEXT" | "INDENT_TEXT"
  | "STYLE" | "BRACKET_LABEL" | "NUMERIC" | "HEXCOLOR" | "RGBCOLOR" | "RGBACOLOR" | "IDENTIFIER" | "STRING" | "COMMA" | "COLON"

type Token = Readonly<{ kind: Kind; text: string; at: number }>

const RE_COMMENT_NO_BRACE = /%%(?!\{)[^\n]*/y
const RE_COMMENT = /%%[^\n]*/y
const RE_BARE_TITLE = /title[ \t]*[\r\n]*/iy
const RE_BLANKS = /[ \t]+/y
const RE_TEXT_KW = /text(?![\w])/iy
const RE_NEWLINES = /[\r\n]+/y
const RE_TITLE = /title[^\S\r\n][^#\n;]+/iy
const RE_KEYWORD = /(venn-beta|set|union|text|style)(?![\w-])/iy
const RE_RGB = /rgb\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*\)/iy
const RE_RGBA = /rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*\)/iy
const RE_IDENT = /[a-zA-Z_][\w-]*/y
const RE_BRACKET_QUOTED = /\["([^"]*)"\]/y
const RE_BRACKET_PLAIN = /\[([^\]"]+)\]/y
const RE_NUMERIC = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)/y
const RE_HEX = /#[0-9a-fA-F]{3,8}/y
const RE_STRING = /"[^"]*"/y

const KEYWORD_KIND: Readonly<Record<string, Kind>> = {
  "venn-beta": "VENN",
  set: "SET",
  union: "UNION",
  text: "TEXT",
  style: "STYLE"
}

const VALUE_KINDS = new Set<Kind>(["IDENTIFIER", "NUMERIC", "HEXCOLOR", "RGBCOLOR", "RGBACOLOR"])
const STATEMENT_KINDS = new Set<Kind>(["NEWLINE", "TITLE", "SET", "UNION", "TEXT", "INDENT_TEXT", "STYLE"])

const STATEMENT_EXPECTED = "'EOF', 'NEWLINE', 'TITLE', 'SET', 'UNION', 'TEXT', 'INDENT_TEXT', 'STYLE'"
const VALUE_EXPECTED = "'NUMERIC', 'IDENTIFIER', 'STRING', 'HEXCOLOR', 'RGBCOLOR', 'RGBACOLOR'"

const matchAt = (re: RegExp, src: string, at: number): RegExpExecArray | null => {
  re.lastIndex = at
  return re.exec(src)
}

const afterLineFeed = (src: string, at: number): boolean => {
  let k = at - 1
  while (k >= 0 && (src[k] === " " || src[k] === "\t")) k--
  return k >= 0 && src[k] === "\n"
}

/** Mermaid takes one pair of quotes off an id, label or style value. */
const normalizeText = (text: string): string => {
  const trimmed = text.trim()
  return trimmed.length >= 2 && trimmed.startsWith("\"") && trimmed.endsWith("\"") ? trimmed.slice(1, -1) : trimmed
}

const normalizeIds = (ids: ReadonlyArray<string>): Array<string> => ids.map(normalizeText).sort()

// ---------------------------------------------------------------------------------------------- parser

type Named = Readonly<{ id: string; at: number }>

class VennScanner {
  private readonly n: number
  private pos = 0
  private lineStart = false
  private ended = false
  indentMode = false
  private buffered: Token | undefined

  constructor(private readonly src: string) {
    this.n = src.length
  }

  private scanNext(): Token {
    const { src, n } = this
    for (;;) {
      const at = this.pos
      if (at >= n) {
        if (this.ended) return { kind: "$end", text: "", at }
        this.ended = true
        return { kind: "EOF", text: "", at }
      }
      const comment = matchAt(RE_COMMENT_NO_BRACE, src, at)
      if (comment !== null) {
        this.pos = at + comment[0].length
        continue
      }
      if (this.lineStart && afterLineFeed(src, at)) {
        const bare = matchAt(RE_BARE_TITLE, src, at)
        if (bare !== null) {
          const lineEnd = src.indexOf("\n", at + 5)
          const restEnd = lineEnd === -1 ? n : lineEnd
          if (src.slice(at + 5, restEnd).trim() === "") {
            this.pos = at + bare[0].length
            continue
          }
        }
      }
      if (this.lineStart) {
        const blanks = matchAt(RE_BLANKS, src, at)
        if (blanks !== null) {
          const after = at + blanks[0].length
          const kw = this.indentMode ? matchAt(RE_TEXT_KW, src, after) : null
          if (kw !== null) {
            this.pos = after + 4
            this.lineStart = false
            return { kind: "INDENT_TEXT", text: blanks[0], at }
          }
          this.pos = after
          continue
        }
        if (src[at] !== "\n" && src[at] !== "\r") {
          this.indentMode = false
          this.lineStart = false
        }
      }
      const nl = matchAt(RE_NEWLINES, src, at)
      if (nl !== null) {
        this.pos = at + nl[0].length
        this.lineStart = true
        return { kind: "NEWLINE", text: nl[0], at }
      }
      const anyComment = matchAt(RE_COMMENT, src, at)
      if (anyComment !== null) {
        this.pos = at + anyComment[0].length
        continue
      }
      const ws = matchAt(RE_BLANKS, src, at)
      if (ws !== null) {
        this.pos = at + ws[0].length
        continue
      }
      const titleMatch = matchAt(RE_TITLE, src, at)
      if (titleMatch !== null) {
        this.pos = at + titleMatch[0].length
        return { kind: "TITLE", text: titleMatch[0], at }
      }
      const kw = matchAt(RE_KEYWORD, src, at)
      if (kw !== null) {
        this.pos = at + kw[0].length
        return { kind: KEYWORD_KIND[kw[0].toLowerCase()] ?? "IDENTIFIER", text: kw[0], at }
      }
      const rgba = matchAt(RE_RGBA, src, at)
      if (rgba !== null) {
        this.pos = at + rgba[0].length
        return { kind: "RGBACOLOR", text: rgba[0], at }
      }
      const rgb = matchAt(RE_RGB, src, at)
      if (rgb !== null) {
        this.pos = at + rgb[0].length
        return { kind: "RGBCOLOR", text: rgb[0], at }
      }
      const ident = matchAt(RE_IDENT, src, at)
      if (ident !== null) {
        this.pos = at + ident[0].length
        return { kind: "IDENTIFIER", text: ident[0], at }
      }
      if (src[at] === "[") {
        const quoted = matchAt(RE_BRACKET_QUOTED, src, at)
        if (quoted !== null) {
          this.pos = at + quoted[0].length
          return { kind: "BRACKET_LABEL", text: quoted[1] ?? "", at }
        }
        const plain = matchAt(RE_BRACKET_PLAIN, src, at)
        if (plain !== null) {
          this.pos = at + plain[0].length
          return { kind: "BRACKET_LABEL", text: (plain[1] ?? "").trim(), at }
        }
        return { kind: "INVALID", text: "", at }
      }
      const num = matchAt(RE_NUMERIC, src, at)
      if (num !== null) {
        this.pos = at + num[0].length
        return { kind: "NUMERIC", text: num[0], at }
      }
      const hexMatch = matchAt(RE_HEX, src, at)
      if (hexMatch !== null) {
        this.pos = at + hexMatch[0].length
        return { kind: "HEXCOLOR", text: hexMatch[0], at }
      }
      const str = matchAt(RE_STRING, src, at)
      if (str !== null) {
        this.pos = at + str[0].length
        return { kind: "STRING", text: str[0], at }
      }
      if (src[at] === ",") {
        this.pos = at + 1
        return { kind: "COMMA", text: ",", at }
      }
      if (src[at] === ":") {
        this.pos = at + 1
        return { kind: "COLON", text: ":", at }
      }
      return { kind: "INVALID", text: "", at }
    }
  }

  peek(): Token {
    this.buffered ??= this.scanNext()
    return this.buffered
  }

  take(): Token {
    const token = this.peek()
    this.buffered = undefined
    return token
  }

  fail(expected: string): Result.Result<never, Unread> {
    const token = this.peek()
    if (token.kind === "INVALID") return Result.fail(Run.unrecognized(token.at))
    return Result.fail(unread(token.at, `Expecting ${expected}, got '${token.kind}'`))
  }

  expect(wanted: Kind): Result.Result<Token, Unread> {
    return this.peek().kind === wanted ? Result.succeed(this.take()) : this.fail(`'${wanted}'`)
  }

  readIdentifier(): Result.Result<Named, Unread> {
    const token = this.peek()
    if (token.kind !== "IDENTIFIER" && token.kind !== "STRING") return this.fail("'IDENTIFIER', 'STRING'")
    this.take()
    return Result.succeed({ id: token.text, at: token.at })
  }

  readIdentifiers(): Result.Result<ReadonlyArray<Named>, Unread> {
    const first = this.readIdentifier()
    if (Result.isFailure(first)) return Result.fail(first.failure)
    const list: Array<Named> = [first.success]
    while (this.peek().kind === "COMMA") {
      this.take()
      const next = this.readIdentifier()
      if (Result.isFailure(next)) return Result.fail(next.failure)
      list.push(next.success)
    }
    return Result.succeed(list)
  }
}

const parse = (src: string, source: Source.Source): Result.Result<Model, Unread> =>
  Result.gen(function*() {
    const scan = new VennScanner(src)
    let diagramTitle: string | undefined
    const known = new Set<string>()
    let currentSets: Array<string> | undefined
    const setsMap = new Map<string, VennSet>()
    const overlapsMap = new Map<string, Overlap>()
    const texts: Array<Text> = []
    const styles: Array<Rule> = []

    const addSubset = (named: ReadonlyArray<Named>, unionAt?: number): Result.Result<void, Unread> =>
      Result.gen(function*() {
        const rawLabel = scan.peek().kind === "BRACKET_LABEL" ? scan.take().text : undefined
        let size: number | undefined
        if (scan.peek().kind === "COLON") {
          scan.take()
          size = parseFloat((yield* scan.expect("NUMERIC")).text)
        }
        if (unionAt !== undefined) {
          if (named.length < 2) return yield* Result.fail(unread(unionAt, "union requires multiple identifiers"))
          const unknown = named.filter((each) => !known.has(normalizeText(each.id)))
          const [first] = unknown
          if (first !== undefined) {
            return yield* Result.fail(unread(first.at, `unknown set identifier: ${unknown.map((each) => normalizeText(each.id)).join(", ")}`))
          }
        }
        const ids = normalizeIds(named.map((each) => each.id))
        currentSets = ids
        const label = rawLabel !== undefined && rawLabel !== "" ? normalizeText(rawLabel) : undefined
        const [only] = ids
        if (ids.length === 1 && only !== undefined) {
          known.add(only)
          setsMap.set(only, { id: only, ...(label === undefined || label === "" ? {} : { label }), ...(size === undefined ? {} : { size }) })
        } else {
          overlapsMap.set(keyOf(ids), { sets: ids, ...(label === undefined || label === "" ? {} : { label }), ...(size === undefined ? {} : { size }) })
        }
        scan.indentMode = true
      })

    const addText = (region: () => Result.Result<ReadonlyArray<string>, Unread>): Result.Result<void, Unread> =>
      Result.gen(function*() {
        const token = scan.peek()
        if (token.kind !== "IDENTIFIER" && token.kind !== "STRING" && token.kind !== "NUMERIC") {
          return yield* scan.fail("'NUMERIC', 'IDENTIFIER', 'STRING'")
        }
        const id = normalizeText(scan.take().text)
        const rawLabel = token.kind !== "NUMERIC" && scan.peek().kind === "BRACKET_LABEL" ? scan.take().text : undefined
        const label = rawLabel !== undefined && rawLabel !== "" ? normalizeText(rawLabel) : undefined
        const ids = normalizeIds(yield* region())
        texts.push({ id, ...(label === undefined || label === "" ? {} : { label }), in: ids })
      })

    const addStyle = (): Result.Result<void, Unread> =>
      Result.gen(function*() {
        const ids = normalizeIds((yield* scan.readIdentifiers()).map((each) => each.id))
        const style: Record<string, string> = {}
        for (;;) {
          const key = (yield* scan.expect("IDENTIFIER")).text
          yield* scan.expect("COLON")
          let value: string
          if (scan.peek().kind === "STRING") value = scan.take().text
          else {
            const parts: Array<string> = []
            while (VALUE_KINDS.has(scan.peek().kind)) parts.push(scan.take().text)
            if (parts.length === 0) return yield* scan.fail(VALUE_EXPECTED)
            value = parts.join(" ")
          }
          style[key] = value !== "" ? normalizeText(value) : value
          if (scan.peek().kind !== "COMMA") break
          scan.take()
        }
        styles.push({ on: ids, style })
      })

    while (scan.peek().kind === "NEWLINE") scan.take()
    yield* scan.expect("VENN")
    for (;;) {
      const statement = scan.peek()
      if (statement.kind === "EOF") break
      if (!STATEMENT_KINDS.has(statement.kind)) return yield* scan.fail(STATEMENT_EXPECTED)
      scan.take()
      switch (statement.kind) {
        case "TITLE":
          diagramTitle = statement.text.slice(6)
          break
        case "SET":
          yield* addSubset([yield* scan.readIdentifier()])
          break
        case "UNION":
          yield* addSubset(yield* scan.readIdentifiers(), statement.at)
          break
        case "TEXT": {
          const ids = (yield* scan.readIdentifiers()).map((each) => each.id)
          yield* addText(() => Result.succeed(ids))
          break
        }
        case "INDENT_TEXT":
          yield* addText(() => (currentSets === undefined ? Result.fail(unread(statement.at, "text requires set")) : Result.succeed(currentSets)))
          break
        case "STYLE":
          yield* addStyle()
          break
        case "NEWLINE":
          break
      }
    }

    const heading = diagramTitle !== undefined && diagramTitle.trim() !== "" ? diagramTitle.trim() : source.title
    return {
      ...(heading === undefined ? {} : { title: heading }),
      sets: [...setsMap.values()],
      ...(overlapsMap.size === 0 ? {} : { overlaps: [...overlapsMap.values()] }),
      ...(texts.length === 0 ? {} : { texts }),
      ...(styles.length === 0 ? {} : { styles })
    }
  })

// ---------------------------------------------------------------------------------------------- encode

const SIMPLE = /^[A-Za-z_][A-Za-z0-9_-]*$/

const id = (value: string): string => (SIMPLE.test(value) ? value : `"${value.replace(/"/g, "'")}"`)

const label = (value: string | undefined): string => (value === undefined ? "" : `["${value.replace(/"/g, "'")}"]`)

const size = (value: number | undefined): string => (value === undefined ? "" : `:${value}`)

const encode = (model: Model): string => {
  // A text sits under the set or union it is written in; one in a region the diagram doesn't state goes first.
  const hosted = new Map<string, Array<Text>>()
  const stated = new Set<string>([...model.sets.map((set) => keyOf([set.id])), ...(model.overlaps ?? []).map((overlap) => keyOf(overlap.sets))])
  const orphans: Array<Text> = []
  for (const text of model.texts ?? []) {
    const key = keyOf(text.in)
    if (!stated.has(key)) orphans.push(text)
    else hosted.set(key, [...(hosted.get(key) ?? []), text])
  }
  const under = (ids: ReadonlyArray<string>): ReadonlyArray<string> =>
    (hosted.get(keyOf(ids)) ?? []).map((text) => `    text ${id(text.id)}${label(text.label)}`)
  const title = Source.titled(model.title, /^\s|\s$|[#;]/)
  return [
    ...title.front,
    "venn-beta",
    ...(title.line === undefined ? [] : [`  title ${title.line}`]),
    ...orphans.map((text) => `  text ${text.in.map(id).join(",")} ${id(text.id)}${label(text.label)}`),
    ...model.sets.flatMap((set) => [`  set ${id(set.id)}${label(set.label)}${size(set.size)}`, ...under([set.id])]),
    ...(model.overlaps ?? []).flatMap((overlap) => [`  union ${overlap.sets.map(id).join(",")}${label(overlap.label)}${size(overlap.size)}`, ...under(overlap.sets)]),
    ...(model.styles ?? []).map((rule) => `  style ${rule.on.map(id).join(",")} ${Object.entries(rule.style).map(([key, value]) => `${key}:${/[,\s"]/.test(value) ? `"${value.replace(/"/g, "'")}"` : value}`).join(",")}`)
  ].join("\n") + "\n"
}

/**
 * Mermaid's `venn-beta`, read into the Venn diagram's model and written back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: venn,
  keywords: [["venn", /^\s*venn-beta/]],
  decode: (text) => Run.readResult("venn", "a Venn diagram", text, parse),
  encode: Reader.always(encode)
})
