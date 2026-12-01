/**
 * Mermaid's grammar for `classDiagram`: its lexer's rules as a table, in the order its grammar file has them, and
 * its statements read from the tokens by hand. What comes out is what the lines say, in the order they say it.
 *
 * The rules and the grammar are Mermaid's, from packages/mermaid/src/diagrams/class/parser/classDiagram.jison,
 * which Mermaid publishes under its MIT licence; the licence's text is in test/corpus/LICENSE-mermaid. Where Pele
 * 1.13.0 reads a text otherwise, this reads it as Pele does, and says so.
 */
import { Option, Record, Result } from "effect"
import type { Direction, End } from "../../types/Class.ts"
import * as Grammar from "../../mermaid/Grammar.ts"
import * as Jison from "./Jison.ts"
import { UNICODE_TEXT } from "./Letters.ts"

/** What the end of a relation's line is drawn as, or a lollipop, which makes the name at that end an interface. */
export type Mark = End | "lollipop"

export type Statement =
  /** A class, with what its line gives it: a label, a style class or an annotation, and the members of its body. */
  | Readonly<{
    is: "class"
    id: string
    label: string | undefined
    cssClass: string | undefined
    annotation: string | undefined
    members: ReadonlyArray<string>
  }>
  /** A member written after a class's name and a colon. */
  | Readonly<{ is: "member"; id: string; text: string }>
  /** A relation. Each label is "" where the line has none. */
  | Readonly<{ is: "relation"; from: string; to: string; start: Mark; end: Mark; dashed: boolean; startLabel: string; endLabel: string; label: string }>
  | Readonly<{ is: "annotation"; id: string; annotation: string }>
  | Readonly<{ is: "note"; class: string | undefined; text: string }>
  /** A namespace and the classes, notes and namespaces it holds. */
  | Readonly<{ is: "namespace"; name: string; label: string | undefined; holds: ReadonlyArray<Statement> }>
  /** `link`, or `click` with `href`: where pressing the class goes. */
  | Readonly<{ is: "link"; id: string; href: string; tooltip: string | undefined; target: string | undefined }>
  /** `callback`, or `click` with a function's name: the class can be pressed, and nothing runs. */
  | Readonly<{ is: "click"; id: string; tooltip: string | undefined }>
  | Readonly<{ is: "style"; id: string; styles: ReadonlyArray<string> }>
  /** `cssClass`: the ids between its quotes, with commas between them, given a style class. */
  | Readonly<{ is: "cssClass"; ids: string; name: string }>
  | Readonly<{ is: "classDef"; ids: ReadonlyArray<string>; styles: ReadonlyArray<string> }>
  | Readonly<{ is: "direction"; way: Direction }>

const rule = Jison.rule

/** Every state, for Mermaid's `<*>`. Its file declares two more, `struct` and `href`, which no rule enters. */
const ALL = "INITIAL string bqstring generic callback_name callback_args acc_title acc_descr acc_descr_multiline class class-body namespace namespace-body"

/** A line with `direction TB` anywhere on it is that statement, all of it. */
const directions = ["TB", "BT", "RL", "LR"].map((way) => rule("INITIAL", new RegExp(`.*direction\\s+${way}[^\\n]*`), { token: `direction_${way.toLowerCase()}` }))

// Mermaid's first rule for a comment has a lookahead for `{` that its `*` lets match nothing, so it takes every
// comment and the second is never reached. Neither are the file's second rules for `#` and `=`, its rule for a
// number, since a word takes digits first, or its rule for a space, since each state skips its blanks first. Its
// rule for a call's `()` with blanks between reads as the rules for `(` and `)` do, since a call's arguments are
// read and dropped.
const RULES: ReadonlyArray<Jison.Rule> = [
  ...directions,
  rule("INITIAL", /%%[^\n]*[\r\n]*/),
  rule("INITIAL", /accTitle\s*:\s*/, { token: "acc_title", enter: "acc_title" }),
  rule("acc_title", /[^\n]*/, { token: "acc_title_value", leave: true }),
  rule("INITIAL", /accDescr\s*:\s*/, { token: "acc_descr", enter: "acc_descr" }),
  rule("acc_descr", /[^\n]*/, { token: "acc_descr_value", leave: true }),
  rule("INITIAL", /accDescr\s*\{\s*/, { enter: "acc_descr_multiline" }),
  rule("acc_descr_multiline", /\}/, { leave: true }),
  rule("acc_descr_multiline", /[^}]*/, { token: "acc_descr_multiline_value" }),
  rule("INITIAL", /\s*(\r?\n)+/, { token: "NEWLINE" }),
  rule("INITIAL", /\s+/),
  rule("INITIAL", /classDiagram-v2\b/, { token: "CLASS_DIAGRAM" }),
  rule("INITIAL", /classDiagram\b/, { token: "CLASS_DIAGRAM" }),
  rule("INITIAL", /\[\*\]/, { token: "EDGE_STATE" }),
  rule("INITIAL", /call\s+/, { enter: "callback_name" }),
  rule("callback_name", /\(/, { leave: true, enter: "callback_args" }),
  rule("callback_name", /[^(]*/, { token: "CALLBACK_NAME" }),
  rule("callback_args", /\)/, { leave: true }),
  rule("callback_args", /[^)]*/, { token: "CALLBACK_ARGS" }),
  rule("string", /"/, { leave: true }),
  rule("string", /[^"]*/, { token: "STR" }),
  rule(ALL, /"/, { enter: "string" }),
  rule("INITIAL", /style\b/, { token: "STYLE" }),
  rule("INITIAL", /classDef\b/, { token: "CLASSDEF" }),
  rule("INITIAL namespace namespace-body", /namespace\b/, { token: "NAMESPACE", enter: "namespace" }),
  rule("namespace", /\s*(\r?\n)+/, { token: "NEWLINE", leave: true }),
  rule("namespace", /\s+/),
  rule("namespace", /\{/, { token: "STRUCT_START", enter: "namespace-body" }),
  // Mermaid puts the brace back with `less(0)`, to be read in the state the namespace was opened from.
  rule("namespace", /(?=\})/, { leave: true }),
  rule("namespace-body", /\}/, { token: "STRUCT_STOP", leave: true }),
  rule("namespace-body", /$/, { token: "EOF_IN_STRUCT" }),
  rule("namespace-body", /\s*(\r?\n)+/, { token: "NEWLINE" }),
  rule("namespace-body", /\s+/),
  rule("namespace-body", /\[\*\]/, { token: "EDGE_STATE" }),
  rule("INITIAL namespace-body", /class\b/, { token: "CLASS", enter: "class" }),
  rule("class", /\s*(\r?\n)+/, { token: "NEWLINE", leave: true }),
  rule("class", /\s+/),
  rule("class", /\}/, { token: "STRUCT_STOP", leave: 2 }),
  rule("class", /\{/, { token: "STRUCT_START", enter: "class-body" }),
  rule("class-body", /\}/, { token: "STRUCT_STOP", leave: true }),
  rule("class-body", /$/, { token: "EOF_IN_STRUCT" }),
  rule("class-body", /\[\*\]/, { token: "EDGE_STATE" }),
  rule("class-body", /\{/, { token: "OPEN_IN_STRUCT" }),
  rule("class-body", /\n/),
  rule("class-body", /[^{}\n]*/, { token: "MEMBER" }),
  rule(ALL, /cssClass\b/, { token: "CSSCLASS" }),
  rule(ALL, /callback\b/, { token: "CALLBACK" }),
  rule(ALL, /link\b/, { token: "LINK" }),
  rule(ALL, /click\b/, { token: "CLICK" }),
  rule(ALL, /note for\b/, { token: "NOTE_FOR" }),
  rule(ALL, /note\b/, { token: "NOTE" }),
  rule(ALL, /<</, { token: "ANNOTATION_START" }),
  rule(ALL, />>/, { token: "ANNOTATION_END" }),
  rule(ALL, /href\b/, { token: "HREF" }),
  rule("generic", /~/, { leave: true }),
  rule("generic", /[^~]*/, { token: "GENERICTYPE" }),
  rule(ALL, /~/, { enter: "generic" }),
  rule("bqstring", /`/, { leave: true }),
  rule("bqstring", /[^`]+/, { token: "BQUOTE_STR" }),
  rule(ALL, /`/, { enter: "bqstring" }),
  rule(ALL, /_self\b/, { token: "LINK_TARGET" }),
  rule(ALL, /_blank\b/, { token: "LINK_TARGET" }),
  rule(ALL, /_parent\b/, { token: "LINK_TARGET" }),
  rule(ALL, /_top\b/, { token: "LINK_TARGET" }),
  rule(ALL, /\s*<\|/, { token: "EXTENSION" }),
  rule(ALL, /\s*\|>/, { token: "EXTENSION" }),
  rule(ALL, /\s*>/, { token: "DEPENDENCY" }),
  rule(ALL, /\s*</, { token: "DEPENDENCY" }),
  rule(ALL, /\s*\*/, { token: "COMPOSITION" }),
  rule(ALL, /\s*o\b/, { token: "AGGREGATION" }),
  rule(ALL, /\s*\(\)/, { token: "LOLLIPOP" }),
  rule(ALL, /--/, { token: "LINE" }),
  rule(ALL, /\.\./, { token: "DOTTED_LINE" }),
  rule(ALL, /:[^:\n;]+/, { token: "LABEL" }),
  rule(ALL, /:::/, { token: "STYLE_SEPARATOR" }),
  rule(ALL, /-/, { token: "MINUS" }),
  rule(ALL, /\./, { token: "DOT" }),
  rule(ALL, /\+/, { token: "PLUS" }),
  rule("INITIAL", /:/, { token: "COLON" }),
  rule("INITIAL", /,/, { token: "COMMA" }),
  rule("INITIAL", /#/, { token: "BRKT" }),
  rule(ALL, /%/, { token: "PCT" }),
  rule(ALL, /=/, { token: "EQUALS" }),
  rule(ALL, /\w+/, { token: "ALPHA" }),
  rule(ALL, /\[/, { token: "SQS" }),
  rule(ALL, /\]/, { token: "SQE" }),
  rule(ALL, /[!"#$%&'*+,-.`?\\/]/, { token: "PUNCTUATION" }),
  rule(ALL, UNICODE_TEXT, { token: "UNICODE_TEXT" }),
  rule(ALL, /$/, { token: "EOF" })
]

const lex = Jison.lexer(RULES)

/** The tokens a name is made of. Pele lists numbers among them, which the lexer never gives. */
const NAME_PARTS = ["UNICODE_TEXT", "NUM", "ALPHA", "MINUS"]

const ENDS: Readonly<Record<string, Mark>> = {
  AGGREGATION: "diamond",
  EXTENSION: "triangle",
  COMPOSITION: "filled-diamond",
  DEPENDENCY: "arrow",
  LOLLIPOP: "lollipop"
}

const LINES = ["LINE", "DOTTED_LINE"]

/** The tokens a style is made of, run together. Pele lists numbers, units and spaces among them, which the lexer never gives. */
const STYLE_PARTS = ["ALPHA", "NUM", "COLON", "UNIT", "SPACE", "BRKT", "STYLE", "PCT", "LABEL"]

/** The tokens a statement starts with, as Pele lists them where it finds none of them. */
const STARTS = "'acc_title', 'acc_descr', 'acc_descr_multiline_value', 'NAMESPACE', 'ANNOTATION_START', 'CLASS', 'MEMBER', "
  + "'NOTE_FOR', 'NOTE', 'CLASSDEF', 'direction_tb', 'CALLBACK', 'LINK', 'CLICK', 'STYLE', 'CSSCLASS', 'ALPHA', 'MINUS', 'BQUOTE_STR'"

/** The tokens a namespace's lines start with. */
const HELD = ["NAMESPACE", "CLASS", "NOTE_FOR", "NOTE"]

// Each piece of the grammar reads from the cursor `at`, from the token there, and leaves it past what it read.

/** The text of the token there where it is the one named, moving past it. */
const optional = (at: Jison.Cursor, name: string): string | undefined => (at.is(name) ? at.next().text : undefined)

/**
 * A class's or a namespace's name: words, with dots between some, up to the first written between backquotes, and
 * after a class's the type it takes, written back between tildes.
 */
const name = (at: Jison.Cursor, generic: boolean): Result.Result<string, Grammar.Failure> =>
  Result.gen(function*() {
    let said = ""
    for (;;) {
      const quoted = at.is("BQUOTE_STR")
      said += yield* at.take(...NAME_PARTS, "BQUOTE_STR")
      if (quoted) break
      if (at.is("DOT")) said += at.next().text
      else if (!at.is(...NAME_PARTS, "BQUOTE_STR")) break
    }
    const type = generic ? optional(at, "GENERICTYPE") : undefined
    return type === undefined ? said : `${said}~${type}~`
  })

/** A label between brackets and quotes, if the name has one. */
const label = (at: Jison.Cursor): Result.Result<string | undefined, Grammar.Failure> =>
  Result.gen(function*() {
    if (!at.is("SQS")) return undefined
    at.next()
    const said = yield* at.take("STR")
    yield* at.take("SQE")
    return said
  })

/** A class's members, from its `{` to its `}`, or none where it has no body. Mermaid allows an empty body only where it says `empty`. */
const body = (at: Jison.Cursor, empty: boolean): Result.Result<ReadonlyArray<string>, Grammar.Failure> =>
  Result.gen(function*() {
    if (!at.is("STRUCT_START")) return []
    at.next()
    if (empty && at.is("STRUCT_STOP")) {
      at.next()
      return []
    }
    if (!at.is("MEMBER")) return yield* at.unexpected("'STRUCT_STOP', 'MEMBER'")
    const members: Array<string> = []
    while (at.is("MEMBER")) members.push(at.next().text)
    yield* at.take("STRUCT_STOP")
    return members
  })

const classStatement = (at: Jison.Cursor): Result.Result<Statement, Grammar.Failure> =>
  Result.gen(function*() {
    at.next()
    const id = yield* name(at, true)
    const given = yield* label(at)
    if (at.is("STYLE_SEPARATOR")) {
      at.next()
      const cssClass = yield* at.take(...NAME_PARTS)
      return { is: "class", id, label: given, cssClass, annotation: undefined, members: yield* body(at, false) }
    }
    if (at.is("ANNOTATION_START")) {
      at.next()
      const annotation = yield* at.take(...NAME_PARTS)
      yield* at.take("ANNOTATION_END")
      return { is: "class", id, label: given, cssClass: undefined, annotation, members: yield* body(at, true) }
    }
    return { is: "class", id, label: given, cssClass: undefined, annotation: undefined, members: yield* body(at, true) }
  })

const note = (at: Jison.Cursor): Result.Result<Statement, Grammar.Failure> =>
  Result.gen(function*() {
    const forClass = at.next().name === "NOTE_FOR" ? yield* name(at, true) : undefined
    return { is: "note", class: forClass, text: yield* at.take("STR") }
  })

/** A namespace, from its keyword to its `}`: a class, a note or a namespace a line. */
const namespace = (at: Jison.Cursor): Result.Result<Statement, Grammar.Failure> =>
  Result.gen(function*() {
    at.next()
    const id = yield* name(at, false)
    const given = yield* label(at)
    yield* at.take("STRUCT_START")
    if (at.is("NEWLINE")) at.next()
    const holds: Array<Statement> = []
    for (;;) {
      holds.push(yield* held(at))
      if (!at.is("NEWLINE")) break
      at.next()
      if (!at.is(...HELD)) break
    }
    yield* at.take("STRUCT_STOP")
    return { is: "namespace", name: id, label: given, holds }
  })

const held = (at: Jison.Cursor): Result.Result<Statement, Grammar.Failure> => {
  switch (at.now().name) {
    case "NAMESPACE":
      return namespace(at)
    case "CLASS":
      return classStatement(at)
    case "NOTE":
    case "NOTE_FOR":
      return note(at)
    default:
      return at.unexpected(Jison.expecting(HELD))
  }
}

/** What the end of a relation's line is drawn as: the mark there, or none. */
const mark = (at: Jison.Cursor): Mark => {
  const found = Record.get(ENDS, at.now().name)
  if (Option.isNone(found)) return "none"
  at.next()
  return found.value
}

/** A line that starts with a name: a member of that class after a colon, a relation from it, or the name alone, which says nothing. */
const memberOrRelation = (at: Jison.Cursor): Result.Result<ReadonlyArray<Statement>, Grammar.Failure> =>
  Result.gen(function*() {
    const from = yield* name(at, true)
    if (at.is("LABEL")) return [{ is: "member", id: from, text: at.next().text.slice(1).trim() }]
    const startLabel = optional(at, "STR")
    if (startLabel === undefined && !at.is(...Object.keys(ENDS), ...LINES)) return []
    const start = mark(at)
    if (!at.is(...LINES)) return yield* at.unexpected(Jison.expecting([...Object.keys(ENDS), ...LINES]))
    const dashed = at.next().name === "DOTTED_LINE"
    const end = mark(at)
    const endLabel = optional(at, "STR") ?? ""
    const to = yield* name(at, true)
    const words = optional(at, "LABEL")?.slice(1).trim() ?? ""
    return [{ is: "relation", from, to, start, end, dashed, startLabel: startLabel ?? "", endLabel, label: words }]
  })

/** After `link`, or `click` and `href`: where the class goes, its tooltip and the window it opens in. */
const link = (at: Jison.Cursor, id: string): Result.Result<Statement, Grammar.Failure> =>
  Result.gen(function*() {
    const href = yield* at.take("STR")
    const tooltip = optional(at, "STR")
    return { is: "link", id, href, tooltip, target: optional(at, "LINK_TARGET") }
  })

const direction = (at: Jison.Cursor, way: Direction): ReadonlyArray<Statement> => {
  at.next()
  return [{ is: "direction", way }]
}

/** A line's statements: none where it says nothing to the model. */
const statement = (at: Jison.Cursor): Result.Result<ReadonlyArray<Statement>, Grammar.Failure> =>
  Result.gen(function*() {
    switch (at.now().name) {
      case "NAMESPACE":
        return [yield* namespace(at)]
      case "CLASS":
        return [yield* classStatement(at)]
      case "MEMBER":
        at.next()
        return []
      case "ANNOTATION_START": {
        at.next()
        const annotation = yield* at.take(...NAME_PARTS)
        yield* at.take("ANNOTATION_END")
        return [{ is: "annotation", id: yield* name(at, true), annotation }]
      }
      case "CALLBACK": {
        at.next()
        const id = yield* name(at, true)
        yield* at.take("STR")
        return [{ is: "click", id, tooltip: optional(at, "STR") }]
      }
      case "LINK":
        at.next()
        return [yield* link(at, yield* name(at, true))]
      case "CLICK": {
        at.next()
        const id = yield* name(at, true)
        if (at.is("HREF")) {
          at.next()
          return [yield* link(at, id)]
        }
        yield* at.take("CALLBACK_NAME")
        optional(at, "CALLBACK_ARGS")
        return [{ is: "click", id, tooltip: optional(at, "STR") }]
      }
      case "STYLE": {
        at.next()
        const id = yield* at.take("ALPHA")
        return [{ is: "style", id, styles: yield* at.commas(() => at.run(STYLE_PARTS)) }]
      }
      case "CSSCLASS": {
        at.next()
        const ids = yield* at.take("STR")
        return [{ is: "cssClass", ids, name: yield* at.take("ALPHA") }]
      }
      case "NOTE":
      case "NOTE_FOR":
        return [yield* note(at)]
      case "CLASSDEF": {
        at.next()
        const ids = yield* at.commas(() => at.take("ALPHA"))
        return [{ is: "classDef", ids, styles: yield* at.commas(() => at.run(STYLE_PARTS)) }]
      }
      case "direction_tb":
        return direction(at, "TB")
      case "direction_bt":
        return direction(at, "BT")
      case "direction_rl":
        return direction(at, "RL")
      case "direction_lr":
        return direction(at, "LR")
      case "acc_title":
        at.next()
        yield* at.take("acc_title_value")
        return []
      case "acc_descr":
        at.next()
        yield* at.take("acc_descr_value")
        return []
      case "acc_descr_multiline_value":
        at.next()
        return []
      default:
        if (!at.is(...NAME_PARTS, "BQUOTE_STR")) return yield* at.unexpected(STARTS)
        return yield* memberOrRelation(at)
    }
  })

/** A text's statements. A text the grammar doesn't allow fails as Pele's parser fails on it, at the place `place` gives. */
export const parse = (text: string, place = Grammar.placeIn(text)): Result.Result<ReadonlyArray<Statement>, Grammar.Failure> => {
  const at = Jison.cursor(lex(text), place)
  return Result.gen(function*() {
    // A first line that says `direction` is that statement, and Pele reads the lines after it with no type line
    // before them, as Mermaid's grammar allows.
    const typed = at.is("CLASS_DIAGRAM")
    if (typed) {
      at.next()
      yield* at.take("NEWLINE")
    }
    const statements: Array<Statement> = []
    for (;;) {
      statements.push(...(yield* statement(at)))
      if (!at.is("NEWLINE")) break
      at.next()
      if (at.is("EOF")) break
    }
    if (typed) yield* at.take("EOF")
    yield* at.take(Jison.END)
    return statements
  })
}
