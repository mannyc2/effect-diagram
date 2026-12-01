/**
 * Mermaid's railroad diagrams as a model, and back, in all four of its notations: `railroad-beta` (its own
 * constructor calls, `sequence(terminal("a"), nonterminal("b"))`), `railroad-ebnf-beta` (W3C and ISO 14977
 * EBNF), `railroad-abnf-beta` (RFC 5234, each rule closed by a semicolon) and `railroad-peg-beta` (a parsing
 * expression grammar). The model is one tree whatever it was written in, and it is written back in the
 * notation it was read in. A count Mermaid's own notation, EBNF and PEG can't hold (2 to 5 times) is written
 * as the nearest they can, one or more or zero or more; ABNF holds counts.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/railroad/common.ts, ir.ts, ebnf.ts, abnf.ts, peg.ts, db.ts),
 * Copyright (c) 2026 kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 */
import { Result } from "effect"
import * as Reader from "../internal/model/Reader.ts"
import { type Model, type Node, type Notation, type Rule, type as railroad } from "../types/Railroad.ts"
import { isSpace } from "../internal/mermaid/Chars.ts"
import * as Emit from "../internal/mermaid/Emit.ts"
import * as L from "../internal/mermaid/Tokenizer.ts"
import * as Source from "./Source.ts"
import * as Grammar from "./Grammar.ts"

// ---------------------------------------------------------------------------------------------- shared

/** The braced form scans to the next closing brace; once none is found, none exists further on either. */
const accDescrScanner = (): L.Scanner => {
  let unclosed = Infinity
  return (src, at) => {
    if (!src.startsWith("accDescr", at)) return -1
    const n = src.length
    let i = at + 8
    while (i < n && (src.charCodeAt(i) === 32 || src.charCodeAt(i) === 9)) i++
    if (src.charCodeAt(i) === 58) {
      for (i++; i < n; i++) {
        const c = src.charCodeAt(i)
        if (c === 10 || c === 13 || (c === 37 && src.charCodeAt(i + 1) === 37)) break
      }
      return i
    }
    while (i < n && isSpace(src.charCodeAt(i))) i++
    if (src.charCodeAt(i) !== 123 || i >= unclosed) return -1
    const close = src.indexOf("}", i + 1)
    if (close === -1) unclosed = i
    return close === -1 ? -1 : close + 1
  }
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

/** The title token, which unlike the common one takes no leading blanks; `rest` keeps `title` from splitting a longer name. */
const title = (rest: string): L.TokenType => ({
  name: "TITLE",
  pattern: new RegExp(String.raw`title(?:[\t ][^\n\r]*?(?=%%)|[\t ][^\n\r]*|(?!${rest}))`, "y"),
  first: "t"
})
const ACC_TITLE: L.TokenType = { name: "ACC_TITLE", pattern: /accTitle[\t ]*:(?:[^\n\r]*?(?=%%)|[^\n\r]*)/y, first: "a" }
const ACC_DESCR: L.TokenType = {
  name: "ACC_DESCR",
  pattern: /accDescr(?:[\t ]*:([^\n\r]*?(?=%%)|[^\n\r]*)|\s*{([^}]*)})/y,
  first: "a",
  scanner: accDescrScanner
}
const literal = (name: string, longer?: Array<L.TokenType>): L.TokenType => ({ name, pattern: name, ...(longer === undefined ? {} : { longer }) })
/** The diagram's keyword. A name that starts with it and goes on is a name. */
const opening = (word: string, name: L.TokenType): L.TokenType => ({ ...L.keyword(word), longer: [name] })
const identifier = (name: string): L.TokenType => ({ name, pattern: /[A-Z_a-z][\w-]*/y, first: LETTERS + "_" })
const quoted = (name: string): L.TokenType => ({ name, pattern: /"([^"\\]|\\.)*"|'([^'\\]|\\.)*'/y, first: "\"'" })

/** Whitespace (line breaks too), front matter, directive and `%%` comment, in the order every railroad grammar lists them. */
const hiddenTokens = (prefix: string): Array<L.TokenType> => [
  { name: `${prefix}_WHITESPACE`, pattern: /[\t \r\n]+/y, hidden: true, first: "\t \r\n" },
  { ...L.YAML, name: `${prefix}_YAML`, first: "-" },
  { ...L.DIRECTIVE, name: `${prefix}_DIRECTIVE`, first: "\t %" },
  { ...L.SINGLE_LINE_COMMENT, name: `${prefix}_SINGLE_LINE_COMMENT`, first: "\t %" }
]

/** The three escapes Mermaid's railroad values know; any other escaped character stands for itself. */
const unescape = (text: string): string => {
  if (!text.includes("\\")) return text.slice(1, -1)
  const end = text.length - 1
  let out = ""
  for (let i = 1; i < end; i++) {
    let c = text[i] ?? ""
    if (c === "\\" && i + 1 < end) {
      c = text[++i] ?? ""
      out += c === "n" ? "\n" : c === "r" ? "\r" : c === "t" ? "\t" : c
    } else out += c
  }
  return out
}

type Parsed = Readonly<{ title?: string; accTitle?: string; accDescr?: string; rules: Array<Rule> }>

/** The keyword, then any titles and accessibility statements, then rules to the end of the text. */
const parseGrammar = (
  src: string,
  types: ReadonlyArray<L.TokenType>,
  meta: number,
  unquote: (text: string) => string,
  rule: (r: L.Cursor) => Rule
): Result.Result<Parsed, L.Unread> => {
  const tokens = L.tokenize(src, types, L.LANGIUM)
  if (Result.isFailure(tokens)) return Result.fail(tokens.failure)
  const r = new L.Cursor(tokens.success, types, L.LANGIUM)
  const ast: { title?: string; accTitle?: string; accDescr?: string; rules: Array<Rule> } = { rules: [] }
  r.expect(0)
  for (;;) {
    const kind = r.kind
    if (kind === meta) {
      const value = L.titleValue(r.take())
      const q = value[0]
      ast.title = (q === "\"" || q === "'") && value.endsWith(q) ? unquote(value) : value
    } else if (kind === meta + 1) ast.accTitle = L.accTitleValue(r.take())
    else if (kind === meta + 2) ast.accDescr = L.accDescrValue(r.take())
    else break
  }
  while (r.kind !== -1) ast.rules.push(rule(r))
  return r.error !== undefined ? Result.fail(r.error) : Result.succeed(ast)
}

const terminal = (value: string): Node => ({ type: "terminal", value })
const nonterminal = (name: string): Node => ({ type: "nonterminal", name })
const special = (text: string): Node => ({ type: "special", text })
const optional = (element: Node): Node => ({ type: "optional", element })
const repetition = (element: Node, min: number, max = Infinity): Node => ({ type: "repetition", element, min, ...(max === Infinity ? {} : { max }) })
/** A sequence or a choice of one is that one, in every notation. */
const sequence = (elements: ReadonlyArray<Node>): Node => (elements.length === 1 && elements[0] !== undefined ? elements[0] : { type: "sequence", elements })
const choice = (alternatives: ReadonlyArray<Node>): Node => (alternatives.length === 1 && alternatives[0] !== undefined ? alternatives[0] : { type: "choice", alternatives })
const foldAlternatives = (alternatives: ReadonlyArray<ReadonlyArray<Node>>): Node => choice(alternatives.map(sequence))

// ---------------------------------------------------------------------------------------------- railroad-beta

namespace Ir {
  const enum T { keyword, nonterminal, zeroOrMore, oneOrMore, sequence, optional, terminal, special, choice, equals, semicolon, open, comma, close, title, accTitle, accDescr, id, string }

  const ID = identifier("RR_ID")
  const word = (name: string): L.TokenType => literal(name, [ID])

  export const TOKENS: ReadonlyArray<L.TokenType> = [
    opening("railroad-beta", ID),
    word("nonterminal"),
    word("zeroOrMore"),
    word("oneOrMore"),
    word("sequence"),
    word("optional"),
    word("terminal"),
    word("special"),
    word("choice"),
    literal("="),
    literal(";"),
    literal("("),
    literal(","),
    literal(")"),
    title(String.raw`[\w-]`),
    ACC_TITLE,
    ACC_DESCR,
    ID,
    quoted("RR_STRING"),
    ...hiddenTokens("RR"),
    { name: "RR_BLOCK_COMMENT", pattern: /\/\*[\s\S]*?\*\//y, hidden: true, first: "/", opener: /\/\*/y }
  ]

  type Open =
    | { kind: "sequence" | "choice"; items: Array<Node> }
    | { kind: "optional" | "oneOrMore" | "zeroOrMore" }

  const argument = (r: L.Cursor): string => {
    r.i++
    r.expect(T.open)
    const value = unescape(r.expect(T.string))
    r.expect(T.close)
    return value
  }

  const expression = (r: L.Cursor): Node => {
    const open: Array<Open> = []
    for (;;) {
      let value: Node
      switch (r.kind) {
        case T.terminal:
          value = terminal(argument(r))
          break
        case T.nonterminal:
          value = nonterminal(argument(r))
          break
        case T.special:
          value = special(argument(r))
          break
        case T.sequence:
        case T.choice:
        case T.optional:
        case T.oneOrMore:
        case T.zeroOrMore: {
          const kind = r.kind
          r.i++
          r.expect(T.open)
          open.push(
            kind === T.sequence ? { kind: "sequence", items: [] }
            : kind === T.choice ? { kind: "choice", items: [] }
            : { kind: kind === T.optional ? "optional" : kind === T.oneOrMore ? "oneOrMore" : "zeroOrMore" }
          )
          continue
        }
        default:
          r.fail("an expression")
          return terminal("")
      }
      for (;;) {
        const parent = open[open.length - 1]
        if (parent === undefined) return value
        if (parent.kind === "sequence" || parent.kind === "choice") {
          parent.items.push(value)
          if (r.accept(T.comma)) break
          r.expect(T.close)
          open.pop()
          value = parent.kind === "sequence" ? sequence(parent.items) : choice(parent.items)
        } else {
          r.expect(T.close)
          open.pop()
          value = parent.kind === "optional" ? optional(value) : repetition(value, parent.kind === "oneOrMore" ? 1 : 0)
        }
      }
    }
  }

  export const parse = (src: string): Result.Result<Parsed, L.Unread> =>
    parseGrammar(src, TOKENS, T.title, unescape, (r) => {
      const name = r.expect(T.id)
      r.expect(T.equals)
      const definition = expression(r)
      r.expect(T.semicolon)
      return { name, definition }
    })
}

// ---------------------------------------------------------------------------------------------- EBNF

namespace Ebnf {
  const enum T { keyword, defines, equals, semicolon, bar, comma, group, groupEnd, option, optionEnd, repeat, repeatEnd, question, star, plus, minus, title, accTitle, accDescr, id, string, special }

  /** A question mark, text with something other than blanks in it and no `?` or `;`, and a question mark; read once. */
  const specialSequence = (src: string, at: number): number => {
    if (src.charCodeAt(at) !== 63) return -1
    let solid = false
    for (let i = at + 1; i < src.length; i++) {
      const c = src.charCodeAt(i)
      if (c === 63) return solid ? i + 1 : -1
      if (c === 59) return -1
      solid ||= !isSpace(c)
    }
    return -1
  }

  const ID = identifier("EBNF_ID")
  const SPECIAL: L.TokenType = { name: "EBNF_SPECIAL_SEQUENCE", pattern: /\?(?=[^?;]*[^?\s;][^?;]*\?)[^?;]*\?/y, first: "?", scanner: () => specialSequence }
  const HIDDEN = hiddenTokens("EBNF")
  const ISO_COMMENT: L.TokenType = { name: "EBNF_ISO_COMMENT", pattern: /\(\*[\s\S]*?\*\)/y, hidden: true, first: "(", opener: /\(\*/y }
  const YAML = HIDDEN[1]

  export const TOKENS: ReadonlyArray<L.TokenType> = [
    opening("railroad-ebnf-beta", ID),
    literal("::="),
    literal("="),
    literal(";"),
    literal("|"),
    literal(","),
    literal("(", [ISO_COMMENT]),
    literal(")"),
    literal("["),
    literal("]"),
    literal("{"),
    literal("}"),
    literal("?", [SPECIAL]),
    literal("*"),
    literal("+"),
    literal("-", YAML === undefined ? undefined : [YAML]),
    title(String.raw`[\w-]`),
    ACC_TITLE,
    ACC_DESCR,
    ID,
    quoted("EBNF_STRING"),
    SPECIAL,
    ...HIDDEN,
    { name: "EBNF_BLOCK_COMMENT", pattern: /\/\*[\s\S]*?\*\//y, hidden: true, first: "/", opener: /\/\*/y },
    ISO_COMMENT
  ]

  type Bracket = "group" | "optional" | "repetition"

  interface Frame {
    alternatives: Array<Array<Node>>
    elements: Array<Node>
    bracket: Bracket
    close: number
    except: boolean
  }

  const frame = (bracket: Bracket, close: number, except: boolean): Frame => {
    const elements: Array<Node> = []
    return { alternatives: [elements], elements, bracket, close, except }
  }

  const BRACKETS: ReadonlyArray<Bracket> = ["group", "optional", "repetition"]

  const definition = (r: L.Cursor): Node => {
    const stack: Array<Frame> = []
    let top = frame("group", -2, false)
    let except = false
    for (;;) {
      let primary: Node
      const kind = r.kind
      switch (kind) {
        case T.string:
          primary = terminal(unescape(r.take()))
          break
        case T.id:
          primary = nonterminal(r.take())
          break
        case T.special:
          primary = special(r.take().slice(1, -1).trim())
          break
        case T.group:
        case T.option:
        case T.repeat: {
          r.i++
          stack.push(top)
          top = frame(BRACKETS[(kind - T.group) >> 1] ?? "group", kind + 1, except)
          except = false
          continue
        }
        default:
          r.fail("a terminal, a name, or an opening bracket")
          return terminal("")
      }
      for (;;) {
        if (except) {
          const prev = top.elements.pop()
          if (prev !== undefined) top.elements.push({ type: "sequence", elements: [prev, terminal("-"), primary] })
          except = false
        } else {
          top.elements.push(primary)
        }
        // Each postfix operator applies to everything before it in the term.
        for (;;) {
          const k = r.kind
          if (k === T.question || k === T.star || k === T.plus) {
            r.i++
            const prev = top.elements.pop()
            if (prev !== undefined) top.elements.push(k === T.question ? optional(prev) : repetition(prev, k === T.plus ? 1 : 0))
          } else break
        }
        const k = r.kind
        if (k === top.close) {
          r.i++
          const inner = foldAlternatives(top.alternatives)
          primary = top.bracket === "optional" ? optional(inner) : top.bracket === "repetition" ? repetition(inner, 0) : inner
          except = top.except
          const parent = stack.pop()
          if (parent === undefined) return primary
          top = parent
          continue
        }
        if (k === T.minus) {
          r.i++
          except = true
        } else if (k === T.comma) r.i++
        else if (k === T.bar) {
          r.i++
          top.elements = []
          top.alternatives.push(top.elements)
        } else if (k !== T.string && k !== T.id && k !== T.special && k !== T.group && k !== T.option && k !== T.repeat) {
          if (stack.length === 0) return foldAlternatives(top.alternatives)
          r.fail(`token of type '${TOKENS[top.close]?.name ?? ")"}'`)
          return foldAlternatives(top.alternatives)
        }
        break
      }
    }
  }

  export const parse = (src: string): Result.Result<Parsed, L.Unread> =>
    parseGrammar(src, TOKENS, T.title, unescape, (r) => {
      const name = r.expect(T.id)
      if (!r.accept(T.equals)) r.expect(T.defines)
      const def = definition(r)
      r.expect(T.semicolon)
      return { name, definition: def }
    })
}

// ---------------------------------------------------------------------------------------------- ABNF

namespace Abnf {
  const enum T { keyword, equals, semicolon, slash, group, groupEnd, option, optionEnd, title, accTitle, accDescr, name, string, number, repeat, exact }

  const DIGITS = "0123456789"
  const NAME: L.TokenType = { name: "ABNF_RULENAME", pattern: /[A-Za-z][A-Za-z0-9-]*/y, first: LETTERS }
  const COMMENT: L.TokenType = { name: "ABNF_COMMENT", pattern: /;[^\n\r]*/y, hidden: true, first: ";" }

  export const TOKENS: ReadonlyArray<L.TokenType> = [
    opening("railroad-abnf-beta", NAME),
    literal("="),
    // A semicolon closes a rule only at the end of its line; with anything after it, it starts a comment.
    literal(";", [COMMENT]),
    literal("/"),
    literal("("),
    literal(")"),
    literal("["),
    literal("]"),
    title(String.raw`[A-Za-z0-9-]`),
    ACC_TITLE,
    ACC_DESCR,
    NAME,
    { name: "ABNF_STRING", pattern: /"[^"]*"/y, first: "\"" },
    { name: "ABNF_NUMVAL", pattern: /%[xXdDbB][0-9A-Fa-f]+(?:-[0-9A-Fa-f]+|\.[0-9A-Fa-f]+)*/y, first: "%" },
    { name: "ABNF_REPEAT", pattern: /[0-9]*\*[0-9]*/y, first: DIGITS + "*" },
    { name: "ABNF_EXACT_REPEAT", pattern: /[0-9]+/y, first: DIGITS },
    ...hiddenTokens("ABNF"),
    COMMENT
  ]

  interface Frame {
    alternatives: Array<Array<Node>>
    elements: Array<Node>
    isOptional: boolean
    close: number
    repeat: string | undefined
  }

  const frame = (isOptional: boolean, close: number, repeat: string | undefined): Frame => {
    const elements: Array<Node> = []
    return { alternatives: [elements], elements, isOptional, close, repeat }
  }

  const applyRepeat = (node: Node, repeat: string | undefined): Node => {
    if (repeat === undefined || repeat === "") return node
    const star = repeat.indexOf("*")
    const exact = star === -1
    const min = star > 0 || exact ? parseInt(repeat, 10) : 0
    const max = exact ? min : star < repeat.length - 1 ? parseInt(repeat.slice(star + 1), 10) : Infinity
    return min === 0 && max === 1 ? optional(node) : repetition(node, min, max)
  }

  const alternation = (r: L.Cursor): Node => {
    const stack: Array<Frame> = []
    let top = frame(false, -2, undefined)
    for (;;) {
      let repeat = r.kind === T.repeat || r.kind === T.exact ? r.take() : undefined
      let primary: Node
      const kind = r.kind
      switch (kind) {
        case T.string:
          primary = terminal(r.take().slice(1, -1))
          break
        case T.number:
          primary = terminal(r.take())
          break
        case T.name:
          primary = nonterminal(r.take())
          break
        case T.group:
        case T.option: {
          r.i++
          stack.push(top)
          top = frame(kind === T.option, kind + 1, repeat)
          continue
        }
        default:
          r.fail("a string, a number, a name, or an opening bracket")
          return terminal("")
      }
      for (;;) {
        top.elements.push(applyRepeat(primary, repeat))
        const k = r.kind
        if (k === top.close) {
          r.i++
          const inner = foldAlternatives(top.alternatives)
          primary = top.isOptional ? optional(inner) : inner
          repeat = top.repeat
          const parent = stack.pop()
          if (parent === undefined) return primary
          top = parent
          continue
        }
        if (k === T.slash) {
          r.i++
          top.elements = []
          top.alternatives.push(top.elements)
        } else if (k !== T.string && k !== T.number && k !== T.name && k !== T.group && k !== T.option && k !== T.repeat && k !== T.exact) {
          if (stack.length === 0) return foldAlternatives(top.alternatives)
          r.fail(`token of type '${TOKENS[top.close]?.name ?? ")"}'`)
          return foldAlternatives(top.alternatives)
        }
        break
      }
    }
  }

  export const parse = (src: string): Result.Result<Parsed, L.Unread> =>
    parseGrammar(src, TOKENS, T.title, (text) => text.slice(1, -1), (r) => {
      const name = r.expect(T.name)
      r.expect(T.equals)
      const def = alternation(r)
      r.expect(T.semicolon)
      return { name, definition: def }
    })
}

// ---------------------------------------------------------------------------------------------- PEG

namespace Peg {
  const enum T { keyword, arrow, semicolon, slash, and, not, question, star, plus, group, groupEnd, dot, title, accTitle, accDescr, id, string }

  const ID = identifier("PEG_ID")

  export const TOKENS: ReadonlyArray<L.TokenType> = [
    opening("railroad-peg-beta", ID),
    literal("<-"),
    literal(";"),
    literal("/"),
    literal("&"),
    literal("!"),
    literal("?"),
    literal("*"),
    literal("+"),
    literal("("),
    literal(")"),
    literal("."),
    title(String.raw`[\w-]`),
    ACC_TITLE,
    ACC_DESCR,
    ID,
    quoted("PEG_STRING"),
    ...hiddenTokens("PEG"),
    { name: "PEG_LINE_COMMENT", pattern: /#[^\n\r]*/y, hidden: true, first: "#" }
  ]

  interface Frame {
    alternatives: Array<Array<Node>>
    elements: Array<Node>
    operator: string | undefined
  }

  const frame = (operator: string | undefined): Frame => {
    const elements: Array<Node> = []
    return { alternatives: [elements], elements, operator }
  }

  /** What a predicate shows of the expression it looks ahead for. */
  const label = (node: Node): string => {
    switch (node.type) {
      case "terminal":
        return `"${node.value}"`
      case "nonterminal":
        return node.name
      case "special":
        return node.text
      default:
        return "(...)"
    }
  }

  const definition = (r: L.Cursor): Node => {
    const stack: Array<Frame> = []
    let top = frame(undefined)
    for (;;) {
      let operator = r.kind === T.and || r.kind === T.not ? r.take() : undefined
      let primary: Node
      const kind = r.kind
      switch (kind) {
        case T.string:
          primary = terminal(unescape(r.take()))
          break
        case T.id:
          primary = nonterminal(r.take())
          break
        case T.dot:
          primary = special(r.take())
          break
        case T.group: {
          r.i++
          stack.push(top)
          top = frame(operator)
          continue
        }
        default:
          r.fail("a literal, a name, a dot, or an opening parenthesis")
          return terminal("")
      }
      for (;;) {
        let item = primary
        if (r.kind === T.question || r.kind === T.star || r.kind === T.plus) {
          const op = r.take()
          item = op === "?" ? optional(item) : repetition(item, op === "+" ? 1 : 0)
        }
        top.elements.push(operator === undefined || operator === "" ? item : special(operator + label(item)))
        const k = r.kind
        if (k === T.groupEnd && stack.length > 0) {
          r.i++
          primary = foldAlternatives(top.alternatives)
          operator = top.operator
          const parent = stack.pop()
          if (parent === undefined) return primary
          top = parent
          continue
        }
        if (k === T.slash) {
          r.i++
          top.elements = []
          top.alternatives.push(top.elements)
        } else if (k !== T.and && k !== T.not && k !== T.string && k !== T.id && k !== T.dot && k !== T.group) {
          if (stack.length === 0) return foldAlternatives(top.alternatives)
          r.fail("token of type ')'")
          return foldAlternatives(top.alternatives)
        }
        break
      }
    }
  }

  export const parse = (src: string): Result.Result<Parsed, L.Unread> =>
    parseGrammar(src, TOKENS, T.title, unescape, (r) => {
      const name = r.expect(T.id)
      r.expect(T.arrow)
      const def = definition(r)
      r.expect(T.semicolon)
      return { name, definition: def }
    })
}

// ---------------------------------------------------------------------------------------------- reading

const RE_KEYWORD = /^\s*railroad-(ebnf-|abnf-|peg-)?beta/i

/** Mermaid has a detector per keyword, each matching without regard to case. */
const notationOf = (text: string): Notation | undefined => {
  const found = RE_KEYWORD.exec(text)
  if (found === null) return undefined
  const infix = found[1]?.toLowerCase()
  return infix === "ebnf-" ? "ebnf" : infix === "abnf-" ? "abnf" : infix === "peg-" ? "peg" : "railroad"
}

// ---------------------------------------------------------------------------------------------- writing

const KEYWORDS: Readonly<Record<Notation, string>> = {
  railroad: "railroad-beta",
  ebnf: "railroad-ebnf-beta",
  abnf: "railroad-abnf-beta",
  peg: "railroad-peg-beta"
}

/** How a node is written where it sits: as a whole definition (0), an alternative (1), an element (2), or the operand of a suffix (3). */
type Level = 0 | 1 | 2 | 3

const group = (inside: string): string => `( ${inside} )`

const NUMVAL = /^%[xXdDbB][0-9A-Fa-f]+(?:-[0-9A-Fa-f]+|\.[0-9A-Fa-f]+)*$/
const PREDICATE = /^[!&](?:"(?:[^"\\]|\\.)*"|[A-Za-z_][\w-]*)$/

const abnfCount = (min: number, max: number | undefined): string =>
  max === undefined ? `${min === 0 ? "" : min}*` : min === max ? String(min) : `${min === 0 ? "" : min}*${max}`

/** Shared precedence writer for EBNF, ABNF and PEG notations. */
const writeInfix = (notation: "ebnf" | "abnf" | "peg") => {
  const bar = notation === "ebnf" ? " | " : " / "
  const write = (node: Node, level: Level): string => {
    switch (node.type) {
      case "terminal":
        return notation === "abnf" ? (NUMVAL.test(node.value) ? node.value : `"${node.value}"`) : Emit.quoteEscaped(node.value)
      case "nonterminal":
        return node.name
      case "special":
        if (notation === "ebnf") return `? ${node.text} ?`
        if (notation === "abnf") return `"<${node.text}>"`
        if (node.text === ".") return "."
        if (PREDICATE.test(node.text)) return level === 3 ? `(${node.text})` : node.text
        return Emit.quoteEscaped(node.text)
      case "sequence": {
        if (node.elements.length === 1 && node.elements[0] !== undefined) return write(node.elements[0], level)
        const text = node.elements.map((element) => write(element, 2)).join(" ")
        return level <= 1 ? text : group(text)
      }
      case "choice": {
        if (node.alternatives.length === 1 && node.alternatives[0] !== undefined) return write(node.alternatives[0], level)
        const text = node.alternatives.map((alternative) => write(alternative, 1)).join(bar)
        return level === 0 ? text : group(text)
      }
      case "optional":
        return notation === "peg" ? `${write(node.element, 3)}?` : `[ ${write(node.element, 0)} ]`
      case "repetition":
        if (notation === "abnf") return `${abnfCount(node.min, node.max)}${write(node.element, 3)}`
        if (node.min === 1 && node.max === 1) return write(node.element, level)
        if (notation === "ebnf") return node.min === 0 ? `{ ${write(node.element, 0)} }` : `${write(node.element, 3)}+`
        return `${write(node.element, 3)}${node.min === 0 ? "*" : "+"}`
    }
  }
  return write
}

const writeEbnf = writeInfix("ebnf")
const writeAbnf = writeInfix("abnf")
const writePeg = writeInfix("peg")

const writeIr = (node: Node): string => {
  switch (node.type) {
    case "terminal":
      return `terminal(${Emit.quoteEscaped(node.value)})`
    case "nonterminal":
      return `nonterminal(${Emit.quoteEscaped(node.name)})`
    case "special":
      return `special(${Emit.quoteEscaped(node.text)})`
    case "sequence":
      return `sequence(${node.elements.map(writeIr).join(", ")})`
    case "choice":
      return `choice(${node.alternatives.map(writeIr).join(", ")})`
    case "optional":
      return `optional(${writeIr(node.element)})`
    case "repetition":
      if (node.min === 1 && node.max === 1) return writeIr(node.element)
      return `${node.min === 0 ? "zeroOrMore" : "oneOrMore"}(${writeIr(node.element)})`
  }
}

/**
 * Mermaid's `railroad-beta` and its EBNF, ABNF and PEG forms, read into the railroad diagram's model and written
 * back, with the type it reads into.
 *
 * @stability stable
 * @category instances
 * @since 0.1.0
 */
export const grammar: Grammar.Grammar<Model> = Grammar.make({
  type: railroad,
  keywords: [["railroad", /^\s*railroad-beta/i], ["railroadEbnf", /^\s*railroad-ebnf-beta/i], ["railroadAbnf", /^\s*railroad-abnf-beta/i], ["railroadPeg", /^\s*railroad-peg-beta/i]],
  decode: (text) =>
    L.read<Model>(text, (source, src) => {
      const notation = notationOf(src)
      if (notation === undefined) return Result.fail(L.unread(0, "No railroad diagram keyword found", "Start the text with railroad-beta, railroad-ebnf-beta, railroad-abnf-beta or railroad-peg-beta"))
      const parsed = notation === "ebnf" ? Ebnf.parse(src) : notation === "abnf" ? Abnf.parse(src) : notation === "peg" ? Peg.parse(src) : Ir.parse(src)
      return Result.map(parsed, (ast): Model => {
        const named = ast.title !== undefined && ast.title !== "" ? ast.title : source.title
        return {
          notation,
          ...(named === undefined || named === "" ? {} : { title: named }),
          ...(ast.accTitle === undefined || ast.accTitle === "" ? {} : { accTitle: ast.accTitle.replace(/^\s+/g, "") }),
          ...(ast.accDescr === undefined || ast.accDescr === "" ? {} : { accDescr: ast.accDescr.replace(/\n\s+/g, "\n") }),
          rules: ast.rules
        }
      })
    }),
  encode: Reader.always((model) => {
    const heading = Source.titled(model.title, Source.LANGIUM_TITLE)
    const lines = [...heading.front, KEYWORDS[model.notation]]
    if (heading.line !== undefined) {
      const quotedTitle = heading.line.startsWith("\"") || heading.line.startsWith("'")
      lines.push(`title ${quotedTitle ? (model.notation === "abnf" ? `"${heading.line}"` : Emit.quoteEscaped(heading.line)) : heading.line}`)
    }
    lines.push(...Emit.accLines(model, ""), "")
    for (const rule of model.rules) {
      switch (model.notation) {
        case "ebnf":
          lines.push(`${rule.name} = ${writeEbnf(rule.definition, 0)} ;`)
          break
        case "abnf":
          lines.push(`${rule.name} = ${writeAbnf(rule.definition, 0)} ;`)
          break
        case "peg":
          lines.push(`${rule.name} <- ${writePeg(rule.definition, 0)} ;`)
          break
        default:
          lines.push(`${rule.name} = ${writeIr(rule.definition)} ;`)
      }
    }
    return lines.join("\n") + "\n"
  })
})
