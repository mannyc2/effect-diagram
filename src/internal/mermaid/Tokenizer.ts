/**
 * Shared Chevrotain-style tokenizer and token cursor for Mermaid's Langium, outline, and chart readers.
 * Token types are tried in order and the first match wins; ASCII dispatch tables are cached per token table
 * via `WeakMap`. A reader fails with one `Data.TaggedError`, `Unread`, in the words its `Wording` gives, and
 * its boundary makes that a `Problem.InvalidDiagram`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/common/tokens.ts, src/diagrams/common/accDescr.ts),
 * Copyright (c) 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Data, Result } from "effect"
import * as Problem from "../../model/Problem.ts"
import * as ReaderModel from "../model/Reader.ts"
import * as Source from "../../mermaid/Source.ts"

export interface TokenType {
  readonly name: string
  /** A literal string, or a regular expression with the sticky flag. */
  readonly pattern: string | RegExp
  readonly hidden?: boolean
  /** Start of a construct that needs a closer: when it matches and the pattern doesn't, no closer exists. */
  readonly opener?: RegExp
  /** Every ASCII character a match can start with, so the type is tried only there. */
  readonly first?: string
  /** Chevrotain's LONGER_ALT: the first of these that matches more text becomes the token. */
  readonly longer?: ReadonlyArray<TokenType>
  /** Makes a matcher that answers as the pattern does, for one that could rescan the text. */
  readonly scanner?: () => Scanner
  /** Matches in place of the pattern: returns the end of the match, or -1. */
  readonly match?: Scanner
}

/** `previous` is the last visible token's type index, or -1 at the start. */
export type Scanner = (src: string, at: number, previous: number) => number

export interface Tokens {
  readonly kinds: Array<number>
  readonly starts: Array<number>
  readonly ends: Array<number>
  readonly src: string
}

// ---------------------------------------------------------------- errors

/**
 * A reader's failure at an offset into the text it read: what went wrong, and a fix and a problem code where the
 * reader knows them better than the boundary that makes it a problem does.
 */
export class Unread extends Data.TaggedError("Unread")<{
  readonly offset: number
  readonly message: string
  readonly fix?: string | undefined
  readonly code?: string | undefined
}> {}

export const unread = (offset: number, message: string, fix?: string, code?: string): Unread => new Unread({ offset, message, fix, code })

/**
 * A reader's words for the two failures every grammar has: text at `at` that no token type matches, and a token
 * other than the one it expected, `found` (undefined at the end of the text).
 */
export type Wording = Readonly<{
  unknown: (src: string, at: number) => Unread
  expected: (at: number, expected: string, found: string | undefined) => Unread
}>

/** The words of the readers of the types Mermaid reads with Langium. */
export const LANGIUM: Wording = {
  unknown: (src, at) => unread(at, `Unrecognized text \`${src.slice(at, at + 12).split("\n")[0] ?? ""}\``, "Remove it or write it as the diagram's syntax allows", "unrecognized-text"),
  expected: (at, expected, found) => unread(at, `Expected ${expected} but found ${found ?? "the end of the text"}`, `Write ${expected} here`)
}

/** The words of the outline and lane readers, whose boundary, `stopped`, gives the code and the fix. */
export const OUTLINE: Wording = {
  unknown: (src, at) => unread(at, `The character \`${src[at] ?? ""}\` can't be read here`),
  expected: (at, expected, found) => unread(at, `Expected ${expected} but found ${found ?? "the end of the text"}`)
}

// ---------------------------------------------------------------- scanner

type Table = Readonly<{
  starting: ReadonlyArray<ReadonlyArray<number>>
  every: ReadonlyArray<number>
  longer: ReadonlyArray<ReadonlyArray<number> | undefined>
}>

// A token-type list keeps its ASCII dispatch table across reads (`test/MermaidSyntax.test.ts`).
const tables = new WeakMap<ReadonlyArray<TokenType>, Table>()

const prepare = (types: ReadonlyArray<TokenType>): Table => {
  const every = types.map((_, index) => index)
  const starting: Array<Array<number>> = []
  for (let code = 0; code < 128; code++) {
    const char = String.fromCharCode(code)
    starting.push(
      every.filter((index) => {
        const type = types[index]
        if (type === undefined) return false
        return typeof type.pattern === "string"
          ? type.pattern[0] === char
          : type.first === undefined || type.first.includes(char)
      })
    )
  }
  const table: Table = { starting, every, longer: types.map((type) => type.longer?.map((alt) => types.indexOf(alt))) }
  tables.set(types, table)
  return table
}

/** The text's tokens, or the failure, in the wording's words, at the first text no token type matches. */
export const tokenize = (src: string, types: ReadonlyArray<TokenType>, wording: Wording): Result.Result<Tokens, Unread> => {
  const kinds: Array<number> = []
  const starts: Array<number> = []
  const ends: Array<number> = []
  const dead = new Uint8Array(types.length)
  const { starting, every, longer } = tables.get(types) ?? prepare(types)
  const scanners: Array<Scanner | undefined> = []
  const length = src.length

  const match = (k: number, p: number): number => {
    if (dead[k] === 1) return -1
    const type = types[k]
    if (type === undefined) return -1
    if (type.match !== undefined) return type.match(src, p, kinds[kinds.length - 1] ?? -1)
    if (type.scanner !== undefined) return (scanners[k] ??= type.scanner())(src, p, kinds[kinds.length - 1] ?? -1)
    const pattern = type.pattern
    if (typeof pattern === "string") return src.startsWith(pattern, p) ? p + pattern.length : -1
    pattern.lastIndex = p
    if (pattern.test(src)) return pattern.lastIndex
    if (type.opener !== undefined) {
      type.opener.lastIndex = p
      if (type.opener.test(src)) dead[k] = 1
    }
    return -1
  }

  let p = 0
  loop: while (p < length) {
    const code = src.charCodeAt(p)
    for (const k of code < 128 ? (starting[code] ?? every) : every) {
      let end = match(k, p)
      if (end <= p) continue
      let kind = k
      const alts = longer[k]
      if (alts !== undefined) {
        for (const alt of alts) {
          const altEnd = match(alt, p)
          if (altEnd > end) {
            kind = alt
            end = altEnd
            break
          }
        }
      }
      if (types[kind]?.hidden !== true) {
        kinds.push(kind)
        starts.push(p)
        ends.push(end)
      }
      p = end
      continue loop
    }
    return Result.fail(wording.unknown(src, p))
  }
  kinds.push(-1)
  starts.push(length)
  ends.push(length)
  return Result.succeed({ kinds, starts, ends, src })
}

// ---------------------------------------------------------------- shared tokens & decoders

export const ACC_DESCR: TokenType = {
  name: "ACC_DESCR",
  pattern: /[\t ]*accDescr(?:[\t ]*:([^\n\r]*?(?=%%)|[^\n\r]*)|\s*{([^}]*)})/y,
  first: "\t a"
}

const RE_ACC_HEAD = /[\t ]*accDescr(?:[\t ]*:(?:[^\n\r]*?(?=%%)|[^\n\r]*)|\s*({))/y

/**
 * The `accDescr` token for grammars where lexing goes on after an unclosed `accDescr {` because `accDescr` is also
 * an identifier. Once no closing `}` exists further on, later attempts fail immediately without rescanning.
 */
export const accDescr = (name = "ACC_DESCR"): TokenType => ({
  ...ACC_DESCR,
  name,
  scanner: (): Scanner => {
    let unclosed = false
    return (src, at) => {
      RE_ACC_HEAD.lastIndex = at
      const found = RE_ACC_HEAD.exec(src)
      if (found === null) return -1
      const end = RE_ACC_HEAD.lastIndex
      if (found[1] === undefined) return end
      if (unclosed) return -1
      const close = src.indexOf("}", end)
      unclosed = close === -1
      return close === -1 ? -1 : close + 1
    }
  }
})

export const accDescrScanning = (): TokenType => accDescr("ACC_DESCR")

export const ACC_TITLE: TokenType = {
  name: "ACC_TITLE",
  pattern: /[\t ]*accTitle[\t ]*:(?:[^\n\r]*?(?=%%)|[^\n\r]*)/y,
  first: "\t a"
}

export const TITLE: TokenType = {
  name: "TITLE",
  pattern: /[\t ]*title(?:[\t ][^\n\r]*?(?=%%)|[\t ][^\n\r]*|)/y,
  first: "\t t"
}

/** `rest` matches a name's suffix, so `title` doesn't split longer names. */
export const titleBefore = (rest: string): TokenType => ({
  ...TITLE,
  pattern: new RegExp(String.raw`[\t ]*title(?:[\t ][^\n\r]*?(?=%%)|[\t ][^\n\r]*|(?!${rest}))`, "y")
})

export const STRING: TokenType = { name: "STRING", pattern: /"([^"\\]|\\.)*"|'([^'\\]|\\.)*'/y, first: `"'` }
export const NEWLINE: TokenType = { name: "NEWLINE", pattern: /\r?\n/y, first: "\r\n" }
export const WHITESPACE: TokenType = { name: "WHITESPACE", pattern: /[\t ]+/y, hidden: true, first: "\t " }

export const YAML: TokenType = {
  name: "YAML",
  pattern: /---[\t ]*\r?\n(?:[\S\s]*?\r?\n)?---(?:\r?\n|(?!\S))/y,
  hidden: true,
  opener: /---[\t ]*\r?\n/y,
  first: "-"
}

export const DIRECTIVE: TokenType = {
  name: "DIRECTIVE",
  pattern: /[\t ]*%%{[\S\s]*?}%%(?:\r?\n|(?!\S))/y,
  hidden: true,
  opener: /[\t ]*%%{/y,
  first: "\t %"
}

export const SINGLE_LINE_COMMENT: TokenType = {
  name: "SINGLE_LINE_COMMENT",
  pattern: /[\t ]*%%[^\n\r]*/y,
  first: "\t %",
  hidden: true
}

/** Mermaid ends a keyword only at whitespace, a comment, or the end of the text. */
export const keyword = (word: string): TokenType => ({
  name: word,
  pattern: new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:(?=%%)|(?!\\S))", "y"),
  ...(word[0] === undefined ? {} : { first: word[0] })
})

const RE_ACC_DESCR = /accDescr(?:[\t ]*:([^\n\r]*)|\s*{([^}]*)})/
const RE_ACC_TITLE = /accTitle[\t ]*:([^\n\r]*)/
const RE_TITLE = /title([\t ][^\n\r]*|)/

const single = (text: string): string => text.trim().replace(/[\t ]{2,}/gm, " ")

export const titleValue = (text: string): string => single(RE_TITLE.exec(text)?.[1] ?? "")
export const accTitleValue = (text: string): string => single(RE_ACC_TITLE.exec(text)?.[1] ?? "")

export const accDescrValue = (text: string): string => {
  const found = RE_ACC_DESCR.exec(text)
  if (found === null) return ""
  if (found[1] !== undefined) return single(found[1])
  return (found[2] ?? "")
    .replace(/^\s*/gm, "")
    .replace(/\s+$/gm, "")
    .replace(/[\t ]{2,}/gm, " ")
    .replace(/[\n\r]{2,}/gm, "\n")
}

const ESCAPES = new Map([["b", "\b"], ["f", "\f"], ["n", "\n"], ["r", "\r"], ["t", "\t"], ["v", "\v"], ["0", "\0"]])

/** A quoted string's value, with its escapes read. */
export const stringValue = (text: string): string => {
  if (!text.includes("\\")) return text.slice(1, -1)
  let out = ""
  for (let i = 1; i < text.length - 1; i++) {
    const c = text[i] ?? ""
    if (c === "\\") {
      const next = text[++i] ?? ""
      out += ESCAPES.get(next) ?? next
    } else out += c
  }
  return out
}

// ---------------------------------------------------------------- cursor

/** A token cursor for hand-written parsers. Records the first failure, in its wording's words, and jumps to the end instead of throwing. */
export class Cursor {
  i = 0
  readonly kinds: Array<number>
  error: Unread | undefined = undefined

  constructor(readonly tokens: Tokens, readonly types: ReadonlyArray<TokenType>, readonly wording: Wording) {
    this.kinds = tokens.kinds
  }

  get kind(): number {
    return this.kinds[this.i] ?? -1
  }

  get failed(): boolean {
    return this.error !== undefined
  }

  text(index = this.i): string {
    return this.tokens.src.slice(this.tokens.starts[index] ?? 0, this.tokens.ends[index] ?? 0)
  }

  /** Where the token at the index starts. */
  start(index = this.i): number {
    return this.tokens.starts[index] ?? this.tokens.src.length
  }

  take(): string {
    if (this.i >= this.kinds.length - 1) return ""
    return this.text(this.i++)
  }

  accept(kind: number): boolean {
    if (this.kinds[this.i] !== kind) return false
    this.i++
    return true
  }

  expect(kind: number): string {
    if (this.kinds[this.i] !== kind) {
      this.fail(`token of type '${this.types[kind]?.name ?? kind}'`)
      return ""
    }
    return this.take()
  }

  abort(error: Unread): void {
    if (this.error === undefined) this.error = error
    this.i = this.kinds.length - 1
  }

  fail(expected: string): void {
    if (this.error !== undefined) return
    this.abort(this.wording.expected(this.errorOffset(), expected, this.kind === -1 ? undefined : `\`${this.text()}\``))
  }

  private errorOffset(): number {
    const { src, starts, ends } = this.tokens
    let at = starts[this.i] ?? src.length
    if (this.kind === -1) {
      let k = this.i
      while (k > 0 && src.slice(starts[k - 1] ?? 0, ends[k - 1] ?? 0).trim() === "") k--
      if (k > 0) at = ends[k - 1] ?? at
    }
    return at
  }
}

// ---------------------------------------------------------------- boundaries

/** The problem a reader's failure makes at its place in `text`, with its own code and fix, or else these. */
const invalid = (text: string, code: string, fix: string) => (error: Unread): Problem.InvalidDiagram =>
  Problem.InvalidDiagram.make({
    problems: [Problem.make({ code: error.code ?? code, what: error.message, why: ReaderModel.UNREAD, fix: error.fix ?? fix, at: Problem.atOffset(text, Math.min(error.offset, text.length)) })]
  })

/** Runs a Langium parser on `Source.read(text)`, with a line break after it, and makes its failure a problem. */
export const read = <Model>(
  text: string,
  parse: (source: Source.Source, src: string) => Result.Result<Model, Unread>
): Result.Result<Model, Problem.InvalidDiagram> => {
  const source = Source.read(text)
  const src = source.text + "\n"
  return Result.mapError(parse(source, src), invalid(src, "syntax", ""))
}

/** Runs an outline/lane parser and makes its failure a problem with this code and fix, at its place in the text as written. */
export const stopped = <Model>(
  source: Source.Source,
  code: string,
  fix: string,
  parse: (text: string) => Result.Result<Model, Unread>
): Result.Result<Model, Problem.InvalidDiagram> => Result.mapError(parse(source.text), invalid(source.original, code, fix))
