/**
 * Railroad, part 4 of 4: the Mermaid grammar and codec in four notations (`railroad-beta`, `railroad-ebnf-beta`,
 * `railroad-abnf-beta`, `railroad-peg-beta`). Zero-throw recursive-descent parser via `cx.fail`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/railroad/ebnf.ts, abnf.ts, peg.ts, ir.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as K from "@effect-diagram/core/kit/MermaidForm"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as F from "@effect-diagram/grammar/Form"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Railroad } from "./index.ts"
import { Node, NOTATION, type Railroad as Model } from "./model.ts"

type Notation = NonNullable<Model["notation"]>
interface Tok {
  readonly k: string
  readonly v: string
  readonly at: number
}

// dprint-ignore: tables
const KEYWORDS: Record<Notation, string> = {
  railroad: "railroad-beta", ebnf: "railroad-ebnf-beta", abnf: "railroad-abnf-beta", peg: "railroad-peg-beta"
}
type Specs = ReadonlyArray<readonly [string, RegExp]>
const ws = (): Specs => [["", /\s+/y], ["", /%%[^\n]*/y]]
const str = () => /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/y
const id = () => /[A-Za-z_][\w-]*/y
const block = () => /\/\*[\s\S]*?\*\//y
/**
 * Each notation's tokens, in order; "" is skipped, "=" names the token by its text. Made for each text scanned: an
 * expression keeps its place in the text (`lastIndex`).
 */
// dprint-ignore: tables
const SPECS: Record<Notation, () => Specs> = {
  railroad: () => [...ws(), ["", block()], ["str", str()], ["id", id()], ["=", /[=;(),]/y]],
  ebnf: () => [
    ...ws(), ["", /\(\*[\s\S]*?\*\)/y], ["", block()],
    ["special", /\?(?=[^?;]*[^?\s;][^?;]*\?)[^?;]*\?/y], ["str", str()], ["id", id()], ["=", /::=|[=;|,()[\]{}?*+-]/y]
  ],
  abnf: () => [
    ...ws(), ["", /;[ \t]*[^\s][^\n]*/y], ["str", /"[^"\n]*"/y],
    ["num", /%[xXdDbB][0-9A-Fa-f]+(?:-[0-9A-Fa-f]+|(?:\.[0-9A-Fa-f]+)+)?/y],
    ["rep", /\d*\*\d*|\d+/y], ["id", /[A-Za-z][A-Za-z0-9-]*/y], ["=", /[=/()[\];]/y]
  ],
  peg: () => [...ws(), ["", /#[^\n]*/y], ["str", str()], ["id", id()], ["=", /<-|[;/&!?*+().]/y]]
}

const scan = (src: string, notation: Notation): Array<Tok> => {
  const specs = SPECS[notation]()
  const out: Array<Tok> = []
  for (let at = 0; at < src.length;) {
    let hit: Tok = { k: "bad", v: src[at] ?? "", at }
    for (const [k, re] of specs) {
      re.lastIndex = at
      const m = re.exec(src)
      if (m === null || m[0] === "") continue
      hit = { k: k === "=" ? m[0] : k, v: m[0], at }
      break
    }
    if (hit.k !== "") out.push(hit)
    at += hit.v.length
  }
  return out
}

const ESCAPES: Readonly<Record<string, string>> = { n: "\n", r: "\r", t: "\t" }
const unescape = (q: string) => R.unescape(String.slice(q, 1, -1), ESCAPES, true)

const seq = (elements: ReadonlyArray<Node>): Node =>
  elements.length === 1 && elements[0] !== undefined ? elements[0] : { type: "sequence", elements }
const choice = (alternatives: ReadonlyArray<Node>): Node =>
  alternatives.length === 1 && alternatives[0] !== undefined ? alternatives[0] : { type: "choice", alternatives }
const optional = (element: Node): Node => ({ type: "optional", element })
const times = (element: Node, min: number, max?: number): Node =>
  max === undefined ? { type: "repetition", element, min } : { type: "repetition", element, min, max }
const suffixed = (n: Node, op: string): Node => (op === "?" ? optional(n) : times(n, op === "+" ? 1 : 0))

const cursor = (toks: ReadonlyArray<Tok>, cx: F.Reading) => {
  let i = 0
  let bad = false
  const fail = (message: string): undefined => {
    if (!bad) cx.fail(message)
    bad = true
    return undefined
  }
  const is = (...ks: Array<string>) => !bad && ks.includes(toks[i]?.k ?? "")
  const take = (...ks: Array<string>): string | undefined => {
    if (bad) return undefined
    if (ks.length > 0 && !is(...ks)) return fail(`expected ${Array.join(ks, " or ")}, found ${toks[i]?.v ?? "the end"}`)
    return toks[i++]?.v ?? ""
  }
  return { is, take, fail, failed: () => bad, done: () => i >= toks.length }
}
type Cursor = ReturnType<typeof cursor>

const alternation = (c: Cursor, bar: string, starts: Array<string>, item: () => Node | undefined): Node | undefined => {
  const alts: Array<Node> = []
  do {
    const items: Array<Node> = []
    while (c.is(...starts)) {
      const next = item()
      if (next === undefined) return undefined
      items.push(next)
    }
    alts.push(seq(items))
  } while (c.is(bar) && c.take() !== undefined)
  return c.failed() ? undefined : choice(alts)
}

const ebnf = (c: Cursor): Node | undefined => {
  const starts = ["str", "id", "special", "(", "[", "{"]
  const primary = (): Node | undefined => {
    const k = c.take(...starts)
    if (k === undefined) return undefined
    if (String.startsWith(k, "\"") || String.startsWith(k, "'")) return { type: "terminal", value: unescape(k) }
    if (String.startsWith(k, "?")) return { type: "special", text: String.trim(String.slice(k, 1, -1)) }
    if (!String.includes("([{", k)) return { type: "nonterminal", name: k }
    const inner = def()
    if (inner === undefined || c.take(k === "(" ? ")" : k === "[" ? "]" : "}") === undefined) return undefined
    return k === "[" ? optional(inner) : k === "{" ? times(inner, 0) : inner
  }
  const term = (): Node | undefined => {
    let n = primary()
    if (n === undefined) return undefined
    if (c.is("-") && c.take() !== undefined) {
      const rhs = primary()
      if (rhs === undefined) return undefined
      n = seq([n, { type: "terminal", value: "-" }, rhs])
    }
    while (c.is("?", "*", "+")) n = suffixed(n, c.take() ?? "?")
    if (c.is(",")) c.take()
    return n
  }
  const def = (): Node | undefined => alternation(c, "|", starts, term)
  return def()
}

/** A node repeated as `rep` counts: `n` exactly n times, `a*b` from a to b times (no a: 0; no b: no limit). */
const counted = (n: Node, rep: string | undefined): Node => {
  if (rep === undefined) return n
  const [min, max] = Option.match(String.indexOf(rep, "*"), {
    onNone: (): readonly [number, number | undefined] => [Number.parseInt(rep, 10), Number.parseInt(rep, 10)],
    onSome: (star): readonly [number, number | undefined] => [
      star === 0 ? 0 : Number.parseInt(rep, 10),
      star < rep.length - 1 ? Number.parseInt(String.slice(rep, star + 1), 10) : undefined
    ]
  })
  return min === 0 && max === 1 ? optional(n) : times(n, min, max)
}

const abnf = (c: Cursor): Node | undefined => {
  const starts = ["rep", "str", "num", "id", "(", "["]
  const element = (): Node | undefined => {
    const rep = c.is("rep") ? c.take() : undefined
    const k = c.take("str", "num", "id", "(", "[")
    if (k === undefined) return undefined
    if (k !== "(" && k !== "[") {
      return counted(
        String.startsWith(k, "\"") || String.startsWith(k, "%")
          ? { type: "terminal", value: String.startsWith(k, "\"") ? String.slice(k, 1, -1) : k }
          : { type: "nonterminal", name: k },
        rep
      )
    }
    const inner = alternation(c, "/", starts, element)
    if (inner === undefined || c.take(k === "(" ? ")" : "]") === undefined) return undefined
    return counted(k === "[" ? optional(inner) : inner, rep)
  }
  return alternation(c, "/", starts, element)
}

const shown = (n: Node) =>
  n.type === "terminal" ? `"${n.value}"` : n.type === "nonterminal" ? n.name : n.type === "special" ? n.text : "(...)"

const peg = (c: Cursor): Node | undefined => {
  const starts = ["&", "!", "str", "id", ".", "("]
  const prefix = (): Node | undefined => {
    const op = c.is("&", "!") ? c.take() : undefined
    const k = c.take("str", "id", ".", "(")
    if (k === undefined) return undefined
    let n: Node | undefined = k === "."
      ? { type: "special", text: "." }
      : k === "("
      ? def()
      : String.startsWith(k, "\"") || String.startsWith(k, "'")
      ? { type: "terminal", value: unescape(k) }
      : { type: "nonterminal", name: k }
    if (n === undefined || (k === "(" && c.take(")") === undefined)) return undefined
    if (c.is("?", "*", "+")) n = suffixed(n, c.take() ?? "?")
    return op === undefined ? n : { type: "special", text: op + shown(n) }
  }
  const def = (): Node | undefined => alternation(c, "/", starts, prefix)
  return def()
}

const leafCtor = (f: "terminal" | "nonterminal" | "special", c: Cursor): Node | undefined => {
  const raw = c.take("str")
  if (raw === undefined || c.take(")") === undefined) return undefined
  const s = unescape(raw)
  return f === "terminal" ? { type: f, value: s } : f === "nonterminal" ? { type: f, name: s } : { type: f, text: s }
}

const constructors = (c: Cursor): Node | undefined => {
  const call = (): Node | undefined => {
    const f = c.take("id")
    if (f === undefined || c.take("(") === undefined) return undefined
    if (f === "terminal" || f === "nonterminal" || f === "special") return leafCtor(f, c)
    const first = call()
    if (first === undefined) return undefined
    const args = [first]
    while (c.is(",") && c.take() !== undefined) {
      const next = call()
      if (next === undefined) return undefined
      args.push(next)
    }
    if (c.take(")") === undefined) return undefined
    if (f === "sequence") return seq(args)
    if (f === "choice") return choice(args)
    if (args.length > 1 || !["optional", "zeroOrMore", "oneOrMore"].includes(f)) {
      return c.fail(`${f}(...) is not one of Mermaid's railroad constructors`)
    }
    return f === "optional" ? optional(first) : times(first, f === "oneOrMore" ? 1 : 0)
  }
  return call()
}

const PARSE: Record<Notation, (c: Cursor) => Node | undefined> = { railroad: constructors, ebnf, abnf, peg }
const NOTATIONS: ReadonlyArray<Notation> = ["railroad", "ebnf", "abnf", "peg"]
const notationOf = (keyword: string): Notation => {
  const word = String.toLowerCase(keyword)
  return Option.getOrElse(Array.findFirst(NOTATIONS, (n) => KEYWORDS[n] === word), (): Notation => NOTATION)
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
    if (/^\s*accDescr\s*\{/.test(s)) { while (!String.includes(s, "}") && i + 1 < raw.length) s += "\n" + raw[++i] }
    out.push({ line: start + 1, endLine: i + 1, text: s })
  }
  const rest = Array.join(raw.slice(i), "\n")
  const lineAt = (at: number) => i + String.split(String.slice(rest, 0, at), "\n").length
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

const PREDICATE = /^[!&](?:"(?:[^"\\]|\\.)*"|[A-Za-z_][\w-]*)$/
const NUMVAL = /^%[xXdDbB][0-9A-Fa-f]+(?:-[0-9A-Fa-f]+|(?:\.[0-9A-Fa-f]+)+)?$/
const count = (min: number, max: number | undefined) =>
  max === undefined ? `${min === 0 ? "" : min}*` : min === max ? `${min}` : `${min === 0 ? "" : min}*${max}`

const formatDef = (notation: Notation) => {
  const bar = notation === "ebnf" ? " | " : " / "
  const group = (s: string, level: number, at: number) => (level >= at ? `( ${s} )` : s)
  const writeTerminal = (value: string) => {
    if (notation !== "abnf") {
      return notation === "railroad"
        ? `terminal(${R.escapeQuote(value)})`
        : R.escapeQuote(value)
    }
    return NUMVAL.test(value) ? value : `"${String.replace(value, /["\n]/g, "")}"`
  }
  const writeSpecial = (text: string, level: number) => {
    if (notation === "railroad") return `special(${R.escapeQuote(text)})`
    if (notation === "ebnf") return `? ${text} ?`
    if (notation === "peg" && (text === "." || PREDICATE.test(text))) return level === 3 ? `(${text})` : text
    return notation === "abnf" ? `"<${String.replace(text, /["\n]/g, "")}>"` : R.escapeQuote(text)
  }
  const writeList = (items: ReadonlyArray<Node>, level: number, at: number, name: string, sep: string) =>
    notation === "railroad"
      ? `${name}(${Array.join(Array.map(items, (e) => write(e, 0)), ", ")})`
      : items.length === 1 && items[0] !== undefined
      ? write(items[0], level)
      : group(Array.join(Array.map(items, (e) => write(e, at)), sep), level, at)
  const writeRep = (element: Node, min: number, max: number | undefined, level: number) => {
    if (notation === "abnf") return `${count(min, max)}${write(element, 3)}`
    if (min === 1 && max === 1) return write(element, level)
    if (notation === "railroad") return `${min === 0 ? "zeroOrMore" : "oneOrMore"}(${write(element, 0)})`
    if (notation === "ebnf" && min === 0) return `{ ${write(element, 0)} }`
    return `${write(element, 3)}${min === 0 ? "*" : "+"}`
  }
  const write = (n: Node, level: number): string => {
    if (n.type === "terminal") return writeTerminal(n.value)
    if (n.type === "nonterminal") return notation === "railroad" ? `nonterminal(${R.escapeQuote(n.name)})` : n.name
    if (n.type === "special") return writeSpecial(n.text, level)
    if (n.type === "sequence") return writeList(n.elements, level, 2, "sequence", " ")
    if (n.type === "choice") return writeList(n.alternatives, level, 1, "choice", bar)
    if (n.type === "repetition") return writeRep(n.element, n.min, n.max, level)
    return notation === "railroad"
      ? `optional(${write(n.element, 0)})`
      : notation === "peg"
      ? `${write(n.element, 3)}?`
      : `[ ${write(n.element, 0)} ]`
  }
  return (n: Node) => write(n, 0)
}

const notationIn = (model: F.Fields) =>
  Option.getOrElse(Array.findFirst(NOTATIONS, (n) => n === model["notation"]), (): Notation => NOTATION)
const header: F.Piece = {
  re: "(railroad-(?:(?:ebnf|abnf|peg)-)?beta)",
  read: (model, [word = ""]) => void (model["notation"] = notationOf(word)),
  write: (model) => KEYWORDS[notationIn(model)]
}

/** `title`, `accTitle` and `accDescr` lines, before the first rule: after it, those are names of rules. */
const meta: F.Statement = /*#__PURE__*/ (() => ({
  ...K.meta("line"),
  line: { re: "(?:title(?:\\s+(.*))?|accTitle\\s*:\\s*(.*)|accDescr\\s*(?::\\s*(.*)|\\{([^}]*)\\}))" },
  read: ([title, acc, said, block], cx) => {
    const { model } = cx
    if (Array.fromIterable(cx.parts("rules")).length > 0) return false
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
    if (name === undefined) return
    if (c.take(...(notation === "peg" ? ["<-"] : notation === "ebnf" ? ["=", "::="] : ["="])) === undefined) return
    const definition = PARSE[notation](c)
    if (definition === undefined || c.take(";") === undefined) return
    if (!c.done()) return cx.fail(`expected the end of the rule ${name}`)
    cx.add("rules", { id: F.unique(name, (id) => cx.find("rules", id) !== undefined, "_"), name, definition })
  },
  write: ({ line, model }) => {
    const notation = notationIn(model)
    const format = formatDef(notation)
    for (const { definition, name } of F.partsOf(model, "rules")) {
      if (isNode(definition)) line(`${F.str(name)} ${notation === "peg" ? "<-" : "="} ${format(definition)} ;`)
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
  statements: [meta, rule]
}))()

export const mermaid = /*#__PURE__*/ Mermaid.make(Railroad, grammar)
