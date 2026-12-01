/**
 * Mermaid's grammar for `stateDiagram` and `stateDiagram-v2`: its lexer's rules as a table, in the order its
 * grammar file has them, and its statements read from the tokens by hand. What comes out is what the lines
 * say, as Mermaid's parser hands it on: nothing here knows what a state diagram is.
 *
 * The rules and the grammar are Mermaid's, from packages/mermaid/src/diagrams/state/parser/stateDiagram.jison,
 * which carries this notice: "mermaid, https://mermaidjs.github.io/, (c) 2014-2021 Knut Sveidqvist, MIT
 * license. Based on js sequence diagrams jison grammar, https://bramp.github.io/js-sequence-diagrams/,
 * (c) 2012-2013 Andrew Brampton (bramp.net), Simplified BSD license." The text of Mermaid's licence is in
 * test/corpus/LICENSE-mermaid.
 */
import { Result } from "effect"
import * as Grammar from "../../mermaid/Grammar.ts"
import * as Jison from "./Jison.ts"

/** A state as a line names it, with the class `:::` gives it. `[*]` is a start or an end, by where it stands. */
export type Named = Readonly<{ id: string; classes: ReadonlyArray<string> }>

export type Stated = Readonly<{
  is: "state"
  id: string
  /** What the line makes of a state it is the first to name: a plain state, a fork, a join, a choice, a line that splits a composite into regions, or nothing said, where a note names it. */
  type: "default" | "fork" | "join" | "choice" | "divider" | "noted"
  /** Its name, or its name and a line under it. */
  said?: string | ReadonlyArray<string> | undefined
  note?: Readonly<{ position: string; text: string }> | undefined
  /** What a composite state holds. */
  doc?: ReadonlyArray<Statement> | undefined
}>

export type Statement =
  | Stated
  | Readonly<{ is: "relation"; from: Named; to: Named; label: string }>
  | Readonly<{ is: "classDef" | "style" | "class"; id: string; text: string }>
  | Readonly<{ is: "click"; id: string; url: string; tooltip: string }>
  | Readonly<{ is: "direction"; way: string }>
  /** A line that is read and says nothing of the states, as `hide empty description` is. */
  | Readonly<{ is: "nothing" }>

const rule = Jison.rule

/** What matched without its last characters, the stereotype or the words that end it. */
const before = (count: number) => (matched: string): string => matched.slice(0, -count).trim()

/** A line with `direction TB` anywhere on it is that statement, all of it. */
const directions = (states: string): ReadonlyArray<Jison.Rule> =>
  ["tb", "bt", "rl", "lr"].map((way) => rule(states, new RegExp(`.*direction\\s+${way}[^\\n]*`), { token: `direction_${way}` }))

/**
 * A note's lines, to the first `end note` that starts a line. Mermaid's pattern is `[\s\S]*?\n\s*end note`,
 * which reads a run of blank lines again from each of its line breaks. This one matches the same text and
 * takes each run of blanks whole, so it reads the note once.
 */
const NOTE_LINES = /(?:\S|(?=(\s+))\1)*?(?=(\s*\n\s*))\2end note\b/

const RULES: ReadonlyArray<Jison.Rule> = [
  rule("INITIAL", /click\b/, { token: "CLICK" }),
  rule("INITIAL", /href\b/, { token: "HREF" }),
  rule("INITIAL", /"[^"]*"/, { token: "STRING" }),
  rule("INITIAL", /default\b/, { token: "DEFAULT" }),
  ...directions("INITIAL"),
  rule("INITIAL", /\n+/, { token: "NL" }),
  rule("INITIAL", /\s+/),
  rule("STATE struct", /((?!\n)\s)+/),
  rule("INITIAL STATE struct", /#[^\n]*/),
  rule("INITIAL STATE struct", /%%(?!\{)[^\n]*/),
  rule("INITIAL", /scale\s+/, { token: "scale", enter: "SCALE" }),
  rule("SCALE", /\d+/, { token: "WIDTH" }),
  rule("SCALE", /\s+width\b/, { leave: true }),
  rule("INITIAL", /accTitle\s*:\s*/, { token: "acc_title", enter: "acc_title" }),
  rule("acc_title", /[^\n]*/, { token: "acc_title_value", leave: true }),
  rule("INITIAL", /accDescr\s*:\s*/, { token: "acc_descr", enter: "acc_descr" }),
  rule("acc_descr", /[^\n]*/, { token: "acc_descr_value", leave: true }),
  rule("INITIAL", /accDescr\s*\{\s*/, { enter: "acc_descr_multiline" }),
  rule("acc_descr_multiline", /\}/, { leave: true }),
  rule("acc_descr_multiline", /[^}]*/, { token: "acc_descr_multiline_value" }),
  rule("INITIAL struct", /classDef\s+/, { token: "classDef", enter: "CLASSDEF" }),
  rule("CLASSDEF", /default\s+/, { token: "DEFAULT_CLASSDEF_ID", leave: true, enter: "CLASSDEFID" }),
  rule("CLASSDEF", /\w+\s+/, { token: "CLASSDEF_ID", leave: true, enter: "CLASSDEFID" }),
  rule("CLASSDEFID", /[^\n]*/, { token: "CLASSDEF_STYLEOPTS", leave: true }),
  rule("INITIAL struct", /class\s+/, { token: "class", enter: "CLASS" }),
  rule("CLASS", /(\w+)+((,\s*\w+)*)/, { token: "CLASSENTITY_IDS", leave: true, enter: "CLASS_STYLE" }),
  rule("CLASS_STYLE", /[^\n]*/, { token: "STYLECLASS", leave: true }),
  rule("INITIAL struct", /style\s+/, { token: "style", enter: "STYLE" }),
  rule("STYLE", /[\w,]+\s+/, { token: "STYLE_IDS", leave: true, enter: "STYLEDEF_STYLES" }),
  rule("STYLEDEF_STYLES", /[^\n]*/, { token: "STYLEDEF_STYLEOPTS", leave: true }),
  rule("INITIAL struct", /state\s+/, { enter: "STATE" }),
  rule("STATE", /.*<<fork>>/, { token: "FORK", leave: true, text: before(8) }),
  rule("STATE", /.*<<join>>/, { token: "JOIN", leave: true, text: before(8) }),
  rule("STATE", /.*<<choice>>/, { token: "CHOICE", leave: true, text: before(10) }),
  rule("STATE", /.*\[\[fork\]\]/, { token: "FORK", leave: true, text: before(8) }),
  rule("STATE", /.*\[\[join\]\]/, { token: "JOIN", leave: true, text: before(8) }),
  rule("STATE", /.*\[\[choice\]\]/, { token: "CHOICE", leave: true, text: before(10) }),
  ...directions("struct"),
  rule("STATE", /"/, { enter: "STATE_STRING" }),
  rule("STATE", /\s*as\s+/, { token: "AS", enter: "STATE_ID" }),
  rule("STATE_ID", /[^\n{]*/, { token: "ID", cut: "%%", leave: true }),
  rule("STATE_STRING", /"/, { leave: true }),
  rule("STATE_STRING", /[^"]*/, { token: "STATE_DESCR" }),
  rule("STATE", /\w+\s+\w+/, { then: /.*?\{/, wrong: (matched) => `Error: State name must be a single word. Found: "${matched.trim()}"` }),
  rule("STATE", /[^\n\s{]+/, { token: "COMPOSIT_STATE" }),
  rule("STATE", /\n/, { leave: true }),
  rule("INITIAL STATE", /\{/, { token: "STRUCT_START", leave: true, enter: "struct" }),
  rule("struct", /\}/, { token: "STRUCT_STOP", leave: true }),
  rule("struct", /\n/),
  rule("INITIAL struct", /note\s+/, { token: "note", enter: "NOTE" }),
  rule("NOTE", /left of\b/, { token: "left_of", leave: true, enter: "NOTE_ID" }),
  rule("NOTE", /right of\b/, { token: "right_of", leave: true, enter: "NOTE_ID" }),
  rule("NOTE", /"/, { leave: true, enter: "FLOATING_NOTE" }),
  rule("FLOATING_NOTE", /\s*as\s*/, { token: "AS", leave: true, enter: "FLOATING_NOTE_ID" }),
  rule("FLOATING_NOTE", /"/),
  rule("FLOATING_NOTE", /[^"]*/, { token: "NOTE_TEXT" }),
  rule("FLOATING_NOTE_ID", /[^\n]*/, { token: "ID", cut: "%%", leave: true }),
  rule("NOTE_ID", /\s*[^:\n\s-]+/, { token: "ID", cut: "%%", leave: true, enter: "NOTE_TEXT" }),
  // Mermaid drops two characters here for a space and the colon, so with no space the note's first letter goes too.
  rule("NOTE_TEXT", /\s*:[^:\n;]+/, { token: "NOTE_TEXT", leave: true, text: (matched) => matched.slice(2).trim() }),
  rule("NOTE_TEXT", NOTE_LINES, { token: "NOTE_TEXT", leave: true, text: before(8) }),
  rule("INITIAL", /stateDiagram\s+/, { token: "SD" }),
  rule("INITIAL", /stateDiagram-v2\s+/, { token: "SD" }),
  rule("INITIAL", /hide empty description\b/, { token: "HIDE_EMPTY" }),
  rule("INITIAL struct", /\[\*\]/, { token: "EDGE_STATE" }),
  rule("INITIAL struct", /[^:\n\s\-{]+/, { token: "ID", cut: "%%" }),
  rule("INITIAL struct", /\s*:(?:[^:\n;]|:[^:\n;])+/, { token: "DESCR" }),
  rule("INITIAL struct", /-->/, { token: "-->" }),
  rule("struct", /--/, { token: "CONCURRENT" }),
  rule("INITIAL struct", /:::/, { token: "STYLE_SEPARATOR" }),
  // Mermaid's `<<EOF>>` gives one more NL where the text ends, for a last line with no end. `Grammar.read` ends each
  // text it gives a grammar with one, so the table leaves the rule out.
  rule("INITIAL", /./, { token: "INVALID" })
]

const lex = Jison.lexer(RULES, { anyCase: true })

/** The tokens a statement starts with, as Jison's parser lists them where it finds none of them. */
const STARTS =
  "'NL', 'ID', 'HIDE_EMPTY', 'scale', 'COMPOSIT_STATE', 'STATE_DESCR', 'FORK', 'JOIN', 'CHOICE', 'CONCURRENT', 'note', "
  + "'acc_title', 'acc_descr', 'acc_descr_multiline_value', 'CLICK', 'classDef', 'style', 'class', 'direction_tb', "
  + "'direction_bt', 'direction_rl', 'direction_lr', 'EDGE_STATE'"

const NOTHING: Statement = { is: "nothing" }

/** A description's words, without the colon it starts with. */
const afterColon = (text: string): string => text.slice(1).trim()

export type Parsed = Readonly<{ doc: ReadonlyArray<Statement>; dividers: number }>

/**
 * A text's statements, and how many lines of `--` it has: each is named `divider-id-` and its number, counted
 * through the text. A text the grammar doesn't allow fails as Jison's parser fails on it, at the place `place`
 * gives. The text is as `Grammar.read` gives it: from the line that names the type, with no blank line before it,
 * to a line end.
 */
export const parse = (text: string, place = Grammar.placeIn(text)): Result.Result<Parsed, Grammar.Failure> => {
  const at = Jison.cursor(lex(text), place)
  let dividers = 0

  const named = (): Result.Result<Named, Grammar.Failure> =>
    Result.gen(function*() {
      const id = yield* at.take("ID", "EDGE_STATE")
      if (!at.is("STYLE_SEPARATOR")) return { id, classes: [] }
      at.next()
      return { id, classes: [yield* at.take("ID")] }
    })

  const statement = (inside: boolean): Result.Result<ReadonlyArray<Statement>, Grammar.Failure> =>
    Result.gen(function*() {
      const token = at.now()
      switch (token.name) {
        case "ID":
        case "EDGE_STATE": {
          const from = yield* named()
          if (at.is("DESCR")) return [{ is: "state", id: from.id, type: "default", said: afterColon(at.next().text) }]
          if (!at.is("-->")) return [{ is: "state", id: from.id, type: "default" }]
          at.next()
          const to = yield* named()
          return [{ is: "relation", from, to, label: at.is("DESCR") ? afterColon(at.next().text) : "" }]
        }
        case "COMPOSIT_STATE":
          at.next()
          if (at.is("STRUCT_START")) return [yield* composite(token.text, "")]
          // A state named with nothing after it says nothing, and the grammar drops it where its name is the text it gives a blank line.
          return token.text === "nl" ? [] : [NOTHING]
        case "STATE_DESCR": {
          at.next()
          yield* at.take("AS")
          const id = yield* at.take("ID")
          if (at.is("STRUCT_START")) return [yield* composite(id, token.text)]
          const [name = "", under = ""] = id.split(":")
          return [{ is: "state", id: id.includes(":") ? name : id, type: "default", said: id.includes(":") ? [token.text.trim(), under] : token.text.trim() }]
        }
        case "FORK":
          return [{ is: "state", id: at.next().text, type: "fork" }]
        case "JOIN":
          return [{ is: "state", id: at.next().text, type: "join" }]
        case "CHOICE":
          return [{ is: "state", id: at.next().text, type: "choice" }]
        case "CONCURRENT":
          at.next()
          dividers += 1
          return [{ is: "state", id: `divider-id-${dividers}`, type: "divider" }]
        case "note": {
          at.next()
          if (at.is("left_of", "right_of")) {
            const position = at.next().text
            const id = (yield* at.take("ID")).trim()
            return [{ is: "state", id, type: "noted", note: { position, text: yield* at.take("NOTE_TEXT") } }]
          }
          if (!at.is("NOTE_TEXT")) return yield* at.unexpected("'NOTE_TEXT', 'left_of', 'right_of'")
          at.next()
          yield* at.take("AS")
          yield* at.take("ID")
          return [NOTHING]
        }
        case "direction_tb":
        case "direction_bt":
        case "direction_rl":
        case "direction_lr":
          return [{ is: "direction", way: at.next().name.slice(-2).toUpperCase() }]
        case "HIDE_EMPTY":
        case "acc_descr_multiline_value":
          at.next()
          return [NOTHING]
        case "scale":
          at.next()
          yield* at.take("WIDTH")
          return [NOTHING]
        case "acc_title":
          at.next()
          yield* at.take("acc_title_value")
          return [NOTHING]
        case "acc_descr":
          at.next()
          yield* at.take("acc_descr_value")
          return [NOTHING]
        case "CLICK": {
          at.next()
          const { id } = yield* named()
          const href = at.is("HREF")
          if (!href && !at.is("STRING")) return yield* at.unexpected("'STRING', 'HREF'")
          if (href) at.next()
          const url = yield* at.take("STRING")
          const tooltip = href ? "" : yield* at.take("STRING")
          yield* at.take("NL")
          return [{ is: "click", id, url, tooltip }]
        }
        case "classDef":
          at.next()
          return [{ is: "classDef", id: (yield* at.take("CLASSDEF_ID")).trim(), text: yield* at.take("CLASSDEF_STYLEOPTS") }]
        case "style":
          at.next()
          return [{ is: "style", id: yield* at.take("STYLE_IDS"), text: yield* at.take("STYLEDEF_STYLEOPTS") }]
        case "class":
          at.next()
          return [{ is: "class", id: yield* at.take("CLASSENTITY_IDS"), text: (yield* at.take("STYLECLASS")).trim() }]
        default:
          return yield* at.unexpected(`'${inside ? "STRUCT_STOP" : Jison.END}', ${STARTS}`)
      }
    })

  const document = (inside: boolean): Result.Result<ReadonlyArray<Statement>, Grammar.Failure> =>
    Result.gen(function*() {
      const doc: Array<Statement> = []
      while (!at.is(inside ? "STRUCT_STOP" : Jison.END)) {
        if (at.is("NL")) at.next()
        else doc.push(...(yield* statement(inside)))
      }
      return doc
    })

  /** A composite state, from its `{` to its `}`. */
  const composite = (id: string, said: string): Result.Result<Stated, Grammar.Failure> =>
    Result.gen(function*() {
      at.next()
      const doc = yield* document(true)
      at.next()
      return { is: "state", id, type: "default", said, doc }
    })

  return Result.gen(function*() {
    if (!at.is("SD")) return yield* at.unexpected("'NL', 'SD'")
    at.next()
    return { doc: yield* document(false), dividers }
  })
}
