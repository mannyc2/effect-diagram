/**
 * Railroad, part 4 of 4: the Mermaid grammar and codec in four notations (`railroad-beta`, `railroad-ebnf-beta`,
 * `railroad-abnf-beta`, `railroad-peg-beta`). Zero-throw recursive-descent parser via `cx.fail`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/railroad/ebnf.ts, abnf.ts, peg.ts, ir.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as K from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Railroad } from "./index.ts"
import { Node, NOTATION, type Railroad as Model } from "./model.ts"

type Notation = NonNullable<Model["notation"]>
interface Told {
  readonly keyword: string
  /** What stands between a rule's name and its definition. */
  readonly is: ReadonlyArray<string>
  /** What a part of a definition starts with, and what may stand before it. */
  readonly atoms: ReadonlyArray<string>
  readonly before?: ReadonlyArray<string>
  readonly bar: string
  /** The tokens, each named in `kinds` by its group or else by its text; `skip` is no token. */
  readonly tokens: RegExp
  readonly kinds: ReadonlyArray<string>
}
// dprint-ignore: a table
const NOTATIONS: Record<Notation, Told> = {
  railroad: {
    keyword: "railroad-beta", is: ["="], atoms: [], bar: "",
    tokens: /(\s+|%%[^\n]*|\/\*[^]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|([A-Za-z_][\w-]*)|[=;(),]|([^])/g,
    kinds: ["skip", "str", "id", "bad"]
  },
  ebnf: {
    keyword: "railroad-ebnf-beta", is: ["=", "::="], atoms: ["str", "id", "special", "(", "[", "{"], bar: "|",
    tokens: /(\s+|%%[^\n]*|\(\*[^]*?\*\)|\/\*[^]*?\*\/)|(\?(?=[^?;]*[^?\s;][^?;]*\?)[^?;]*\?)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|([A-Za-z_][\w-]*)|::=|[=;|,()[\]{}?*+-]|([^])/g,
    kinds: ["skip", "special", "str", "id", "bad"]
  },
  abnf: {
    keyword: "railroad-abnf-beta", is: ["="], atoms: ["str", "num", "id", "(", "["], before: ["rep"], bar: "/",
    tokens: /(\s+|%%[^\n]*|;[ \t]*[^\s][^\n]*)|("[^"\n]*")|(%[xXdDbB][0-9A-Fa-f]+(?:-[0-9A-Fa-f]+|(?:\.[0-9A-Fa-f]+)+)?)|(\d*\*\d*|\d+)|([A-Za-z][A-Za-z0-9-]*)|[=/()[\];]|([^])/g,
    kinds: ["skip", "str", "num", "rep", "id", "bad"]
  },
  peg: {
    keyword: "railroad-peg-beta", is: ["<-"], atoms: ["str", "id", ".", "("], before: ["&", "!"], bar: "/",
    tokens: /(\s+|%%[^\n]*|#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|([A-Za-z_][\w-]*)|<-|[;/&!?*+().]|([^])/g,
    kinds: ["skip", "str", "id", "bad"]
  }
}
const all: ReadonlyArray<Notation> = ["railroad", "ebnf", "abnf", "peg"]
const notationWhere = (is: (n: Notation) => boolean): Notation =>
  Option.getOrElse(Array.findFirst(all, is), (): Notation => NOTATION)
const notationOf = (keyword: string) => notationWhere((n) => NOTATIONS[n].keyword === String.toLowerCase(keyword))
const notationIn = (model: F.Fields) => notationWhere((n) => n === model["notation"])

interface Tok {
  readonly k: string
  readonly v: string
  readonly at: number
}
const scan = (text: string, notation: Notation): ReadonlyArray<Tok> => {
  const { kinds, tokens } = NOTATIONS[notation]
  return Array.flatMap([...String.matchAll(text, tokens)], (m) => {
    const k = Option.getOrElse(Array.findFirst(kinds, (_, i) => m[i + 1] !== undefined), () => m[0])
    return k === "skip" ? [] : [{ k, v: m[0], at: m.index ?? 0 }]
  })
}

const ESCAPES: Readonly<Record<string, string>> = { n: "\n", r: "\r", t: "\t" }
const unescape = (q: string) => K.unescape(String.slice(q, 1, -1), ESCAPES, true)

const one = (nodes: ReadonlyArray<Node>, many: Node): Node => (nodes.length === 1 ? nodes[0] ?? many : many)
const seq = (elements: ReadonlyArray<Node>) => one(elements, { type: "sequence", elements })
const choice = (alternatives: ReadonlyArray<Node>) => one(alternatives, { type: "choice", alternatives })
const optional = (element: Node): Node => ({ type: "optional", element })
const times = (element: Node, min: number, max?: number): Node => ({
  type: "repetition",
  element,
  min,
  ...(max === undefined ? {} : { max })
})
const suffixed = (n: Node, op: string): Node => (op === "?" ? optional(n) : times(n, op === "+" ? 1 : 0))
/** A node repeated as `rep` counts: `n` exactly n times, `a*b` from a to b times (no a: 0; no b: no limit). */
const counted = (n: Node, rep: string): Node => {
  const [least, most = least] = String.split(rep, "*")
  const min = Number(least)
  const max = most === "" ? undefined : Number(most)
  return min === 0 && max === 1 ? optional(n) : times(n, min, max)
}

/** The tokens of a rule. The first that is not what was expected is the rule's problem, and there are no more after it. */
const cursor = (toks: ReadonlyArray<Tok>, cx: F.Reading) => {
  let i = 0
  let failed = false
  const fail = (message: string): void => {
    if (!failed) cx.fail(message)
    failed = true
  }
  const is = (kinds: ReadonlyArray<string>) => !failed && kinds.includes(toks[i]?.k ?? "")
  return {
    is,
    fail,
    failed: () => failed,
    done: () => i >= toks.length,
    /** The token here when it is one of `kinds`. */
    eat: (...kinds: ReadonlyArray<string>): string | undefined => (is(kinds) ? toks[i++]?.v : undefined),
    take: (...kinds: ReadonlyArray<string>): string => {
      if (is(kinds)) return toks[i++]?.v ?? ""
      fail(`expected ${Array.join(kinds, " or ")}, found ${toks[i]?.v ?? "the end"}`)
      return ""
    }
  }
}
type Cursor = ReturnType<typeof cursor>

const CLOSE: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}" }
const shown = (n: Node) =>
  n.type === "terminal" ? `"${n.value}"` : n.type === "nonterminal" ? n.name : n.type === "special" ? n.text : "(...)"

/** A definition in EBNF, ABNF or PEG: each has signs the others have no token for. */
const definition = (c: Cursor, notation: Notation): Node => {
  const { atoms, bar, before = [] } = NOTATIONS[notation]
  const atom = (): Node => {
    const k = c.take(...atoms)
    // By the table's own keys: a rule may be named `constructor`.
    const close = Option.getOrUndefined(Record.get(CLOSE, k))
    if (close !== undefined) {
      const inner = alternatives()
      c.take(close)
      return k === "[" ? optional(inner) : k === "{" ? times(inner, 0) : inner
    }
    if (/^["']/.test(k)) return { type: "terminal", value: notation === "abnf" ? String.slice(k, 1, -1) : unescape(k) }
    if (String.startsWith(k, "%")) return { type: "terminal", value: k }
    if (k === ".") return { type: "special", text: k }
    return String.startsWith(k, "?")
      ? { type: "special", text: String.trim(String.slice(k, 1, -1)) }
      : { type: "nonterminal", name: k }
  }
  const item = (): Node => {
    const op = c.eat(...before)
    let n = atom()
    if (c.eat("-")) n = seq([n, { type: "terminal", value: "-" }, atom()])
    for (
      let end = c.eat("?", "*", "+");
      end !== undefined;
      end = notation === "peg" ? undefined : c.eat("?", "*", "+")
    ) {
      n = suffixed(n, end)
    }
    c.eat(",")
    return op === undefined ? n : notation === "abnf" ? counted(n, op) : { type: "special", text: op + shown(n) }
  }
  const alternatives = (): Node => {
    const alts: Array<Node> = []
    do {
      const items: Array<Node> = []
      while (c.is([...before, ...atoms])) items.push(item())
      alts.push(seq(items))
    } while (c.eat(bar))
    return choice(alts)
  }
  return alternatives()
}

/** A definition as calls, `sequence(terminal("a"), nonterminal("b"))`. */
const call = (c: Cursor): Node => {
  const f = c.take("id")
  c.take("(")
  const text = f === "terminal" || f === "nonterminal" || f === "special" ? unescape(c.take("str")) : ""
  const args: Array<Node> = []
  if (f === "terminal") args.push({ type: f, value: text })
  else if (f === "nonterminal") args.push({ type: f, name: text })
  else if (f === "special") args.push({ type: f, text })
  else {
    do {
      if (!c.failed()) args.push(call(c))
    } while (c.eat(","))
  }
  c.take(")")
  if (f === "choice") return choice(args)
  const n = seq(args)
  if (/^(?:terminal|nonterminal|special|sequence)$/.test(f)) return n
  if (args.length > 1 || !/^(?:optional|zeroOrMore|oneOrMore)$/.test(f)) {
    c.fail(`${f}(...) is not one of Mermaid's railroad constructors`)
  }
  return suffixed(n, f === "optional" ? "?" : f === "oneOrMore" ? "+" : "*")
}

const lines = (text: string): Array<F.Line> => {
  const raw = String.split(text, /\r?\n/)
  const out: Array<F.Line> = []
  let i = 0
  for (; i < raw.length; i++) {
    const start = i
    const t = String.trim(raw[i] ?? "")
    if (t === "" || String.startsWith(t, "%%")) continue
    if (out.length > 0 && !/^(?:title(?:\s|$)|accTitle\s*:|accDescr\s*[:{])/.test(t)) break
    let s = raw[i] ?? ""
    while (/^\s*accDescr\s*\{[^}]*$/.test(s) && i + 1 < raw.length) s += "\n" + raw[++i]
    out.push({ line: start + 1, endLine: i + 1, text: s })
  }
  const rest = Array.join(raw.slice(i), "\n")
  let line = i + 1
  let counted = 0
  /** The line a place is on, which is past the one asked for before. */
  const lineAt = (at: number) => {
    line += String.split(String.slice(rest, counted, at), "\n").length - 1
    counted = at
    return line
  }
  let from: number | undefined
  for (const tok of scan(rest, notationOf(String.trim(out[0]?.text ?? "")))) {
    from ??= tok.at
    if (tok.k !== ";") continue
    out.push({ line: lineAt(from), endLine: lineAt(tok.at), text: String.slice(rest, from, tok.at + 1) })
    from = undefined
  }
  if (from !== undefined) out.push({ line: lineAt(from), endLine: lineAt(rest.length), text: String.slice(rest, from) })
  return out
}

/** A node as calls. */
const writeCall = (n: Node): string => {
  const quoted = (text: string) => `${n.type}(${K.escapeQuote(text)})`
  const of = (name: string, ...nodes: ReadonlyArray<Node>) =>
    `${name}(${Array.join(Array.map(nodes, writeCall), ", ")})`
  if (n.type === "terminal") return quoted(n.value)
  if (n.type === "nonterminal") return quoted(n.name)
  if (n.type === "special") return quoted(n.text)
  if (n.type === "sequence") return of(n.type, ...n.elements)
  if (n.type === "choice") return of(n.type, ...n.alternatives)
  if (n.type === "optional") return of(n.type, n.element)
  if (n.min === 1 && n.max === 1) return writeCall(n.element)
  return of(n.min === 0 ? "zeroOrMore" : "oneOrMore", n.element)
}

const PREDICATE = /^\.$|^[!&](?:"(?:[^"\\]|\\.)*"|[A-Za-z_][\w-]*)$/
const NUMVAL = /^%[xXdDbB][0-9A-Fa-f]+(?:-[0-9A-Fa-f]+|(?:\.[0-9A-Fa-f]+)+)?$/
/** A node in EBNF, ABNF or PEG. `level`: 1 in a choice, 2 in a sequence, 3 before a suffix or after a count. */
const writeIn = (notation: Notation) => {
  const quoted = (s: string) => notation === "abnf" ? `"${String.replace(s, /["\n]/g, "")}"` : K.escapeQuote(s)
  const list = (items: ReadonlyArray<Node>, sep: string, level: number, at: number): string => {
    if (items.length === 1 && items[0] !== undefined) return write(items[0], level)
    const said = Array.join(Array.map(items, (e) => write(e, at)), sep)
    return level >= at ? `( ${said} )` : said
  }
  const special = (text: string, level: number): string => {
    if (notation === "ebnf") return `? ${text} ?`
    if (notation === "abnf") return quoted(`<${text}>`)
    return !PREDICATE.test(text) ? quoted(text) : level === 3 ? `(${text})` : text
  }
  const write = (n: Node, level = 0): string => {
    if (n.type === "terminal") return notation === "abnf" && NUMVAL.test(n.value) ? n.value : quoted(n.value)
    if (n.type === "nonterminal") return n.name
    if (n.type === "special") return special(n.text, level)
    if (n.type === "sequence") return list(n.elements, " ", level, 2)
    if (n.type === "choice") return list(n.alternatives, ` ${NOTATIONS[notation].bar} `, level, 1)
    if (n.type === "optional") return notation === "peg" ? `${write(n.element, 3)}?` : `[ ${write(n.element)} ]`
    const { element, max, min } = n
    if (notation === "abnf") return `${min === max ? min : `${min || ""}*${max ?? ""}`}${write(element, 3)}`
    if (min === 1 && max === 1) return write(element, level)
    return notation === "ebnf" && min === 0
      ? `{ ${write(element)} }`
      : `${write(element, 3)}${min === 0 ? "*" : "+"}`
  }
  return write
}

const header: F.Piece = {
  re: "(railroad-(?:(?:ebnf|abnf|peg)-)?beta)",
  read: (model, [word = ""]) => void (model["notation"] = notationOf(word)),
  write: (model) => NOTATIONS[notationIn(model)].keyword
}

/** `title`, `accTitle` and `accDescr` lines, before the first rule: after it, those are names of rules. */
const meta: F.Statement = /*#__PURE__*/ (() => ({
  ...K.meta("line"),
  line: { re: "(?:title(?:\\s+(.*))?|accTitle\\s*:\\s*(.*)|accDescr\\s*(?::\\s*(.*)|\\{([^}]*)\\}))" },
  read: ([title, acc, said, block], cx) => {
    const { model } = cx
    if (cx.parts("rules").length > 0) return false
    const text = String.trim(said ?? block ?? title ?? acc ?? "")
    if ((said ?? block) !== undefined) model["description"] = text
    else if (!/^(["']).*\1$/s.test(text)) model["title"] = text
    else model["title"] = notationIn(model) === "abnf" ? String.slice(text, 1, -1) : unescape(text)
  }
}))()

const isNode = /*#__PURE__*/ Schema.is(Node)
const rule: F.Statement = {
  line: { re: "(.+)" },
  read: ([text = ""], cx) => {
    const notation = notationIn(cx.model)
    const c = cursor(scan(text, notation), cx)
    const name = c.take("id")
    c.take(...NOTATIONS[notation].is)
    const made = notation === "railroad" ? call(c) : definition(c, notation)
    c.take(";")
    if (c.failed()) return
    if (!c.done()) return cx.fail(`expected the end of the rule ${name}`)
    cx.add("rules", { id: F.unique(name, (id) => cx.find("rules", id) !== undefined, "_"), name, definition: made })
  },
  write: ({ line, model }) => {
    const notation = notationIn(model)
    const format = notation === "railroad" ? writeCall : writeIn(notation)
    for (const { definition, name } of F.partsOf(model, "rules")) {
      if (isNode(definition)) line(`${F.str(name)} ${NOTATIONS[notation].is[0]} ${format(definition)} ;`)
    }
  }
}

export const grammar: K.Form = /*#__PURE__*/ (() => ({
  keyword: "railroad-ebnf-beta",
  aliases: ["railroad-beta", "railroad-abnf-beta", "railroad-peg-beta"],
  ignoreCase: true,
  header,
  expects: "a rule such as digit = \"0\" | \"1\" ;",
  lines,
  titled: true,
  whole: /^/,
  statements: [meta, rule]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Railroad, grammar)
