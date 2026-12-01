/**
 * Mermaid's grammar for `flowchart`: its lexer's rules as a table, in the order its grammar file has them, and its
 * statements read from the tokens by hand. Each statement is handed on as it is read, since Pele's database
 * refuses some of them as they come, and a text it refuses there fails before a line after it is read.
 *
 * The rules and the grammar are Mermaid's, from packages/mermaid/src/diagrams/flowchart/parser/flow.jison, which
 * Mermaid publishes under its MIT licence; the licence's text is in test/corpus/LICENSE-mermaid. Where Pele 1.13.0
 * reads a text otherwise, this reads it as Pele does, and says so.
 */
import { Array, Option, Record, Result } from "effect"
import { type Edit, inputOffset } from "../../mermaid/Edits.ts"
import type * as Grammar from "../../mermaid/Grammar.ts"
import * as Jison from "./Jison.ts"
import { UNICODE_TEXT } from "./Letters.ts"

/** How a label is written: as words or between quotes, or as Markdown between "` and `". */
export type LabelType = "text" | "markdown"

export type Words = Readonly<{ text: string; type: LabelType }>

/** A line's heads and stroke, as Mermaid names them, and the steps its extra dashes ask it to span. */
export type Arrow = Readonly<{ type: string; stroke: string; length: number | undefined }>

export type Statement =
  /** The way the flow reads, from its first line: TB, BT, LR or RL, or BR, which Mermaid reads and draws no way. */
  | Readonly<{ is: "direction"; way: string }>
  /** A node named, with the label and the shape its brackets give it, as Mermaid names the shape. */
  | Readonly<{ is: "vertex"; id: string; label: Words | undefined; shape: string | undefined }>
  /** `style`: the styles it gives a node, and where it is, as the allow-list may leave one out. So too `linkStyle`, `classDef` and `click`. */
  | Readonly<{ is: "style"; id: string; styles: ReadonlyArray<string>; at: Grammar.Place }>
  /** What a node's `@{ ... }` says of it, as written, and where its `@{` is. */
  | Readonly<{ is: "data"; id: string; data: string; at: Grammar.Place }>
  /** A line from each node `from` names to each `to` names, and the id it gives the line from the last of one to the first of the other. */
  | Readonly<{ is: "edge"; from: Array.NonEmptyReadonlyArray<string>; to: Array.NonEmptyReadonlyArray<string>; arrow: Arrow; label: Words | undefined; id: string | undefined }>
  /** `linkStyle`: the lines it names by number, or `default`, and the curve or the styles it gives them, or both. */
  | Readonly<{ is: "linkStyle"; positions: ReadonlyArray<string>; interpolate: string | undefined; styles: ReadonlyArray<string> | undefined; at: Grammar.Place }>
  /** `classDef`: the classes named, with commas between them, and their styles. */
  | Readonly<{ is: "classDef"; ids: string; styles: ReadonlyArray<string>; at: Grammar.Place }>
  /** `class` or `:::`: the ids named, with commas between them, given a class. */
  | Readonly<{ is: "class"; ids: string; name: string }>
  /**
   * `click`: a function to call, which is never run, or a link and the window it opens in; and a tooltip. Its place
   * is the first id it names, as `click ` is no token.
   */
  | Readonly<{ is: "click"; ids: string; call: boolean; href: string | undefined; target: string | undefined; tooltip: string | undefined; at: Grammar.Place }>
  /** A subgraph (or agentflow `flow`), at its `end`: its id, its title, the names its lines gave and its own direction. */
  | Readonly<{ is: "subgraph"; id: string; title: Words | undefined; names: ReadonlyArray<string>; direction: string | undefined }>
  /** An agentflow `global ... end` block: the names its lines gave. */
  | Readonly<{ is: "global"; names: ReadonlyArray<string> }>
  /** An agentflow `connector id["Title"]` declaration. */
  | Readonly<{ is: "connector"; id: string; title: Words | undefined }>
  | Readonly<{ is: "accTitle"; text: string }>

export type Mode = "flowchart" | "agentflow"

/** The statement of one kind. */
export type Said<Is extends Statement["is"]> = Extract<Statement, { is: Is }>

/** Takes a statement as it is read, and says whether the text fails there. */
export type Say = (statement: Statement) => Result.Result<void, Grammar.Failure>

const rule = Jison.rule

/** Every state, for Mermaid's `<*>`. Its file declares three more, `vertex`, `href` and `shapeDataEndBracket`, which no rule enters. */
const ALL = "INITIAL string md_string acc_title acc_descr acc_descr_multiline dir text ellipseText trapText edgeText thickEdgeText "
  + "dottedEdgeText click callbackname callbackargs shapeData shapeDataStr"

/** A line with `direction TB` anywhere on it is that statement, all of it. */
const DIRECTIONS: Readonly<Record<string, string>> = { direction_tb: "TB", direction_bt: "BT", direction_rl: "RL", direction_lr: "LR", direction_td: "TD" }

// Jison ends a rule that is a word with a word boundary. The file's second rules for `>`, `*`, `#`, `&` and `"`
// are never reached, as its first take them. Its rule for a character of an ellipse's label has a second choice,
// `-!)`, never reached, as the first takes the `-`. Its rule for a call's `()` with blanks between is left out, as
// the rules for `(` and `)` read it the same. Pele reads a name without the `=` Mermaid's NODE_STRING lets
// one hold, and reads no `=` in a thick line's label nor `.` in a dotted one's, where Mermaid reads one alone.
const SHARED_HEAD: ReadonlyArray<Jison.Rule> = [
  rule("INITIAL", /accTitle\s*:\s*/, { token: "acc_title", enter: "acc_title" }),
  rule("acc_title", /[^\n]*/, { token: "acc_title_value", leave: true }),
  rule("INITIAL", /accDescr\s*:\s*/, { token: "acc_descr", enter: "acc_descr" }),
  rule("acc_descr", /[^\n]*/, { token: "acc_descr_value", leave: true }),
  rule("INITIAL", /accDescr\s*\{\s*/, { enter: "acc_descr_multiline" }),
  rule("acc_descr_multiline", /\}/, { leave: true }),
  rule("acc_descr_multiline", /[^}]*/, { token: "acc_descr_multiline_value" }),
  rule("INITIAL", /@\{/, { token: "SHAPE_DATA", text: () => "", enter: "shapeData" }),
  rule("shapeData", /"/, { token: "SHAPE_DATA", enter: "shapeDataStr" }),
  rule("shapeDataStr", /"/, { token: "SHAPE_DATA", leave: true }),
  rule("shapeDataStr", /[^"]+/, { token: "SHAPE_DATA", text: (matched) => matched.replace(/\n\s*/g, "<br/>") }),
  rule("shapeData", /[^}^"]+/, { token: "SHAPE_DATA" }),
  rule("shapeData", /\}/, { leave: true }),
  rule("INITIAL", /call\s+/, { enter: "callbackname" }),
  rule("callbackname", /\(/, { leave: true, enter: "callbackargs" }),
  rule("callbackname", /[^(]*/, { token: "CALLBACKNAME" }),
  rule("callbackargs", /\)/, { leave: true }),
  rule("callbackargs", /[^)]*/, { token: "CALLBACKARGS" }),
  rule("md_string", /[^`"]+/, { token: "MD_STR" }),
  rule("md_string", /`"/, { leave: true }),
  rule(ALL, /"`/, { enter: "md_string" }),
  rule("string", /[^"]+/, { token: "STR" }),
  rule("string", /"/, { leave: true }),
  rule(ALL, /"/, { enter: "string" }),
  rule("INITIAL", /style\b/, { token: "STYLE" }),
  rule("INITIAL", /default\b/, { token: "DEFAULT" }),
  rule("INITIAL", /linkStyle\b/, { token: "LINKSTYLE" }),
  rule("INITIAL", /interpolate\b/, { token: "INTERPOLATE" }),
  rule("INITIAL", /classDef\b/, { token: "CLASSDEF" }),
  rule("INITIAL", /class\b/, { token: "CLASS" }),
  rule("INITIAL", /href\s/, { token: "HREF" }),
  rule("INITIAL", /click\s+/, { enter: "click" }),
  rule("click", /\s/, { leave: true }),
  rule("click", /\S*/, { token: "CLICK" })
]

const SHARED_MID: ReadonlyArray<Jison.Rule> = [
  ...["_self", "_blank", "_parent", "_top"].map((target) => rule("INITIAL", new RegExp(`${target}\\b`), { token: "LINK_TARGET" })),
  rule("dir", /(\r?\n)*\s*\n/, { token: "NODIR", leave: true }),
  ...["LR\\b", "RL\\b", "TB\\b", "BT\\b", "TD\\b", "BR\\b", "<", ">", "\\^", "v\\b"].map((way) => rule("dir", new RegExp(`\\s*${way}`), { token: "DIR", leave: true })),
  ...Object.entries(DIRECTIONS).map(([token, way]) => rule("INITIAL", new RegExp(`.*direction\\s+${way}[^\\n]*`), { token })),
  rule("INITIAL", /[^\s"]+@(?=[^{"])/, { token: "LINK_ID" }),
  rule("INITIAL", /[0-9]+/, { token: "NUM" }),
  rule("INITIAL", /#/, { token: "BRKT" }),
  rule("INITIAL", /:::/, { token: "STYLE_SEPARATOR" }),
  rule("INITIAL", /:/, { token: "COLON" }),
  rule("INITIAL", /&/, { token: "AMP" }),
  rule("INITIAL", /;/, { token: "SEMI" }),
  rule("INITIAL", /,/, { token: "COMMA" }),
  rule("INITIAL", /\*/, { token: "MULT" })
]

const SHARED_SHAPES_HEAD: ReadonlyArray<Jison.Rule> = [
  rule("ellipseText", /[-/)]\)/, { token: "-)", leave: true })
]

const SHARED_SHAPES_MID: ReadonlyArray<Jison.Rule> = [
  rule(ALL, /\(-/, { token: "(-", enter: "ellipseText" }),
  rule("text", /\]\)/, { token: "STADIUMEND", leave: true }),
  rule(ALL, /\(\[/, { token: "STADIUMSTART", enter: "text" }),
  rule("text", /\]\]/, { token: "SUBROUTINEEND", leave: true }),
  rule(ALL, /\[\[/, { token: "SUBROUTINESTART", enter: "text" }),
  rule("INITIAL", /\[\|/, { token: "VERTEX_WITH_PROPS_START" }),
  rule("INITIAL", />/, { token: "TAGEND", enter: "text" }),
  rule("text", /\)\]/, { token: "CYLINDEREND", leave: true }),
  rule(ALL, /\[\(/, { token: "CYLINDERSTART", enter: "text" }),
  rule("text", /\)\)\)/, { token: "DOUBLECIRCLEEND", leave: true }),
  rule(ALL, /\(\(\(/, { token: "DOUBLECIRCLESTART", enter: "text" }),
  rule("trapText", /[\\(?=\])]\]/, { token: "TRAPEND", leave: true }),
  rule("trapText", /\/\]/, { token: "INVTRAPEND", leave: true })
]

const SHARED_SHAPES_TAIL: ReadonlyArray<Jison.Rule> = [
  rule(ALL, /\[\//, { token: "TRAPSTART", enter: "trapText" }),
  rule(ALL, /\[\\/, { token: "INVTRAPSTART", enter: "trapText" }),
  rule("INITIAL", /</, { token: "TAGSTART" }),
  rule("INITIAL", /\^/, { token: "UP" }),
  rule("INITIAL", /\\\|/, { token: "SEP" }),
  rule("INITIAL", /v\b/, { token: "DOWN" })
]

const SHARED_TAIL_HEAD: ReadonlyArray<Jison.Rule> = [
  rule("INITIAL", /(?:[A-Za-z0-9!"#$%&'*+.`?\\_/]|-(?=[^>.-]))+/, { token: "NODE_STRING" }),
  rule("INITIAL", /-/, { token: "MINUS" }),
  rule("INITIAL", UNICODE_TEXT, { token: "UNICODE_TEXT" }),
  rule("text", /\|/, { token: "PIPE", leave: true }),
  rule(ALL, /\|/, { token: "PIPE", enter: "text" }),
  rule("text", /\)/, { token: "PE", leave: true }),
  rule(ALL, /\(/, { token: "PS", enter: "text" }),
  rule("text", /\]/, { token: "SQE", leave: true }),
  rule(ALL, /\[/, { token: "SQS", enter: "text" }),
  rule("text", /\}/, { token: "DIAMOND_STOP", leave: true }),
  rule(ALL, /\{/, { token: "DIAMOND_START", enter: "text" })
]

const SHARED_TAIL_END: ReadonlyArray<Jison.Rule> = [
  rule("INITIAL", /(\r?\n)+/, { token: "NEWLINE" }),
  rule("INITIAL", /[^\S\n\r]+/, { token: "SPACE" }),
  rule("INITIAL", /$/, { token: "EOF" })
]

const RULES: ReadonlyArray<Jison.Rule> = [
  ...SHARED_HEAD,
  ...["flowchart-elk", "swimlane-beta", "graph", "flowchart"].map((word) => rule("INITIAL", new RegExp(`${word}\\b`), { token: "GRAPH", enter: "dir", once: true })),
  rule("INITIAL", /subgraph\b/, { token: "subgraph" }),
  rule("INITIAL", /end\b\s*/, { token: "end" }),
  ...SHARED_MID,
  rule("INITIAL edgeText", /\s*[xo<]?--+[-xo>]\s*/, { token: "LINK", leave: true }),
  rule("INITIAL", /\s*[xo<]?--\s*/, { token: "START_LINK", enter: "edgeText" }),
  rule("edgeText", /[^-]|-(?!-)/, { token: "EDGE_TEXT" }),
  rule("INITIAL thickEdgeText", /\s*[xo<]?==+[=xo>]\s*/, { token: "LINK", leave: true }),
  rule("INITIAL", /\s*[xo<]?==\s*/, { token: "START_LINK", enter: "thickEdgeText" }),
  rule("thickEdgeText", /[^=]/, { token: "EDGE_TEXT" }),
  rule("INITIAL dottedEdgeText", /\s*[xo<]?-?\.+-[xo>]?\s*/, { token: "LINK", leave: true }),
  rule("INITIAL", /\s*[xo<]?-\.\s*/, { token: "START_LINK", enter: "dottedEdgeText" }),
  rule("dottedEdgeText", /[^.]/, { token: "EDGE_TEXT" }),
  rule(ALL, /\s*~~~+\s*/, { token: "LINK" }),
  ...SHARED_SHAPES_HEAD,
  rule("ellipseText", /[^()[\]{}]/, { token: "TEXT" }),
  ...SHARED_SHAPES_MID,
  rule("trapText", /\/(?!\])|\\(?!\])|[^\\[\](){}/]+/, { token: "TEXT" }),
  ...SHARED_SHAPES_TAIL,
  ...SHARED_TAIL_HEAD,
  rule("text", /[^[\](){}|"]+/, { token: "TEXT" }),
  ...SHARED_TAIL_END
]

const AGENTFLOW_RULES: ReadonlyArray<Jison.Rule> = [
  ...SHARED_HEAD,
  rule("INITIAL", /agentflow-beta\b/, { token: "GRAPH", enter: "dir", once: true }),
  rule("INITIAL", /flow\b/, { token: "flow" }),
  rule("INITIAL", /connector\b/, { token: "connector" }),
  rule("INITIAL", /global\b[ \t]*/, { token: "global" }),
  rule("INITIAL", /end\b[ \t]*/, { token: "end" }),
  ...SHARED_MID,
  rule("INITIAL edgeText", /\s*--+[x>]\s*/, { token: "LINK", leave: true }),
  rule("INITIAL", /\s*--\s*/, { token: "START_LINK", enter: "edgeText" }),
  rule("edgeText", /[^-]|-(?!-)/, { token: "EDGE_TEXT" }),
  rule("INITIAL", /\s*-\.+-\s*/, { token: "LINK" }),
  rule("text ellipseText trapText", /%%(?!\{)[^\n]*/, {}),
  ...SHARED_SHAPES_HEAD,
  rule("ellipseText", /[^()[\]{}%]/, { token: "TEXT" }),
  ...SHARED_SHAPES_MID,
  rule("trapText", /\/(?!\])|\\(?!\])|[^\\[\](){}/%]+/, { token: "TEXT" }),
  ...SHARED_SHAPES_TAIL,
  rule("INITIAL", /[ \t]*%%(?!\{)[^\n]*/, { token: "COMMENT" }),
  ...SHARED_TAIL_HEAD,
  rule("text", /[^[\](){}|"%]+/, { token: "TEXT" }),
  ...SHARED_TAIL_END
]

const lexFlowchart = Jison.lexer(RULES)
const lexAgentflow = Jison.lexer(AGENTFLOW_RULES)

/** The tokens a node's id is made of. */
const ID = ["NUM", "NODE_STRING", "DOWN", "MINUS", "DEFAULT", "COMMA", "COLON", "AMP", "BRKT", "MULT", "UNICODE_TEXT"]

/** The tokens a function's name and a curve's are made of. Mermaid lists DIR too, which the lexer gives only on the first line. */
const ALPHANUM = ["NUM", "UNICODE_TEXT", "NODE_STRING", "DOWN", "MINUS", "COMMA", "COLON", "AMP", "BRKT", "MULT"]

/** Tokens a label's words go on with, which Pele lists after a label's closing bracket where it is missing. */
const TEXT_GOES_ON = ["UNICODE_TEXT", "TEXT", "TAGSTART"]

/** The tokens a subgraph's name is made of: words with blanks between them, and any keyword but DIR, which comes only on the first line. */
const NO_TAGS = [
  "NUM", "NODE_STRING", "SPACE", "MINUS", "AMP", "UNICODE_TEXT", "COLON", "MULT", "BRKT", "STYLE", "LINKSTYLE", "CLASSDEF", "CLASS",
  "CLICK", "GRAPH", "subgraph", "end", "DOWN", "UP", "START_LINK"
]

const AGENTFLOW_NO_TAGS = [
  "NUM", "NODE_STRING", "SPACE", "MINUS", "AMP", "UNICODE_TEXT", "COLON", "MULT", "BRKT", "STYLE", "LINKSTYLE", "CLASSDEF", "CLASS",
  "CLICK", "GRAPH", "flow", "connector", "global", "end", "DOWN", "UP", "START_LINK"
]

/** The tokens a style is made of, run together. Mermaid lists units and percents too, which its lexer never gives. */
const STYLE_PARTS = ["NUM", "NODE_STRING", "COLON", "SPACE", "BRKT", "STYLE"]

/** The tokens a line may start with, as Pele lists them where it finds none of them. */
const STARTS = "'SEMI', 'NEWLINE', 'SPACE', 'EOF', 'subgraph', 'acc_title', 'acc_descr', 'acc_descr_multiline_value', 'STYLE', 'LINKSTYLE', "
  + "'CLASSDEF', 'CLASS', 'CLICK', 'NODE_STRING'"

const AGENTFLOW_STARTS = "'COMMENT', 'SEMI', 'NEWLINE', 'SPACE', 'EOF', 'flow', 'global', 'connector', 'acc_title', 'acc_descr', "
  + "'acc_descr_multiline_value', 'STYLE', 'LINKSTYLE', 'CLASSDEF', 'CLASS', 'CLICK', 'NODE_STRING'"

type Close = readonly [close: string, shape: string]

/** Each bracket a node's label opens with, the one that closes it, and the shape they draw. */
const BRACKETS: Readonly<Record<string, Close>> = {
  SQS: ["SQE", "square"],
  DOUBLECIRCLESTART: ["DOUBLECIRCLEEND", "doublecircle"],
  "(-": ["-)", "ellipse"],
  STADIUMSTART: ["STADIUMEND", "stadium"],
  SUBROUTINESTART: ["SUBROUTINEEND", "subroutine"],
  CYLINDERSTART: ["CYLINDEREND", "cylinder"],
  TAGEND: ["SQE", "odd"]
}

/** The slanted brackets: the bracket that closes each and the shape, and the other that may close it and the shape that draws. */
const SLANTS: Readonly<Record<string, readonly [Close, Close]>> = {
  TRAPSTART: [["TRAPEND", "trapezoid"], ["INVTRAPEND", "lean_right"]],
  INVTRAPSTART: [["INVTRAPEND", "inv_trapezoid"], ["TRAPEND", "lean_left"]]
}

/** Each way a flowchart's first line says, as Mermaid reads the marks. */
const WAYS: Readonly<Record<string, string>> = { "<": "RL", "^": "BT", ">": "LR", v: "TB" }

/** What the last character of an arrow draws at its end, and the first character that draws it at the start too. */
const HEADS: Readonly<Record<string, readonly [type: string, start: string]>> = { x: ["arrow_cross", "x"], ">": ["arrow_point", "<"], o: ["arrow_circle", "o"] }

/** What the first character of an arrow whose label is inside it draws at its start. */
const START_HEADS: Readonly<Record<string, string>> = { "<": "arrow_point", x: "arrow_cross", o: "arrow_circle" }

const INVALID: Arrow = { type: "INVALID", stroke: "INVALID", length: undefined }

/** An arrow, as Mermaid's destructLink reads one: from its end, and with its start where its label is inside it. */
const arrowOf = (end: string, start?: string): Arrow => {
  const written = end.trim()
  const head = Record.get(HEADS, written.slice(-1))
  const both = Option.isSome(head) && written.startsWith(head.value[1])
  const line = written.slice(both ? 1 : 0, -1)
  const dots = line.split(".").length - 1
  const ends: Arrow = {
    type: Option.match(head, { onNone: () => "arrow_open", onSome: ([type]) => (both ? `double_${type}` : type) }),
    stroke: dots > 0 ? "dotted" : line.startsWith("~") ? "invisible" : line.startsWith("=") ? "thick" : "normal",
    length: dots > 0 ? dots : line.length - 1
  }
  if (start === undefined) return ends
  const type = Record.get(START_HEADS, start.trim().charAt(0))
  if (Option.isNone(type)) return ends
  return type.value === ends.type ? { ...ends, type: `double_${ends.type}` } : INVALID
}

/** A subgraph (or agentflow `flow`/`global`) open at a line: its id, title, metadata, and what its lines say. */
type Frame = {
  readonly global?: boolean
  readonly named: string | undefined
  readonly title: Words | undefined
  readonly data?: Readonly<{ text: string; at: Grammar.Place }>
  readonly names: Array<string>
  direction: string | undefined
}

// Mermaid takes the blanks from between a `}` and the end of its line before it reads a text.
const BRACE_TRAIL = /}\s*\n/g

/** A text's tokens as they are read, what takes each statement, and where a token is in the author's text. */
type Reading = Readonly<{ at: Jison.Cursor; say: Say; placed: (at: number) => Grammar.Place; mode: Mode }>

/** The token named, moving past it. Where it isn't there, Pele lists it before `others`, which may come before it. */
const expect = (at: Jison.Cursor, name: string, ...others: ReadonlyArray<string>): Result.Result<string, Grammar.Failure> =>
  at.is(name) ? Result.succeed(at.next().text) : at.unexpected(Jison.expecting([name, ...others]))

/** A label's closing bracket. */
const close = (at: Jison.Cursor, name: string) => expect(at, name, ...TEXT_GOES_ON)

const blanks = (at: Jison.Cursor): void => {
  while (at.is("SPACE")) at.next()
}

const separator = (at: Jison.Cursor, mode: Mode = "flowchart") =>
  mode === "agentflow" ? at.take("SEMI", "NEWLINE", "EOF", "COMMENT") : at.take("SEMI", "NEWLINE", "EOF")

/** A label: a string or words, and the words after it, which `parts` names. Where there is none, Pele lists `expected`. */
const words = (at: Jison.Cursor, parts: ReadonlyArray<string>, expected: string): Result.Result<Words, Grammar.Failure> => {
  if (!at.is("STR", "MD_STR", ...parts)) return at.unexpected(expected)
  const type = at.is("MD_STR") ? "markdown" : "text"
  let said = at.next().text
  while (at.is(...parts)) said += at.next().text
  return Result.succeed({ text: said, type })
}

// Mermaid lists more tokens a label's words are made of, which no label's state of the lexer gives.
const text = (at: Jison.Cursor) => words(at, ["TEXT"], "'UNICODE_TEXT', 'TEXT', 'TAGSTART', 'TAGEND', 'STR', 'MD_STR'")

const id = (at: Jison.Cursor) => at.run(ID, "'NODE_STRING'")

const styles = (at: Jison.Cursor) => at.commas(() => at.run(STYLE_PARTS, "'NODE_STRING', 'NUM', 'COLON', 'BRKT'"))

/** A label between brackets whose ends double, as `((` and `))` draw a circle where `(` and `)` draw a round box. */
const doubled = (at: Jison.Cursor, open: string, shut: string, twice: string, once: string) =>
  Result.gen(function*() {
    at.next()
    const both = at.is(open)
    if (both) at.next()
    const label = yield* text(at)
    yield* close(at, shut)
    if (both) yield* at.take(shut)
    return { label, shape: both ? twice : once }
  })

/** The label in the brackets after a node's id and the shape they draw, or none where there are no brackets. */
const bracketed = (at: Jison.Cursor): Result.Result<Readonly<{ label: Words; shape: string }> | undefined, Grammar.Failure> =>
  Result.gen(function*() {
    const opened = at.now().name
    if (opened === "PS") return yield* doubled(at, "PS", "PE", "circle", "round")
    if (opened === "DIAMOND_START") return yield* doubled(at, "DIAMOND_START", "DIAMOND_STOP", "hexagon", "diamond")
    if (opened === "VERTEX_WITH_PROPS_START") {
      // `[|field:value|label]`: Mermaid keeps the field, which nothing draws.
      at.next()
      yield* at.take("NODE_STRING")
      yield* at.take("COLON")
      yield* at.take("NODE_STRING")
      yield* at.take("PIPE")
      const label = yield* text(at)
      yield* close(at, "SQE")
      return { label, shape: "rect" }
    }
    const slant = Record.get(SLANTS, opened)
    if (Option.isSome(slant)) {
      const [[shut, shape], [other, otherShape]] = slant.value
      at.next()
      const label = yield* text(at)
      if (at.is(other)) {
        at.next()
        return { label, shape: otherShape }
      }
      yield* close(at, shut)
      return { label, shape }
    }
    const bracket = Record.get(BRACKETS, opened)
    if (Option.isNone(bracket)) return undefined
    at.next()
    const label = yield* text(at)
    yield* close(at, bracket.value[0])
    return { label, shape: bracket.value[1] }
  })

/** A node's id, its label and shape, and a class after `:::`. */
const vertex = ({ at, say }: Reading): Result.Result<string, Grammar.Failure> =>
  Result.gen(function*() {
    const named = yield* id(at)
    const shaped = yield* bracketed(at)
    yield* say({ is: "vertex", id: named, label: shaped?.label, shape: shaped?.shape })
    if (at.is("STYLE_SEPARATOR")) {
      at.next()
      yield* say({ is: "class", ids: named, name: yield* id(at) })
    }
    return named
  })

/** A node's `@{ ... }`: its text, and where its `@{` is. */
const data = ({ at, placed }: Reading, named: string): Result.Result<Statement, Grammar.Failure> =>
  Result.gen(function*() {
    const where = placed(at.now().at)
    return { is: "data", id: named, at: where, data: yield* at.run(["SHAPE_DATA"]) }
  })

/** Nodes with `&` between them. Each node's data is said once the node after its `&` is read, or the last's at once. */
const nodes = (reading: Reading): Result.Result<Array.NonEmptyReadonlyArray<string>, Grammar.Failure> =>
  Result.gen(function*() {
    const { at, say } = reading
    const ids: Array.NonEmptyArray<string> = [yield* vertex(reading)]
    for (;;) {
      const given = at.is("SHAPE_DATA") ? yield* data(reading, Array.lastNonEmpty(ids)) : undefined
      if (!at.is("SPACE")) {
        if (given !== undefined) yield* say(given)
        return ids
      }
      blanks(at)
      if (!at.is("AMP")) return given === undefined ? ids : yield* at.unexpected("'AMP'")
      at.next()
      if (!at.is("SPACE")) return yield* at.unexpected("'SPACE'")
      blanks(at)
      const next = yield* vertex(reading)
      if (given !== undefined) yield* say(given)
      ids.push(next)
    }
  })

/** A line between nodes: its id, its arrow, and its label, between pipes after the arrow or inside it. */
const link = (at: Jison.Cursor) =>
  Result.gen(function*() {
    // Mermaid takes the first `@` out of a line's id, which runs to the last.
    const named = at.is("LINK_ID") ? at.next().text.replace("@", "") : undefined
    if (at.is("LINK")) {
      const arrow = arrowOf(at.next().text)
      if (!at.is("PIPE")) return { arrow, label: undefined, id: named }
      at.next()
      const label = yield* text(at)
      yield* close(at, "PIPE")
      if (at.is("SPACE")) at.next()
      return { arrow, label, id: named }
    }
    if (!at.is("START_LINK")) return yield* at.unexpected("'LINK', 'START_LINK'")
    const start = at.next().text
    const label = yield* words(at, ["EDGE_TEXT"], "'EDGE_TEXT', 'STR', 'MD_STR'")
    return { arrow: arrowOf(yield* expect(at, "LINK", "EDGE_TEXT"), start), label, id: named }
  })

/** Nodes and the lines between them. Gives the ids it names. */
const chain = (reading: Reading): Result.Result<ReadonlyArray<string>, Grammar.Failure> =>
  Result.gen(function*() {
    const { at, say } = reading
    let from = yield* nodes(reading)
    const named: Array<string> = [...from]
    while (at.is("LINK", "START_LINK", "LINK_ID")) {
      const line = yield* link(at)
      const to = yield* nodes(reading)
      yield* say({ is: "edge", from, to, ...line })
      named.push(...to)
      from = to
    }
    return named
  })

/** The lines `linkStyle` names: `default`, or their numbers with commas between them. */
const positions = (at: Jison.Cursor): Result.Result<ReadonlyArray<string>, Grammar.Failure> => {
  if (at.is("DEFAULT")) return Result.succeed([at.next().text])
  if (!at.is("NUM")) return at.unexpected("'NUM', 'DEFAULT'")
  return at.commas(() => at.take("NUM"))
}

const linkStyle = (at: Jison.Cursor, where: Grammar.Place): Result.Result<Statement, Grammar.Failure> =>
  Result.gen(function*() {
    at.next()
    yield* at.take("SPACE")
    const lines = yield* positions(at)
    yield* at.take("SPACE")
    if (!at.is("INTERPOLATE")) return { is: "linkStyle", positions: lines, interpolate: undefined, styles: yield* styles(at), at: where }
    at.next()
    yield* at.take("SPACE")
    const interpolate = yield* at.run(ALPHANUM, "'NODE_STRING'")
    if (!at.is("SPACE")) return { is: "linkStyle", positions: lines, interpolate, styles: undefined, at: where }
    at.next()
    return { is: "linkStyle", positions: lines, interpolate, styles: yield* styles(at), at: where }
  })

/** The tooltip after a blank, if there is one. */
const tooltip = (at: Jison.Cursor): Result.Result<string | undefined, Grammar.Failure> => {
  if (!at.is("SPACE")) return Result.succeed(undefined)
  at.next()
  return at.take("STR")
}

/** After a click's link: the window it opens in, or a tooltip and then the window, each after a blank. */
const href = (at: Jison.Cursor, ids: string, url: string, where: Grammar.Place): Result.Result<Statement, Grammar.Failure> =>
  Result.gen(function*() {
    const link: Said<"click"> = { is: "click", ids, call: false, href: url, target: undefined, tooltip: undefined, at: where }
    if (!at.is("SPACE")) return link
    at.next()
    if (at.is("LINK_TARGET")) return { ...link, target: at.next().text }
    const tip = yield* expect(at, "STR", "LINK_TARGET")
    if (!at.is("SPACE")) return { ...link, tooltip: tip }
    at.next()
    return { ...link, target: yield* at.take("LINK_TARGET"), tooltip: tip }
  })

const click = (at: Jison.Cursor, where: Grammar.Place): Result.Result<Statement, Grammar.Failure> =>
  Result.gen(function*() {
    const ids = at.next().text
    if (at.is("HREF")) {
      at.next()
      return yield* href(at, ids, yield* at.take("STR"), where)
    }
    if (at.is("STR")) return yield* href(at, ids, at.next().text, where)
    if (at.is("CALLBACKNAME")) {
      at.next()
      if (at.is("CALLBACKARGS")) at.next()
    } else {
      yield* at.run(ALPHANUM, "'NODE_STRING'")
    }
    return { is: "click", ids, call: true, href: undefined, target: undefined, tooltip: yield* tooltip(at), at: where }
  })

/** A line, inside the subgraph `inside` if there is one, which takes the names it gives. */
const statement = (reading: Reading, inside: Frame | undefined): Result.Result<void, Grammar.Failure> =>
  Result.gen(function*() {
    const { at, say, placed, mode } = reading
    const where = placed(at.now().at)
    const name = at.now().name
    const way = Record.get(DIRECTIONS, name)
    if (Option.isSome(way)) {
      at.next()
      if (inside !== undefined) inside.direction = way.value
      return
    }
    switch (name) {
      case "STYLE":
      case "CLASSDEF":
      case "CLASS": {
        at.next()
        yield* at.take("SPACE")
        const ids = yield* id(at)
        yield* at.take("SPACE")
        if (name === "STYLE") yield* say({ is: "style", id: ids, styles: yield* styles(at), at: where })
        else if (name === "CLASSDEF") yield* say({ is: "classDef", ids, styles: yield* styles(at), at: where })
        else yield* say({ is: "class", ids, name: yield* id(at) })
        yield* separator(at, mode)
        return
      }
      case "LINKSTYLE":
        yield* say(yield* linkStyle(at, where))
        yield* separator(at, mode)
        return
      case "CLICK":
        yield* say(yield* click(at, where))
        yield* separator(at, mode)
        return
      case "connector": {
        const frame = yield* agentHeader(reading, false)
        const named = frame.named ?? ""
        yield* say({ is: "connector", id: named, title: frame.title })
        if (frame.data !== undefined && named !== "") yield* say({ is: "data", id: named, data: frame.data.text, at: frame.data.at })
        if (named !== "") inside?.names.push(named)
        return
      }
      // An accessible title or description is one of the names a subgraph around it lists, as Pele keeps them.
      case "acc_title": {
        at.next()
        const title = (yield* at.take("acc_title_value")).trim()
        yield* say({ is: "accTitle", text: title })
        inside?.names.push(title)
        return
      }
      case "acc_descr": {
        at.next()
        const description = (yield* at.take("acc_descr_value")).trim()
        inside?.names.push(description)
        return
      }
      case "acc_descr_multiline_value": {
        const description = at.next().text.trim()
        inside?.names.push(description)
        return
      }
      default: {
        if (!at.is(...ID)) return yield* at.unexpected(mode === "agentflow" ? AGENTFLOW_STARTS : STARTS)
        const named = yield* chain(reading)
        inside?.names.push(...named)
        yield* separator(at, mode)
      }
    }
  })

/** A subgraph's first line. A name with a blank in it is its title alone, unless a title follows it in brackets. */
const header = (at: Jison.Cursor): Result.Result<Frame, Grammar.Failure> =>
  Result.gen(function*() {
    at.next()
    if (at.is("NEWLINE", "SEMI", "EOF")) {
      at.next()
      return { named: undefined, title: undefined, names: [], direction: undefined }
    }
    yield* expect(at, "SPACE", "SEMI", "NEWLINE", "EOF")
    const name = yield* words(at, NO_TAGS, "'NODE_STRING', 'STR', 'MD_STR'")
    let frame: Frame = { named: /\s/.test(name.text) ? undefined : name.text, title: name, names: [], direction: undefined }
    if (at.is("SQS")) {
      at.next()
      frame = { ...frame, named: name.text.trim(), title: yield* text(at) }
      yield* close(at, "SQE")
    }
    if (!at.is("SEMI", "NEWLINE", "EOF")) return yield* at.unexpected("'SEMI', 'NEWLINE', 'EOF', 'SQS'")
    at.next()
    return frame
  })

/** An agentflow `flow` or `connector` header: id, optional bracketed title, optional `@{ ... }` metadata. */
const agentHeader = ({ at, placed }: Reading, bare: boolean): Result.Result<Frame, Grammar.Failure> =>
  Result.gen(function*() {
    at.next()
    if (bare && at.is("NEWLINE", "SEMI", "EOF", "COMMENT")) {
      at.next()
      return { named: undefined, title: undefined, names: [], direction: undefined }
    }
    yield* expect(at, "SPACE", "COMMENT", "SEMI", "NEWLINE", "EOF")
    const name = yield* words(at, AGENTFLOW_NO_TAGS, "'NODE_STRING', 'STR', 'MD_STR'")
    let title: Words = { text: "", type: "text" }
    if (at.is("SQS")) {
      at.next()
      title = yield* text(at)
      yield* close(at, "SQE")
    }
    let meta: Readonly<{ text: string; at: Grammar.Place }> | undefined
    if (at.is("SHAPE_DATA")) {
      const where = placed(at.now().at)
      meta = { text: yield* at.run(["SHAPE_DATA"]), at: where }
    }
    if (!at.is("SEMI", "NEWLINE", "EOF", "COMMENT")) return yield* at.unexpected("'COMMENT', 'SEMI', 'NEWLINE', 'EOF', 'SHAPE_DATA'")
    at.next()
    return { named: name.text.trim(), title, ...(meta === undefined ? {} : { data: meta }), names: [], direction: undefined }
  })

/** The lines after the first, a subgraph said at its `end`. Subgraphs nest without recursion, however deep. */
const lines = (reading: Reading): Result.Result<void, Grammar.Failure> =>
  Result.gen(function*() {
    const { at, say, mode } = reading
    const open: Array<Frame> = []
    let ended = 0
    while (!at.is(Jison.END)) {
      const inside = open.at(-1)
      if (at.is("end")) {
        if (inside === undefined) return yield* at.unexpected(mode === "agentflow" ? AGENTFLOW_STARTS : STARTS)
        at.next()
        open.pop()
        if (inside.global === true) {
          yield* say({ is: "global", names: inside.names })
          continue
        }
        // A subgraph with no id of its own is named by how many have ended before it.
        const named = inside.named ?? `subGraph${ended}`
        ended += 1
        yield* say({ is: "subgraph", id: named, title: inside.title, names: inside.names, direction: inside.direction })
        if (inside.data !== undefined) yield* say({ is: "data", id: named, data: inside.data.text, at: inside.data.at })
        open.at(-1)?.names.push(named)
      } else if (at.is("SEMI", "NEWLINE", "SPACE", "EOF", "COMMENT")) {
        at.next()
      } else if (mode === "flowchart" && at.is("subgraph")) {
        open.push(yield* header(at))
      } else if (mode === "agentflow" && at.is("flow")) {
        open.push(yield* agentHeader(reading, true))
      } else if (mode === "agentflow" && at.is("global")) {
        at.next()
        yield* separator(at, mode)
        open.push({ global: true, named: undefined, title: undefined, names: [], direction: undefined })
      } else {
        yield* statement(reading, inside)
      }
    }
    if (open.length > 0) return yield* at.unexpected("'end'")
  })

const AGENTFLOW_BRACE_TRAIL = /}[^\S\n]*\n/g

/**
 * A text's statements, each handed to `say` as it is read. A text the grammar doesn't allow fails as Pele's
 * parser fails on it, at the place `place` gives, and one `say` refuses fails there.
 */
export const parse = (
  source: string,
  place: (at: number) => Grammar.Place,
  say: Say,
  options: Readonly<{ mode?: Mode }> = {}
): Result.Result<void, Grammar.Failure> => {
  const mode: Mode = options.mode ?? "flowchart"
  const braceTrail = mode === "agentflow" ? AGENTFLOW_BRACE_TRAIL : BRACE_TRAIL
  const trimmed = [Array.map(Array.fromIterable(source.matchAll(braceTrail)), (match): Edit => [match.index, match.index + match[0].length, 2])]
  const placed = (at: number): Grammar.Place => place(inputOffset(trimmed, at))
  const lex = mode === "agentflow" ? lexAgentflow : lexFlowchart
  const at = Jison.cursor(lex(source.replace(braceTrail, "}\n")), placed)
  const reading: Reading = { at, say, placed, mode }
  return Result.gen(function*() {
    while (at.is("SPACE", "NEWLINE") || (mode === "agentflow" && at.is("COMMENT"))) at.next()
    yield* mode === "agentflow" ? expect(at, "GRAPH", "SPACE", "NEWLINE", "COMMENT") : expect(at, "GRAPH", "SPACE", "NEWLINE")
    if (at.is("NODIR")) {
      at.next()
      yield* say({ is: "direction", way: "TB" })
    } else {
      const way = (yield* expect(at, "DIR", "NODIR")).trim()
      if (at.is("SPACE")) {
        blanks(at)
        if (!at.is("NEWLINE")) return yield* at.unexpected("'NEWLINE', 'SPACE'")
      } else if (!(at.is("SEMI", "NEWLINE") || (mode === "agentflow" && at.is("COMMENT")))) {
        return yield* at.unexpected(mode === "agentflow" ? "'COMMENT', 'SEMI', 'NEWLINE', 'SPACE'" : "'SEMI', 'NEWLINE', 'SPACE'")
      }
      at.next()
      yield* say({ is: "direction", way: WAYS[way] ?? way })
    }
    yield* lines(reading)
  })
}
