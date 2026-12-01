/**
 * Mermaid's usecase grammar. Mermaid writes this type for Chevrotain where its older types are Jison's: a lexer
 * that is a list of patterns, the first of which that matches at a place takes the text there, and a parser that
 * decides each choice by looking at most three tokens ahead and says in Chevrotain's words what it wanted where
 * nothing fits. The grammar reads the same tokens, makes the same choices and fails with the same words.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/usecase), Copyright (c) 2026 kepano, MIT License; the licence's
 * text is in test/corpus/LICENSE-pele.
 */
import { Array, Option, Record, Result, String as Str } from "effect"
import type { Arrow, Direction, RelationshipType } from "../../types/Usecase.ts"
import { writtenCodes } from "./Codes.ts"
import type { Context, Failure, Place } from "../../mermaid/Grammar.ts"
import { messageOf } from "../Thrown.ts"

export type Span = readonly [from: number, to: number]

/** A stretch of the author's text: where it starts, and the offset just past it. */
export type Stretch = Place & Readonly<{ end: number }>

/** Where a stretch of the text read is in the author's text. */
export type Where = (span: Span) => Stretch

/**
 * Where a stretch of the text read is in the author's text, as Pele puts a usecase failure: the text's end is just
 * past its last line end. `Source.read` has made every line end a `\n`.
 */
export const whereIn = (context: Context): Where => {
  const written = `${context.source.original}\n`
  return ([from, to]) => {
    const offset = context.offset(from)
    const lines = Str.split(written.slice(0, offset), "\n")
    return { line: lines.length, column: Array.lastNonEmpty(lines).length + 1, offset, end: context.offset(to) }
  }
}

/** A stretch as Mermaid's usecase messages say where it is: `line 2, column 8 [20,25)`. */
export const said = (stretch: Stretch): string => `line ${stretch.line}, column ${stretch.column} [${stretch.offset},${stretch.end})`

// ---------------------------------------------------------------------------------------------- statements

/** Words as written: in quotes, between "` and `", or the tokens of a label up to what ends them. */
export type Label = Readonly<{ text: string; markdown: boolean; span: Span }>

/** An id and its label. A name in quotes is its label, and the id is made from it: its span is the label's. */
export type Name = Readonly<{ id: string; label: Label; span: Span; generated: boolean }>

/** A key of `@{ }` and its value, with where the key is. */
export type Property = Readonly<{ key: string; value: string | boolean; span: Span }>

export type Shape = "ellipse" | "rect"

/** An actor or a use case a statement declares, with the boundary it is declared in. */
export type Element = Name & Readonly<{
  kind: "actor" | "usecase"
  parent: Name | undefined
  shape: Shape | undefined
  metadata: ReadonlyArray<Property>
  stereotype: string | undefined
  classes: ReadonlyArray<string>
}>

/** An end of a relationship: whether its mention declares it, and whether it gives it classes with `:::`. */
export type End = Name & Readonly<{ declares: boolean; classed: boolean }>

export type Relationship = Readonly<{
  kind: "relationship"
  from: End
  to: End
  /** From its id or its arrow to the end of its target. */
  span: Span
  id: Readonly<{ id: string; span: Span }> | undefined
  type: RelationshipType
  arrow: Arrow
  label: Label | undefined
  length: number
}>

type Json = Readonly<{ kind: "json"; id: string; span: Span; classes: ReadonlyArray<string>; json: string }>

export type Statement =
  | Element
  | (Name & Readonly<{ kind: "boundary"; classes: ReadonlyArray<string> }>)
  | Json
  | Relationship
  | Readonly<{ kind: "note"; target: string; span: Span; label: Label }>
  | Readonly<{ kind: "metadata"; target: string; span: Span; properties: ReadonlyArray<Property> }>
  | Readonly<{ kind: "class"; targets: ReadonlyArray<Readonly<{ id: string; span: Span }>>; classes: ReadonlyArray<string> }>
  | Readonly<{ kind: "style"; target: string; span: Span; styles: ReadonlyArray<string> }>
  | Readonly<{ kind: "classDef"; ids: ReadonlyArray<string>; styles: ReadonlyArray<string> }>
  | Readonly<{ kind: "direction"; direction: Direction }>

/** A statement as the grammar reads it, before the object a `json` statement holds is read. */
type Draft = Exclude<Statement, Json> | (Omit<Json, "json"> & Readonly<{ literal: Token }>)

// ---------------------------------------------------------------------------------------------- lexer

type Token = Readonly<{ name: string; at: number; end: number }>

/** Mermaid's keywords. Each gives way to a longer identifier, as `actors` is one. */
const KEYWORDS: Readonly<Record<string, RegExp>> = {
  USECASE: /usecase-beta/,
  ACTOR: /actor/,
  SYSTEM_BOUNDARY: /systemBoundary/,
  END: /end/,
  DIRECTION: /direction/,
  TD: /TD/,
  TB: /TB/,
  BT: /BT/,
  LR: /LR/,
  RL: /RL/,
  NOTE: /note/,
  FOR: /for/,
  JSON: /json/,
  CLASS_DEF: /classDef/,
  CLASS: /class/,
  STYLE: /style/,
  INCLUDE: /include/i,
  EXTEND: /extend/i,
  TRUE: /true/,
  FALSE: /false/
}

/**
 * Mermaid's tokens in the order its lexer tries them: at each place the first whose pattern matches takes the
 * text there. Blanks are read and dropped. An accessibility line and a comment start a line, with only blanks
 * before them on it. A JSON object follows `json id@`, and a stereotype `<<`, each read by rules of its own.
 */
const TOKENS: ReadonlyArray<readonly [string, RegExp]> = [
  ["BLANK", /[ \t]+/],
  ["ACC_TITLE_LINE", /(?<=(?:^|[\n\r])[ \t]*)accTitle[ \t]*:[^\n\r]*/],
  ["ACC_DESCR_LINE", /(?<=(?:^|[\n\r])[ \t]*)accDescr[ \t]*:[^\n\r]*/],
  ["ACC_DESCR_BLOCK", /(?<=(?:^|[\n\r])[ \t]*)accDescr[ \t]*\{[^}]*\}/],
  ["JSON_DECLARATION_START", /json[ \t]+\w+[ \t]*@[ \t]*(?=\{)/],
  ...Object.entries(KEYWORDS),
  ["BACKWARD_CIRCLE", /o--/],
  ["BACKWARD_CROSS", /x--/],
  ["NUMBER", /\d+\.\d+[A-Za-z]*/],
  ["CSS_IDENTIFIER", /[A-Za-z_]\w*(?:-\w+)+/],
  ["IDENTIFIER", /\w+/],
  ["NEWLINE", /\r\n?|\n/],
  ["MARKDOWN_STRING", /"`[\s\S]*?`"/],
  ["UNCLOSED_MARKDOWN_STRING", /"`[\s\S]*/],
  ["PLAIN_STRING", /"[^\n\r"]*"|'[^\n\r']*'/],
  ["COMMENT", /(?<=(?:^|[\n\r])[ \t]*)%%[^\n\r]*/],
  ["PERCENT", /%/],
  ["GENERALIZATION", /--\|>/],
  ["FORWARD_SOLID", /-{2,}>/],
  ["FORWARD_CIRCLE", /--o/],
  ["FORWARD_CROSS", /--x/],
  ["MARKERLESS_SOLID", /-{2,}/],
  ["DASH", /-/],
  ["DEPENDENCY_ARROW", /\.\.>/],
  ["NUMBER", /\.\d+[A-Za-z]*/],
  ["DOT", /\./],
  ["STEREOTYPE_START", /<</],
  ["BACKWARD_SOLID", /<-{2,}/],
  ["CLASS_SEPARATOR", /:::/],
  ["COLON", /:/],
  ["METADATA_START", /@\{/],
  ["AT", /@/],
  ["LBRACE", /\{/],
  ["RBRACE", /\}/],
  ["LBRACKET", /\[/],
  ["RBRACKET", /\]/],
  ["LPAREN", /\(/],
  ["RPAREN", /\)/],
  ["COMMA", /,/],
  ["HASH_COLOR", /#[\dA-Fa-f]+/],
  ["CSS_ESCAPED_COMMA", /\\,/],
  ["CSS_PUNCTUATION", /[!#$&*+/=?^|~]/],
  ["LABEL_PUNCTUATION", /[;<>\\`]/],
  ["LABEL_SYMBOL", /[^\x20-\x7e\t\n\r]+/]
]

const STICKY = TOKENS.map(([name, pattern]): readonly [string, RegExp] => [name, new RegExp(pattern.source, `${pattern.flags}y`)])

const IDENTIFIER = /\w+/y

/** The token at a place: the first whose pattern matches there, where a keyword gives way to a longer identifier. */
const first = (text: string, at: number): Token | undefined => {
  for (const [name, pattern] of STICKY) {
    pattern.lastIndex = at
    if (!pattern.test(text)) continue
    IDENTIFIER.lastIndex = at
    const longer = Record.has(KEYWORDS, name) && IDENTIFIER.test(text) && IDENTIFIER.lastIndex > pattern.lastIndex
    return { name: longer ? "IDENTIFIER" : name, at, end: longer ? IDENTIFIER.lastIndex : pattern.lastIndex }
  }
  return undefined
}

/**
 * Mermaid's lexer names the first character no token starts with, and skips the characters after it until one
 * could: a quote that opens no string, and any quotes after it that open none.
 */
const unexpected = (text: string, where: Where, from: number, to: number): Failure => {
  const stretch = where([from, to])
  return {
    what: `Error lexing usecase diagram: unexpected character: ->${text.charAt(from)}<- at offset: ${stretch.offset}, skipped ${stretch.end - stretch.offset} characters. at ${said(stretch)}`,
    at: stretch
  }
}

/** A JSON object from its `{` to the `}` that closes it, past braces in strings, or to the text's end where none does. */
const object = (text: string, from: number): Token => {
  let depth = 0
  let quoted = false
  for (let at = from; at < text.length; at++) {
    const character = text.charAt(at)
    if (quoted) {
      if (character === "\\") at++
      else if (character === "\"") quoted = false
    } else if (character === "\"") quoted = true
    else if (character === "{") depth++
    else if (character === "}") {
      depth--
      if (depth === 0) return { name: "JSON_OBJECT_LITERAL", at: from, end: at + 1 }
    }
  }
  return { name: "UNCLOSED_JSON_OBJECT_LITERAL", at: from, end: text.length }
}

/**
 * A stereotype after `<<`: its text up to the first `>>` on the line, where that text isn't blank, or what is left
 * of the line where no `>>` closes it. Where nothing is left of it, the line ends are skipped.
 */
const stereotype = (text: string, where: Where, from: number): Result.Result<ReadonlyArray<Token>, Failure> => {
  const line = Array.headNonEmpty(Str.split(text.slice(from), /[\n\r]/))
  const close = line.indexOf(">>")
  if (close === 0) return Result.succeed([{ name: "STEREOTYPE_END", at: from, end: from + 2 }])
  if (close > 0 && line.slice(0, close).trim() !== "") {
    return Result.succeed([{ name: "STEREOTYPE_TEXT", at: from, end: from + close }, { name: "STEREOTYPE_END", at: from + close, end: from + close + 2 }])
  }
  if (line !== "") return Result.succeed([{ name: "UNCLOSED_STEREOTYPE_TEXT", at: from, end: from + line.length }])
  const ends = Option.getOrElse(Str.search(text.slice(from), /[^\n\r]/), () => text.length - from)
  return Result.fail(unexpected(text, where, from, from + ends))
}

/** The text's tokens, the last of them its end, as Mermaid's lexer reads them. */
const tokens = (text: string, where: Where): Result.Result<Array.NonEmptyReadonlyArray<Token>, Failure> =>
  Result.gen(function*() {
    const out: Array<Token> = []
    for (let at = 0; at < text.length;) {
      const token = first(text, at)
      if (token === undefined) {
        let to = at + 1
        while (to < text.length && first(text, to) === undefined) to++
        return yield* Result.fail(unexpected(text, where, at, to))
      }
      const read = Array.prepend(
        token.name === "JSON_DECLARATION_START" ? [object(text, token.end)] : token.name === "STEREOTYPE_START" ? yield* stereotype(text, where, token.end) : [],
        token
      )
      out.push(...read.filter((item) => item.name !== "BLANK"))
      at = Array.lastNonEmpty(read).end
    }
    return Array.append(out, { name: "EOF", at: text.length, end: text.length })
  })

// ---------------------------------------------------------------------------------------------- parser

const WORD = new Set([...Object.keys(KEYWORDS), "IDENTIFIER"])
const LABEL_TEXT = new Set([
  ...WORD,
  ...["NUMBER", "AT", "COMMA", "COLON", "HASH_COLOR", "CSS_IDENTIFIER", "CSS_ESCAPED_COMMA", "DASH", "DOT", "PERCENT", "CSS_PUNCTUATION", "LABEL_PUNCTUATION", "LABEL_SYMBOL"]
])
const STRINGS = ["PLAIN_STRING", "MARKDOWN_STRING"]
const NAMES = ["IDENTIFIER", ...STRINGS]
const KEYS = ["IDENTIFIER", "PLAIN_STRING"]
const STATEMENTS = ["ACC_TITLE_LINE", "ACC_DESCR_LINE", "ACC_DESCR_BLOCK", "DIRECTION", "ACTOR", "SYSTEM_BOUNDARY", "NOTE", "JSON_DECLARATION_START", "CLASS_DEF", "CLASS", "STYLE"]
const LINE = new Set(["NEWLINE", "COMMENT", ...STATEMENTS, ...NAMES])
const BOUNDARY_LINE = new Set(["NEWLINE", "COMMENT", "ACTOR", ...NAMES])
const STYLE_PARTS = ["WORD", "PLAIN_STRING", "NUMBER", "HASH_COLOR", "CSS_IDENTIFIER", "CSS_ESCAPED_COMMA", "DASH", "DOT", "PERCENT", "CSS_PUNCTUATION", "COLON", "LPAREN", "RPAREN", "LBRACKET", "RBRACKET", "LBRACE", "RBRACE", "AT", "MARKERLESS_SOLID"]
const STYLE_PART = new Set([...WORD, ...STYLE_PARTS])
// Words of PlantUML's that Mermaid turns away where a statement starts, as people are most likely to try them.
const FORBIDDEN = new Set(["allowmixing", "newpage", "package", "rectangle", "skinparam"])

/** A place in a text's tokens, moved along as the grammar reads them. */
type Cursor = Readonly<{
  text: string
  where: Where
  /** The token `ahead` tokens after the one there, or before it where `ahead` is less than 0. Past the last token, the last. */
  peek: (ahead: number) => Token
  now: () => Token
  is: (...names: ReadonlyArray<string>) => boolean
  /** Moves past the token there, and gives it. */
  next: () => Token
}>

const cursor = (text: string, where: Where, tokens: Array.NonEmptyReadonlyArray<Token>): Cursor => {
  let index = 0
  const last = Array.lastNonEmpty(tokens)
  const peek = (ahead: number): Token => tokens[index + ahead] ?? last
  return {
    text,
    where,
    peek,
    now: () => peek(0),
    is: (...names) => names.includes(peek(0).name),
    next: () => {
      const token = peek(0)
      index += 1
      return token
    }
  }
}

const image = (at: Cursor, token: Token): string => at.text.slice(token.at, token.end)

const spanOf = (token: Token): Span => [token.at, token.end]

/** Chevrotain's failure at the token there. */
const fail = (at: Cursor, detail: string): Result.Result<never, Failure> => {
  const stretch = at.where(spanOf(at.now()))
  return Result.fail({ what: `Error parsing usecase diagram: ${detail} at ${said(stretch)}`, at: stretch })
}

const mismatch = (at: Cursor, name: string): Result.Result<never, Failure> => fail(at, `Expecting token of type --> ${name} <-- but found --> '${image(at, at.now())}' <--`)

const expect = (at: Cursor, name: string): Result.Result<Token, Failure> => (at.is(name) ? Result.succeed(at.next()) : mismatch(at, name))

/** Where none of the grammar's choices fits: each sequence of tokens one of them starts with. */
const noChoice = (at: Cursor, sequences: ReadonlyArray<string>): Result.Result<never, Failure> =>
  fail(at, `Expecting: one of these possible Token sequences:\n${sequences.map((sequence, index) => `  ${index + 1}. [${sequence}]`).join("\n")}\nbut found: '${image(at, at.now())}'`)

const lineEnd = (at: Cursor): Result.Result<void, Failure> => {
  if (at.is("NEWLINE")) at.next()
  else if (!at.is("EOF")) return noChoice(at, ["NEWLINE", "EOF"])
  return Result.void
}

const ended = (at: Cursor, read: ReadonlyArray<Draft>): Result.Result<ReadonlyArray<Draft>, Failure> => Result.map(lineEnd(at), () => read)

/** One or more of what `item` reads, with a comma between each. */
const commas = <A>(at: Cursor, item: () => Result.Result<A, Failure>): Result.Result<Array.NonEmptyReadonlyArray<A>, Failure> =>
  Result.gen(function*() {
    const list: Array.NonEmptyArray<A> = [yield* item()]
    while (at.is("COMMA")) {
      at.next()
      list.push(yield* item())
    }
    return list
  })

const identifiers = (at: Cursor) => commas(at, () => expect(at, "IDENTIFIER"))

/** The words of a token, without its quotes where it is a string. */
const quoted = (at: Cursor, token: Token): Label => {
  const trim = token.name === "MARKDOWN_STRING" ? 2 : token.name === "PLAIN_STRING" ? 1 : 0
  const span: Span = [token.at + trim, token.end - trim]
  return { text: at.text.slice(...span), markdown: token.name === "MARKDOWN_STRING", span }
}

/** The id made from a label. */
const made = (label: string): string => label.replace(/\W/g, "_")

/** A string, or the tokens of a label up to what ends them, as written. */
const label = (at: Cursor): Result.Result<Label, Failure> => {
  if (at.is(...STRINGS)) return Result.succeed(quoted(at, at.next()))
  if (!LABEL_TEXT.has(at.now().name)) return noChoice(at, [...STRINGS, "LABEL_TEXT"])
  const from = at.next().at
  while (LABEL_TEXT.has(at.now().name)) at.next()
  const span: Span = [from, at.peek(-1).end]
  return Result.succeed({ text: at.text.slice(...span), markdown: false, span })
}

const property = (at: Cursor): Result.Result<Property, Failure> =>
  Result.gen(function*() {
    if (!at.is(...KEYS)) return yield* noChoice(at, KEYS)
    const key = quoted(at, at.next())
    yield* expect(at, "COLON")
    if (!at.is(...KEYS, "TRUE", "FALSE")) return yield* noChoice(at, [...KEYS, "TRUE", "FALSE"])
    const value = at.next()
    return { key: key.text, value: value.name === "TRUE" ? true : value.name === "FALSE" ? false : quoted(at, value).text, span: key.span }
  })

/**
 * Whether another property follows. A comma or line ends before the closing brace don't count, but Chevrotain
 * looks only three tokens ahead, so a comma and two line ends, or three line ends, are taken for a separator, and
 * the brace after them is then wrong.
 */
const separates = (at: Cursor): boolean => {
  const [a, b, c] = [at.peek(0).name, at.peek(1).name, at.peek(2).name]
  if (a === "COMMA") return KEYS.includes(b) || (b === "NEWLINE" && (c === "NEWLINE" || KEYS.includes(c)))
  return a === "NEWLINE" && (b === "COMMA" || KEYS.includes(b) || (b === "NEWLINE" && (c === "NEWLINE" || c === "COMMA" || KEYS.includes(c))))
}

/** `@{ key: value, ... }`, the pairs on a line each or with commas between. */
const metadata = (at: Cursor): Result.Result<ReadonlyArray<Property>, Failure> =>
  Result.gen(function*() {
    const lineEnds = (): void => {
      while (at.is("NEWLINE")) at.next()
    }
    yield* expect(at, "METADATA_START")
    lineEnds()
    const properties: Array<Property> = []
    if (at.is(...KEYS)) {
      properties.push(yield* property(at))
      while (separates(at)) {
        lineEnds()
        if (at.is("COMMA")) at.next()
        lineEnds()
        properties.push(yield* property(at))
      }
      if (at.is("COMMA")) at.next()
      lineEnds()
    }
    yield* expect(at, "RBRACE")
    return properties
  })

/** The classes after `:::`, with a comma between each. */
const classes = (at: Cursor): Result.Result<ReadonlyArray<string>, Failure> => {
  if (!at.is("CLASS_SEPARATOR")) return Result.succeed([])
  at.next()
  return Result.map(identifiers(at), Array.map((token) => image(at, token)))
}

type Named = Name & Readonly<{ shape: Shape | undefined }>

/** An id, with a label in parentheses or, where `brackets`, in brackets; or a string, its label, with an id made from it. */
const name = (at: Cursor, brackets: boolean): Result.Result<Named, Failure> =>
  Result.gen(function*() {
    const token = at.now()
    if (at.is(...STRINGS)) {
      at.next()
      const words = quoted(at, token)
      return { id: made(words.text), label: words, span: words.span, generated: true, shape: undefined }
    }
    if (!at.is("IDENTIFIER")) return yield* noChoice(at, NAMES)
    at.next()
    const named = { id: image(at, token), span: spanOf(token), generated: false }
    const open = at.now().name
    if (open !== "LPAREN" && !(brackets && open === "LBRACKET")) return { ...named, label: quoted(at, token), shape: undefined }
    at.next()
    const words = yield* label(at)
    yield* expect(at, open === "LPAREN" ? "RPAREN" : "RBRACKET")
    return { ...named, label: words, shape: open === "LPAREN" ? "ellipse" : "rect" }
  })

/** A name and what may follow it. One that has a shape, metadata or a stereotype says something of itself, so it declares itself. */
type Item = Named & Readonly<{ metadata: ReadonlyArray<Property>; stereotype: string | undefined; classes: ReadonlyArray<string>; explicit: boolean }>

const element = (at: Cursor, actor: boolean): Result.Result<Item, Failure> =>
  Result.gen(function*() {
    const named = yield* name(at, !actor)
    const properties = at.is("METADATA_START") ? yield* metadata(at) : undefined
    let stereotypeOf: string | undefined
    if (at.is("STEREOTYPE_START")) {
      at.next()
      stereotypeOf = image(at, yield* expect(at, "STEREOTYPE_TEXT")).trim()
      yield* expect(at, "STEREOTYPE_END")
    }
    return {
      ...named,
      metadata: properties ?? [],
      stereotype: stereotypeOf,
      classes: yield* classes(at),
      explicit: named.shape !== undefined || properties !== undefined || stereotypeOf !== undefined
    }
  })

const declared = (item: Item, kind: Element["kind"], parent: Name | undefined): Element => ({
  kind,
  id: item.id,
  label: item.label,
  span: item.span,
  generated: item.generated,
  parent,
  shape: item.shape,
  metadata: item.metadata,
  stereotype: item.stereotype,
  classes: item.classes
})

const endOf = (item: Item, declares: boolean): End => ({ id: item.id, label: item.label, span: item.span, generated: item.generated, declares, classed: item.classes.length > 0 })

/** Whether a label and then `--` or one of `closers` come next: a label between the parts of an arrow. */
const labeled = (at: Cursor, closers: ReadonlyArray<string>): boolean => {
  const part = (name: string): boolean => LABEL_TEXT.has(name) || STRINGS.includes(name)
  if (!part(at.now().name)) return false
  for (let ahead = 1;; ahead++) {
    const next = at.peek(ahead).name
    if (next === "MARKERLESS_SOLID" || closers.includes(next)) return true
    if (!part(next)) return false
  }
}

/** The ranks an arrow asks for between its ends: one more for each dash past the second. */
const length = (arrow: Token): number => arrow.end - arrow.at - (arrow.name === "MARKERLESS_SOLID" ? 0 : 1) - 1

type Link = Readonly<{ type: RelationshipType; arrow: Arrow; label: Label | undefined; length: number }>

const association = (arrow: Arrow, ranks: number, words?: Label): Link => ({ type: "association", arrow, label: words, length: ranks })

/** The arrow that closes a label after `--`, as the word it gives. */
const CLOSERS: Readonly<Record<string, Arrow>> = { FORWARD_SOLID: "arrow", MARKERLESS_SOLID: "line", FORWARD_CIRCLE: "circle", FORWARD_CROSS: "cross" }

/** A label and the `--` after it, which ends an arrow that starts at its other end. */
const back = (at: Cursor, arrow: Arrow, ranks: (close: Token) => number): Result.Result<Link, Failure> =>
  Result.gen(function*() {
    const words = yield* label(at)
    return association(arrow, ranks(yield* expect(at, "MARKERLESS_SOLID")), words)
  })

/** How each arrow reads, in the order Mermaid's grammar lists them. Only the shortest of those a label can stand in opens one. */
const ARROWS: Readonly<Record<string, (at: Cursor, arrow: Token) => Result.Result<Link, Failure>>> = {
  DEPENDENCY_ARROW: (at) =>
    Result.gen(function*() {
      yield* expect(at, "COLON")
      if (!at.is("INCLUDE", "EXTEND")) return yield* noChoice(at, ["INCLUDE", "EXTEND"])
      return { type: at.next().name === "INCLUDE" ? "include" : "extend", arrow: "arrow", label: undefined, length: 1 }
    }),
  GENERALIZATION: () => Result.succeed({ type: "generalization", arrow: "arrow", label: undefined, length: 1 }),
  FORWARD_SOLID: (_, arrow) => Result.succeed(association("arrow", length(arrow))),
  BACKWARD_SOLID: (at, arrow) => (arrow.end - arrow.at === 3 && labeled(at, []) ? back(at, "back", length) : Result.succeed(association("back", length(arrow)))),
  MARKERLESS_SOLID: (at, arrow) =>
    arrow.end - arrow.at !== 2 || !labeled(at, Object.keys(CLOSERS)) ? Result.succeed(association("line", length(arrow))) : Result.gen(function*() {
      const words = yield* label(at)
      const close = Record.get(CLOSERS, at.now().name)
      if (Option.isNone(close)) return yield* noChoice(at, Object.keys(CLOSERS))
      const closing = at.next()
      return association(close.value, close.value === "arrow" || close.value === "line" ? length(closing) : 1, words)
    }),
  FORWARD_CIRCLE: () => Result.succeed(association("circle", 1)),
  BACKWARD_CIRCLE: (at) => (labeled(at, []) ? back(at, "circle-back", () => 1) : Result.succeed(association("circle-back", 1))),
  FORWARD_CROSS: () => Result.succeed(association("cross", 1)),
  BACKWARD_CROSS: (at) => (labeled(at, []) ? back(at, "cross-back", () => 1) : Result.succeed(association("cross-back", 1)))
}

const RELATION = new Set(["IDENTIFIER", ...Object.keys(ARROWS)])
const FOLLOWS_NAME = ["STEREOTYPE_START", "CLASS_SEPARATOR", "IDENTIFIER", ...Object.keys(ARROWS), "NEWLINE", "EOF"]
const METADATA_FIRST = ["NEWLINE", "IDENTIFIER", "PLAIN_STRING", "RBRACE"]

/** The token sequences a statement starts with, as Chevrotain lists them where none fits. */
const SEQUENCES = ((): ReadonlyArray<string> => {
  const metadataFor = NAMES.flatMap((name) => METADATA_FIRST.map((next) => `${name}, METADATA_START, ${next}`))
  const entities = NAMES.flatMap((name) => (name === "IDENTIFIER" ? ["LPAREN", "LBRACKET", ...FOLLOWS_NAME] : FOLLOWS_NAME).map((next) => `${name}, ${next}`))
  return [...STATEMENTS, ...metadataFor, ...entities, ...metadataFor]
})()

type Tail = Link & Readonly<{ id: Readonly<{ id: string; span: Span }> | undefined; to: Item; span: Span }>

/** What follows a relationship's source: an id and `@` where it has one, its arrow, and its target. */
const tail = (at: Cursor): Result.Result<Tail, Failure> =>
  Result.gen(function*() {
    const from = at.now()
    const id = at.is("IDENTIFIER") && at.peek(1).name === "AT" ? { id: image(at, from), span: spanOf(from) } : undefined
    if (id !== undefined) {
      at.next()
      at.next()
    }
    const reads = Record.get(ARROWS, at.now().name)
    if (Option.isNone(reads)) return yield* noChoice(at, Object.keys(ARROWS))
    const link = yield* reads.value(at, at.next())
    const to = yield* element(at, false)
    return { ...link, id, to, span: [from.at, at.peek(-1).end] }
  })

/** A relationship's statements: its target where the mention declares it, and the relationship. */
const related = (from: Item, declares: boolean, link: Tail): ReadonlyArray<Draft> => [
  ...(link.to.explicit ? [declared(link.to, "usecase", undefined)] : []),
  { kind: "relationship", from: endOf(from, declares), to: endOf(link.to, link.to.explicit), span: link.span, id: link.id, type: link.type, arrow: link.arrow, label: link.label, length: link.length }
]

/** `actor A, B` declares actors. At the top, `actor A --> B` declares one and relates it. */
const actors = (at: Cursor, parent: Name | undefined): Result.Result<ReadonlyArray<Draft>, Failure> =>
  Result.gen(function*() {
    at.next()
    const items = yield* commas(at, () => element(at, true))
    const link = items.length === 1 && parent === undefined && RELATION.has(at.now().name) ? yield* tail(at) : undefined
    yield* lineEnd(at)
    const actorsOf = items.map((item) => declared(item, "actor", parent))
    return link === undefined ? actorsOf : [...actorsOf, ...related(Array.headNonEmpty(items), true, link)]
  })

/** A use case, which a line of its own declares. At the top, it may start a relationship. */
const entity = (at: Cursor, parent: Name | undefined): Result.Result<ReadonlyArray<Draft>, Failure> =>
  Result.gen(function*() {
    const source = yield* element(at, false)
    const link = parent === undefined && RELATION.has(at.now().name) ? yield* tail(at) : undefined
    yield* lineEnd(at)
    if (link === undefined) return [declared({ ...source, shape: source.shape ?? "ellipse" }, "usecase", parent)]
    return [...(source.explicit ? [declared(source, "usecase", undefined)] : []), ...related(source, source.explicit, link)]
  })

/** `systemBoundary`, its name, its body of actors and use cases, and `end`. Its metadata counts once the body is read. */
const boundary = (at: Cursor): Result.Result<ReadonlyArray<Draft>, Failure> =>
  Result.gen(function*() {
    at.next()
    const { shape: _, ...named } = yield* name(at, true)
    const properties = at.is("METADATA_START") ? yield* metadata(at) : undefined
    const classesOf = yield* classes(at)
    yield* lineEnd(at)
    const body: Array<Draft> = []
    while (BOUNDARY_LINE.has(at.now().name)) body.push(...(yield* line(at, named)))
    yield* expect(at, "END")
    yield* lineEnd(at)
    return [
      { kind: "boundary", ...named, classes: classesOf },
      ...body,
      ...(properties === undefined ? [] : [{ kind: "metadata", target: named.id, span: named.span, properties } satisfies Draft])
    ]
  })

const style = (at: Cursor): Result.Result<string, Failure> =>
  Result.gen(function*() {
    const from = at.now().at
    if (at.is("MARKERLESS_SOLID")) {
      at.next()
      if (!WORD.has(at.now().name)) return yield* mismatch(at, "WORD")
    } else if (!WORD.has(at.now().name) && !at.is("CSS_IDENTIFIER")) return yield* noChoice(at, ["WORD", "CSS_IDENTIFIER", "MARKERLESS_SOLID"])
    at.next()
    yield* expect(at, "COLON")
    if (!STYLE_PART.has(at.now().name)) {
      const parts = STYLE_PARTS.map((part) => `[${part}]`).join(" ,")
      return yield* fail(at, `Expecting: expecting at least one iteration which starts with one of these possible Token sequences::\n  <${parts}>\nbut found: '${image(at, at.now())}'`)
    }
    while (STYLE_PART.has(at.now().name)) at.next()
    // The value is taken as written, so the spaces in `1px solid red` stay.
    return at.text.slice(from, at.peek(-1).end).replaceAll("\\,", ",")
  })

const styles = (at: Cursor) => commas(at, () => style(at))

const DIRECTIONS: Readonly<Record<string, Direction>> = { TD: "TB", TB: "TB", BT: "BT", LR: "LR", RL: "RL" }

/** A statement that starts with a name: metadata given to it, or a use case and maybe a relationship. */
const named = (at: Cursor): Result.Result<ReadonlyArray<Draft>, Failure> => {
  const token = at.now()
  const after = at.peek(1).name
  if (after === "METADATA_START") {
    if (!METADATA_FIRST.includes(at.peek(2).name)) return noChoice(at, SEQUENCES)
    at.next()
    const words = quoted(at, token)
    const target = token.name === "IDENTIFIER" ? words.text : made(words.text)
    return Result.flatMap(metadata(at), (properties) => ended(at, [{ kind: "metadata", target, span: words.span, properties }]))
  }
  const follows = FOLLOWS_NAME.includes(after) || (token.name === "IDENTIFIER" && (after === "LPAREN" || after === "LBRACKET"))
  if (!follows || (token.name === "IDENTIFIER" && FORBIDDEN.has(image(at, token).toLowerCase()))) return noChoice(at, SEQUENCES)
  return entity(at, undefined)
}

const statement = (at: Cursor): Result.Result<ReadonlyArray<Draft>, Failure> =>
  Result.gen(function*() {
    const token = at.now()
    switch (token.name) {
      case "ACC_TITLE_LINE":
      case "ACC_DESCR_LINE":
      case "ACC_DESCR_BLOCK":
        // The model keeps no accessible title or description.
        at.next()
        return yield* ended(at, [])
      case "DIRECTION": {
        at.next()
        const direction = Record.get(DIRECTIONS, at.now().name)
        if (Option.isNone(direction)) return yield* noChoice(at, Object.keys(DIRECTIONS))
        at.next()
        return yield* ended(at, [{ kind: "direction", direction: direction.value }])
      }
      case "ACTOR":
        return yield* actors(at, undefined)
      case "SYSTEM_BOUNDARY":
        return yield* boundary(at)
      case "NOTE": {
        at.next()
        yield* expect(at, "FOR")
        const target = yield* expect(at, "IDENTIFIER")
        const words = yield* label(at)
        return yield* ended(at, [{ kind: "note", target: image(at, target), span: spanOf(target), label: words }])
      }
      case "JSON_DECLARATION_START": {
        at.next()
        const literal = yield* expect(at, "JSON_OBJECT_LITERAL")
        const classesOf = yield* classes(at)
        // The declaration is `json`, blanks, the id and `@`.
        const rest = image(at, token).slice(4).trimStart()
        const id = rest.slice(0, rest.search(/\W/))
        const from = token.end - rest.length
        return yield* ended(at, [{ kind: "json", id, span: [from, from + id.length], classes: classesOf, literal }])
      }
      case "CLASS_DEF": {
        at.next()
        const ids = yield* identifiers(at)
        const stylesOf = yield* styles(at)
        return yield* ended(at, [{ kind: "classDef", ids: ids.map((id) => image(at, id)), styles: stylesOf }])
      }
      case "CLASS": {
        at.next()
        const targets = yield* identifiers(at)
        const classesOf = yield* identifiers(at)
        const targetsOf = targets.map((target) => ({ id: image(at, target), span: spanOf(target) }))
        return yield* ended(at, [{ kind: "class", targets: targetsOf, classes: classesOf.map((name) => image(at, name)) }])
      }
      case "STYLE": {
        at.next()
        const target = yield* expect(at, "IDENTIFIER")
        const stylesOf = yield* styles(at)
        return yield* ended(at, [{ kind: "style", target: image(at, target), span: spanOf(target), styles: stylesOf }])
      }
      default:
        return yield* named(at)
    }
  })

/** A line of the text, or where `parent` names a boundary, of its body. */
const line = (at: Cursor, parent: Name | undefined): Result.Result<ReadonlyArray<Draft>, Failure> => {
  if (at.is("NEWLINE")) {
    at.next()
    return Result.succeed([])
  }
  if (at.is("COMMENT")) {
    at.next()
    return ended(at, [])
  }
  if (parent === undefined) return statement(at)
  return at.is("ACTOR") ? actors(at, parent) : entity(at, parent)
}

/** The text's statements, in the order it gives them. */
export const parse = (text: string, where: Where): Result.Result<ReadonlyArray<Statement>, Failure> =>
  Result.gen(function*() {
    const at = cursor(text, where, yield* tokens(text, where))
    yield* expect(at, "USECASE")
    yield* lineEnd(at)
    const drafts: Array<Draft> = []
    while (LINE.has(at.now().name)) drafts.push(...(yield* line(at, undefined)))
    if (!at.is("EOF")) return yield* fail(at, `Redundant input, expecting EOF but found: ${image(at, at.now())}`)
    // Mermaid reads the object of each `json` statement only once the whole text reads.
    const statements: Array<Statement> = []
    for (const draft of drafts) {
      if (draft.kind !== "json") statements.push(draft)
      else statements.push({ kind: "json", id: draft.id, span: draft.span, classes: draft.classes, json: yield* json(text, where, draft.literal) })
    }
    return statements
  })

// ---------------------------------------------------------------------------------------------- json

/**
 * JSON text written compactly, with each object's keys in the order they were written, which `JSON.parse` doesn't
 * keep for a key that is a number; a key given twice keeps its first place and takes its last value, as
 * `JSON.parse` gives it. Where the text isn't JSON, the offset where it stops being JSON, as Pele finds it.
 */
const compact = (text: string): Result.Result<string, number> => {
  let at = 0
  const blank = (): void => {
    while (/[ \t\n\r]/.test(text.charAt(at))) at++
  }
  const digits = (): boolean => {
    const from = at
    while (/\d/.test(text.charAt(at))) at++
    return at > from
  }
  // Up to its closing quote, or to where it stops being a string: its end, a control character, or a backslash
  // that starts no escape, where the place is the character after the backslash or after its `u`.
  const STRING = /"(?:[^"\\\u0000-\u001f]|\\["\\/bfnrt]|\\u[\dA-Fa-f]{4})*/y
  const string = (): Result.Result<string, number> => {
    STRING.lastIndex = at
    STRING.test(text)
    const end = STRING.lastIndex
    if (text.charAt(end) !== "\"") return Result.fail(text.charAt(end) !== "\\" ? end : text.charAt(end + 1) === "u" ? end + 2 : end + 1)
    const raw = text.slice(at, end + 1)
    at = end + 1
    return Result.succeed(JSON.stringify(JSON.parse(raw)))
  }
  const word = (written: string): Result.Result<string, number> => {
    let matched = 0
    while (matched < written.length && text.charAt(at + matched) === written.charAt(matched)) matched++
    if (matched < written.length) return Result.fail(at + matched)
    at += matched
    return Result.succeed(written)
  }
  const number = (): Result.Result<string, number> => {
    const from = at
    if (text.charAt(at) === "-") at++
    if (text.charAt(at) === "0") at++
    else if (!digits()) return Result.fail(at)
    if (text.charAt(at) === ".") {
      at++
      if (!digits()) return Result.fail(at)
    }
    if (/[eE]/.test(text.charAt(at))) {
      at++
      if (/[+-]/.test(text.charAt(at))) at++
      if (!digits()) return Result.fail(at)
    }
    return Result.succeed(JSON.stringify(Number(text.slice(from, at))))
  }
  // The items of an object or an array after its opening character, up to `close`, with a comma between each.
  const items = <A>(close: string, item: () => Result.Result<A, number>): Result.Result<ReadonlyArray<A>, number> =>
    Result.gen(function*() {
      at++
      blank()
      const read: Array<A> = []
      if (text.charAt(at) === close) {
        at++
        return read
      }
      for (;;) {
        read.push(yield* item())
        blank()
        const after = text.charAt(at)
        if (after !== "," && after !== close) return yield* Result.fail(at)
        at++
        if (after === close) return read
        blank()
      }
    })
  const pair = (): Result.Result<readonly [string, string], number> =>
    Result.gen(function*() {
      if (text.charAt(at) !== "\"") return yield* Result.fail(at)
      const key = yield* string()
      blank()
      if (text.charAt(at) !== ":") return yield* Result.fail(at)
      at++
      return [key, yield* value()]
    })
  const value = (): Result.Result<string, number> => {
    blank()
    const first = text.charAt(at)
    if (first === "{") return Result.map(items("}", pair), (pairs) => `{${[...new Map(pairs)].map(([key, item]) => `${key}:${item}`).join(",")}}`)
    if (first === "[") return Result.map(items("]", value), (values) => `[${values.join(",")}]`)
    if (first === "\"") return string()
    if (first === "t") return word("true")
    if (first === "f") return word("false")
    if (first === "n") return word("null")
    if (first === "-" || /\d/.test(first)) return number()
    return Result.fail(at)
  }
  return value()
}

/** Where an offset into a text is, counting from the line and column the text starts at. */
const within = (text: string, offset: number, origin: Place): readonly [line: number, column: number] => {
  const lines = Str.split(text.slice(0, offset), "\n")
  const last = Array.lastNonEmpty(lines).length
  return lines.length === 1 ? [origin.line, origin.column + last] : [origin.line + lines.length - 1, last + 1]
}

/**
 * Where an engine's words say a text stops being JSON, where they say: some give an offset, some a line and column.
 * None says the text ended early, as the object read is closed.
 */
const stated = (words: string, text: string, origin: Place): readonly [line: number, column: number] | undefined => {
  const position = /\bposition (\d+)\b/.exec(words)
  if (position !== null) return within(text, Number(position[1]), origin)
  const local = /\bline (\d+) column (\d+)\b/.exec(words)
  if (local === null) return undefined
  const [line, column] = [Number(local[1]), Number(local[2])]
  return [origin.line + line - 1, line === 1 ? origin.column + column - 1 : column]
}

/**
 * A `json` statement's object, compact, or the engine's words for why `JSON.parse` can't read it, with where. It
 * is read with its codes as the author wrote them, as Pele puts a failure in that text, and the model gives them so.
 */
const json = (text: string, where: Where, literal: Token): Result.Result<string, Failure> => {
  const written = writtenCodes(text.slice(literal.at, literal.end))
  return Result.mapError(compact(written), (stop) => {
    const origin = where(spanOf(literal))
    const parsed = Result.try(() => JSON.parse(written))
    const words = Result.isFailure(parsed) ? messageOf(parsed.failure) : ""
    const [line, column] = stated(words, written, origin) ?? within(written, stop, origin)
    return { what: `Invalid JSON: ${words} (line ${line}, column ${column})`, at: { line, column, offset: origin.offset } }
  })
}
