/**
 * Mermaid's grammar for `erDiagram`: its lexer's rules as a table, in the order its grammar file has them, and
 * its statements read from the tokens by hand. What comes out is what the lines say, with each relationship's
 * marks as the model's cardinalities.
 *
 * The rules and the grammar are Mermaid's, from packages/mermaid/src/diagrams/er/parser/erDiagram.jison, which
 * Mermaid publishes under its MIT licence; the licence's text is in test/corpus/LICENSE-mermaid. Where Pele 1.13.0
 * reads a text otherwise, this reads it as Pele does, and says so.
 */
import { Result } from "effect"
import type { Cardinality, Direction } from "../../types/Er.ts"
import * as Grammar from "../../mermaid/Grammar.ts"
import * as Jison from "./Jison.ts"

export type Attribute = Readonly<{ type: string; name: string; keys: ReadonlyArray<string>; comment: string }>

/** An entity as a relationship names it, with the classes `:::` gives it. */
export type Named = Readonly<{ name: string; classes: ReadonlyArray<string> }>

export type Statement =
  /** An entity, its alias between brackets or "" where it has none, and the attributes of its block. */
  | Readonly<{ is: "entity"; name: string; alias: string; classes: ReadonlyArray<string>; attributes: ReadonlyArray<Attribute> }>
  | Readonly<{
    is: "relationship"
    from: Named
    to: Named
    label: string
    identifying: boolean
    fromCardinality: Cardinality
    toCardinality: Cardinality
  }>
  /** `keyword` is the word as the line has it, which Mermaid's grammar gives a subgraph that holds the line. */
  | Readonly<{ is: "classDef" | "style"; keyword: string; ids: ReadonlyArray<string>; styles: ReadonlyArray<string> }>
  | Readonly<{ is: "class"; keyword: string; ids: ReadonlyArray<string>; classes: ReadonlyArray<string> }>
  | Readonly<{ is: "direction"; way: Direction }>
  /** A title or a description for a reader of the screen. */
  | Readonly<{ is: "accessible"; text: string }>
  | Readonly<{ is: "subgraph"; id: string; title: string; holds: ReadonlyArray<Statement> }>

const rule = Jison.rule

/** A line with `direction TB` anywhere on it is that statement, all of it. */
const directions = ["tb", "bt", "rl", "lr"].map((way) => rule("INITIAL", new RegExp(`.*direction\\s+${way}[^\\n]*`), { token: `direction_${way}` }))

/** A token named by the character it is, as Jison's `return yytext[0]` names it. */
const itself = (matched: string): string => matched

/** A quoted name or role without its quotes. */
const unquoted = (matched: string): string => matched.slice(1, -1)

// Mermaid's file writes the rule for `#` twice; the second is never reached and isn't here.
const RULES: ReadonlyArray<Jison.Rule> = [
  rule("INITIAL", /accTitle\s*:\s*/, { token: "acc_title", enter: "acc_title" }),
  rule("acc_title", /[^\n]*/, { token: "acc_title_value", leave: true }),
  rule("INITIAL", /accDescr\s*:\s*/, { token: "acc_descr", enter: "acc_descr" }),
  rule("acc_descr", /[^\n]*/, { token: "acc_descr_value", leave: true }),
  rule("INITIAL", /accDescr\s*\{\s*/, { enter: "acc_descr_multiline" }),
  rule("acc_descr_multiline", /\}/, { leave: true }),
  rule("acc_descr_multiline", /[^}]*/, { token: "acc_descr_multiline_value" }),
  ...directions,
  rule("INITIAL", /[ \t\r]+/),
  rule("INITIAL", /\n+/, { token: "NEWLINE" }),
  rule("INITIAL", /"[^"%\r\n\v\b\\]+"/, { token: "ENTITY_NAME", text: unquoted }),
  rule("INITIAL", /"[^"]*"/, { token: "WORD", text: unquoted }),
  rule("INITIAL", /erDiagram\b/, { token: "ER_DIAGRAM" }),
  rule("INITIAL", /\{/, { token: "BLOCK_START", enter: "block" }),
  rule("INITIAL", /#/, { token: "BRKT" }),
  rule("INITIAL", /,/, { token: "COMMA" }),
  rule("INITIAL", /:::/, { token: "STYLE_SEPARATOR" }),
  rule("INITIAL", /:/, { token: "COLON" }),
  rule("block", /\s+/),
  rule("block", /\b(?:PK|FK|UK)\b/, { token: "ATTRIBUTE_KEY" }),
  rule("block", /[^\s]*~.*~[^\s]*/, { token: "ATTRIBUTE_WORD" }),
  rule("block", /[*A-Za-z_\u00C0-\uFFFF][A-Za-z0-9\-_[\]().,\u00C0-\uFFFF*]*/, { token: "ATTRIBUTE_WORD" }),
  rule("block", /`/, { enter: "block_bq" }),
  rule("block_bq", /[^`]+/, { token: "ATTRIBUTE_WORD" }),
  rule("block_bq", /`/, { leave: true }),
  rule("block", /"[^"]*"/, { token: "COMMENT", text: unquoted }),
  rule("block", /\}/, { token: "BLOCK_STOP", leave: true }),
  rule("block", /./, { token: itself }),
  rule("INITIAL", /\[/, { token: "SQS" }),
  rule("INITIAL", /\]/, { token: "SQE" }),
  rule("INITIAL", /style\b/, { token: "STYLE", enter: "style" }),
  rule("style", /\n+/, { token: "NEWLINE", leave: true }),
  rule("style", /\s+/),
  rule("style", /:/, { token: "COLON" }),
  rule("style", /,/, { token: "COMMA" }),
  rule("style", /#/, { token: "BRKT" }),
  rule("INITIAL", /classDef\b/, { token: "CLASSDEF", enter: "style" }),
  rule("INITIAL", /class\b/, { token: "CLASS" }),
  rule("INITIAL", /subgraph\b/, { token: "SUBGRAPH" }),
  rule("INITIAL", /end\b\s*/, { token: "END" }),
  rule("INITIAL", /one or zero\b/, { token: "ZERO_OR_ONE" }),
  rule("INITIAL", /one or more\b/, { token: "ONE_OR_MORE" }),
  rule("INITIAL", /one or many\b/, { token: "ONE_OR_MORE" }),
  rule("INITIAL", /1\+/, { token: "ONE_OR_MORE" }),
  rule("INITIAL", /\|o\b/, { token: "ZERO_OR_ONE" }),
  rule("INITIAL", /zero or one\b/, { token: "ZERO_OR_ONE" }),
  rule("INITIAL", /zero or more\b/, { token: "ZERO_OR_MORE" }),
  rule("INITIAL", /zero or many\b/, { token: "ZERO_OR_MORE" }),
  rule("INITIAL", /0\+/, { token: "ZERO_OR_MORE" }),
  rule("INITIAL", /\}o\b/, { token: "ZERO_OR_MORE" }),
  rule("INITIAL", /many\(0\)/, { token: "ZERO_OR_MORE" }),
  rule("INITIAL", /many\(1\)/, { token: "ONE_OR_MORE" }),
  rule("INITIAL", /many\b/, { token: "ZERO_OR_MORE" }),
  rule("INITIAL", /\}\|/, { token: "ONE_OR_MORE" }),
  rule("INITIAL", /one\b/, { token: "ONLY_ONE" }),
  rule("INITIAL", /only one\b/, { token: "ONLY_ONE" }),
  rule("INITIAL", /[0-9]+\.[0-9]+/, { token: "DECIMAL_NUM" }),
  rule("INITIAL", /1(?=\s+[A-Za-z_"'])/, { token: "ONLY_ONE" }),
  rule("INITIAL", /1(?=\s+[0-9])/, { token: "ONLY_ONE" }),
  rule("INITIAL", /1(?=--|\.\.|\.-|-\.)/, { token: "ONLY_ONE" }),
  rule("INITIAL", /1\b/, { token: "ENTITY_ONE" }),
  rule("INITIAL", /[0-9]+/, { token: "NUM" }),
  rule("INITIAL", /\|\|/, { token: "ONLY_ONE" }),
  rule("INITIAL", /o\|/, { token: "ZERO_OR_ONE" }),
  rule("INITIAL", /o\{/, { token: "ZERO_OR_MORE" }),
  rule("INITIAL", /\|\{/, { token: "ONE_OR_MORE" }),
  rule("INITIAL", /u(?=[.\-|])/, { token: "MD_PARENT" }),
  rule("INITIAL", /\.\./, { token: "NON_IDENTIFYING" }),
  rule("INITIAL", /--/, { token: "IDENTIFYING" }),
  rule("INITIAL", /to\b/, { token: "IDENTIFYING" }),
  rule("INITIAL", /optionally to\b/, { token: "NON_IDENTIFYING" }),
  rule("INITIAL", /\.-/, { token: "NON_IDENTIFYING" }),
  rule("INITIAL", /-\./, { token: "NON_IDENTIFYING" }),
  rule("style", /(?:[^\x00-\x7F]|\w|-|\*)+/, { token: "STYLE_TEXT" }),
  rule("style", /;/, { token: "SEMI" }),
  rule("INITIAL", /(?:[^\x00-\x7F]|\w|-|\*|\.)+/, { token: "UNICODE_TEXT" }),
  rule("INITIAL", /./, { token: itself }),
  rule("INITIAL", /$/, { token: "EOF" })
]

const lex = Jison.lexer(RULES, { anyCase: true })

/** The marks at either end of a relationship's line. */
const CARDINALITIES: Readonly<Record<string, Cardinality>> = {
  ZERO_OR_ONE: "zero-or-one",
  ZERO_OR_MORE: "zero-or-more",
  ONE_OR_MORE: "one-or-more",
  ONLY_ONE: "only-one",
  MD_PARENT: "parent"
}

/** The tokens a name can be. */
const NAMES = ["UNICODE_TEXT", "NUM", "ENTITY_NAME", "DECIMAL_NUM", "ENTITY_ONE"]

/** The tokens a style is made of, run together. */
const STYLE_PARTS = ["STYLE_TEXT", "COLON", "NUM", "BRKT"]

/** The tokens a statement starts with, as Pele lists them where it finds none of them. */
const STARTS = "'EOF', 'NEWLINE', 'title', 'acc_title', 'acc_descr', 'acc_descr_multiline_value', 'SUBGRAPH', 'direction_tb', "
  + `'direction_bt', 'direction_rl', 'direction_lr', 'CLASSDEF', 'CLASS', 'STYLE', ${Jison.expecting(NAMES)}`

/** A text's statements. A text the grammar doesn't allow fails as Pele's parser fails on it, at the place `place` gives. */
export const parse = (text: string, place = Grammar.placeIn(text)): Result.Result<ReadonlyArray<Statement>, Grammar.Failure> => {
  const at = Jison.cursor(lex(text), place)

  const name = (): Result.Result<string, Grammar.Failure> => at.take(...NAMES)

  /** An id as `class` and `style` name one. */
  const id = (): Result.Result<string, Grammar.Failure> => at.take("UNICODE_TEXT", "STYLE_TEXT")

  /** The end of a statement that must end: its line's, a semicolon or the text's. */
  const separator = (): Result.Result<string, Grammar.Failure> => at.take("EOF", "NEWLINE", "SEMI")

  /** The classes `:::` gives a name, if it has any. */
  const classes = (): Result.Result<ReadonlyArray<string>, Grammar.Failure> => {
    if (!at.is("STYLE_SEPARATOR")) return Result.succeed([])
    at.next()
    return at.commas(id)
  }

  const attribute = (): Result.Result<Attribute, Grammar.Failure> =>
    Result.gen(function*() {
      let type = yield* at.take("ATTRIBUTE_WORD")
      if (at.is("?")) type += at.next().text
      if (!at.is("ATTRIBUTE_WORD")) return yield* at.unexpected(type.endsWith("?") ? "'ATTRIBUTE_WORD'" : "'ATTRIBUTE_WORD', '?'")
      const name = at.next().text
      const keys: Array<string> = []
      if (at.is("ATTRIBUTE_KEY")) {
        keys.push(at.next().text)
        while (at.is(",")) {
          at.next()
          keys.push(yield* at.take("ATTRIBUTE_KEY"))
        }
      }
      return { type, name, keys, comment: at.is("COMMENT") ? at.next().text : "" }
    })

  /** An entity's attributes, from its `{` to its `}`, or none where it has no block. */
  const block = (): Result.Result<ReadonlyArray<Attribute>, Grammar.Failure> =>
    Result.gen(function*() {
      if (!at.is("BLOCK_START")) return []
      at.next()
      const attributes: Array<Attribute> = []
      while (!at.is("BLOCK_STOP")) attributes.push(yield* attribute())
      at.next()
      return attributes
    })

  /** A statement that starts with a name: an entity, with an alias, classes or attributes, or a relationship from it. */
  const entity = (): Result.Result<Statement, Grammar.Failure> =>
    Result.gen(function*() {
      const first = yield* name()
      if (at.is("SQS")) {
        at.next()
        const alias = yield* name()
        yield* at.take("SQE")
        return { is: "entity", name: first, alias, classes: yield* classes(), attributes: yield* block() }
      }
      const from = { name: first, classes: yield* classes() }
      if (!at.is(...Object.keys(CARDINALITIES))) return { is: "entity", name: first, alias: "", classes: from.classes, attributes: yield* block() }
      const fromCardinality = yield* at.choose(CARDINALITIES)
      const identifying = yield* at.choose({ NON_IDENTIFYING: false, IDENTIFYING: true })
      const toCardinality = yield* at.choose(CARDINALITIES)
      const to = { name: yield* name(), classes: yield* classes() }
      yield* at.take("COLON")
      const label = yield* at.take("UNICODE_TEXT", "ENTITY_NAME", "WORD")
      return { is: "relationship", from, to, label, identifying, fromCardinality, toCardinality }
    })

  const direction = (way: Direction): Statement => {
    at.next()
    return { is: "direction", way }
  }

  /** A line's statement, in a subgraph where `inside`. */
  const statement = (inside: boolean): Result.Result<Statement, Grammar.Failure> =>
    Result.gen(function*() {
      switch (at.now().name) {
        case "EOF":
          // Pele passes the end of the text before it finds a subgraph still open, and says what it got there.
          at.next()
          return yield* at.unexpected(`'END', ${STARTS}`)
        case "END":
          return yield* at.unexpected(STARTS)
        case "SUBGRAPH": {
          at.next()
          const id = yield* name()
          let title = id
          if (at.is("SQS")) {
            at.next()
            title = yield* name()
            while (at.is(...NAMES)) title += ` ${yield* name()}`
            yield* at.take("SQE")
          }
          yield* separator()
          const holds = yield* document(true)
          at.next()
          return { is: "subgraph", id, title, holds }
        }
        case "acc_title":
          at.next()
          return { is: "accessible", text: (yield* at.take("acc_title_value")).trim() }
        case "acc_descr":
          at.next()
          return { is: "accessible", text: (yield* at.take("acc_descr_value")).trim() }
        case "acc_descr_multiline_value":
          return { is: "accessible", text: at.next().text.trim() }
        case "direction_tb":
          return direction("TB")
        case "direction_bt":
          return direction("BT")
        case "direction_rl":
          return direction("RL")
        case "direction_lr":
          return direction("LR")
        case "CLASSDEF":
        case "STYLE": {
          const keyword = at.next()
          const ids = yield* at.commas(id)
          const styles = yield* at.commas(() => at.run(STYLE_PARTS))
          yield* separator()
          return { is: keyword.name === "STYLE" ? "style" : "classDef", keyword: keyword.text, ids, styles }
        }
        case "CLASS":
          return { is: "class", keyword: at.next().text, ids: yield* at.commas(id), classes: yield* at.commas(id) }
        default:
          if (!at.is(...NAMES)) return yield* at.unexpected(inside ? `'END', ${STARTS}` : STARTS)
          return yield* entity()
      }
    })

  /** The statements to the text's end, or in a subgraph to its `end`. */
  const document = (inside: boolean): Result.Result<ReadonlyArray<Statement>, Grammar.Failure> =>
    Result.gen(function*() {
      const statements: Array<Statement> = []
      while (!at.is(inside ? "END" : "EOF")) {
        if (at.is("NEWLINE")) at.next()
        else statements.push(yield* statement(inside))
      }
      return statements
    })

  return Result.gen(function*() {
    yield* at.take("ER_DIAGRAM")
    return yield* document(false)
  })
}
