/**
 * Railroad, part 4 of 4: the Mermaid grammar and codec, in Mermaid's four notations: `railroad-beta` (its constructor
 * calls, `sequence(terminal("a"), nonterminal("b"))`), `railroad-ebnf-beta` (W3C and ISO 14977 EBNF),
 * `railroad-abnf-beta` (RFC 5234) and `railroad-peg-beta` (a parsing expression grammar). A rule is `name = ... ;`
 * (also `::=` in EBNF, `<-` in PEG) and may run over lines; `title`, `accTitle:` and `accDescr:` come first. The model
 * is one tree whatever the notation, written back in the one it was read in; what a notation cannot hold (a count of
 * 2 to 5 outside ABNF, a special in ABNF, a name that is not one) is written as the nearest it can, reported `lossy`.
 *
 * Ids: the rule's name made a part id (characters other than letters, digits, `_`, `.` and `-` become `_`; a repeat
 * gets `_2`, `_3`), as the text has none.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/railroad/ebnf.ts, abnf.ts, peg.ts, ir.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Railroad } from "./index.ts"
import type { Node, Railroad as Model } from "./model.ts"

type P = Grammar.Pattern<Model>
type Notation = NonNullable<Model["notation"]>
interface Tok {
  readonly k: string
  readonly v: string
  readonly at: number
}

const KEYWORDS: Record<Notation, string> = {
  railroad: "railroad-beta",
  ebnf: "railroad-ebnf-beta",
  abnf: "railroad-abnf-beta",
  peg: "railroad-peg-beta"
}
const META = /^(?:title(?:\s+(.*))?|accTitle\s*:\s*(.*)|accDescr\s*(?::\s*(.*)|\{([^}]*)\}))$/s
const [WS, PCT, STR, ID] = [/\s+/y, /%%[^\n]*/y, /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/y, /[A-Za-z_][\w-]*/y]
const BLOCK = /\/\*[\s\S]*?\*\//y
// Each notation's tokens, in order; a kind of "" is skipped, "=" names the token by its text.
const SPECS: Record<Notation, ReadonlyArray<readonly [string, RegExp]>> = {
  railroad: [["", WS], ["", PCT], ["", BLOCK], ["str", STR], ["id", ID], ["=", /[=;(),]/y]],
  ebnf: [
    ["", WS],
    ["", PCT],
    ["", /\(\*[\s\S]*?\*\)/y],
    ["", BLOCK],
    ["special", /\?(?=[^?;]*[^?\s;][^?;]*\?)[^?;]*\?/y],
    [
      "str",
      STR
    ],
    ["id", ID],
    ["=", /::=|[=;|,()[\]{}?*+-]/y]
  ],
  // A semicolon closes a rule at the end of its line; with words after it, it starts a comment.
  abnf: [
    ["", WS],
    ["", PCT],
    ["", /;[ \t]*[^\s][^\n]*/y],
    ["str", /"[^"\n]*"/y],
    [
      "num",
      /%[xXdDbB][0-9A-Fa-f]+(?:-[0-9A-Fa-f]+|(?:\.[0-9A-Fa-f]+)+)?/y
    ],
    ["rep", /\d*\*\d*|\d+/y],
    ["id", /[A-Za-z][A-Za-z0-9-]*/y],
    ["=", /[=/()[\];]/y]
  ],
  peg: [["", WS], ["", PCT], ["", /#[^\n]*/y], ["str", STR], ["id", ID], ["=", /<-|[;/&!?*+().]/y]]
}

/** Tokens with their offsets; a character no token takes is one of kind "bad", which no parser accepts. */
const scan = (src: string, specs: ReadonlyArray<readonly [string, RegExp]>): Array<Tok> => {
  const out: Array<Tok> = []
  for (let at = 0; at < src.length;) {
    const hit = specs.map(([k, re]) => {
      re.lastIndex = at
      const m = re.exec(src)
      return m === null || m[0] === "" ? undefined : { k: k === "=" ? m[0] : k, v: m[0], at }
    }).find((t) => t !== undefined) ?? { k: "bad", v: src.charAt(at), at }
    if (hit.k !== "") out.push(hit)
    at += hit.v.length
  }
  return out
}

/** Today's three escapes; any other escaped character stands for itself. */
const unescape = (q: string) =>
  q.slice(1, -1).replace(/\\(.)/gs, (_, c: string) => (c === "n" ? "\n" : c === "r" ? "\r" : c === "t" ? "\t" : c))

const seq = (elements: ReadonlyArray<Node>): Node =>
  elements.length === 1 && elements[0] !== undefined ? elements[0] : { type: "sequence", elements }
const choice = (alternatives: ReadonlyArray<Node>): Node =>
  alternatives.length === 1 && alternatives[0] !== undefined ? alternatives[0] : { type: "choice", alternatives }
const optional = (element: Node): Node => ({ type: "optional", element })
const times = (element: Node, min: number, max?: number): Node =>
  max === undefined ? { type: "repetition", element, min } : { type: "repetition", element, min, max }

const suffixed = (n: Node, op: string): Node => (op === "?" ? optional(n) : times(n, op === "+" ? 1 : 0))

/** A cursor over a rule's tokens: `is` looks, `take` takes what it is told or says what it found. */
const cursor = (toks: ReadonlyArray<Tok>) => {
  let i = 0
  const is = (...ks: Array<string>) => ks.includes(toks[i]?.k ?? "")
  const take = (...ks: Array<string>): string => {
    if (ks.length > 0 && !is(...ks)) throw new Error(`expected ${ks.join(" or ")}, found ${toks[i]?.v ?? "the end"}`)
    return toks[i++]?.v ?? ""
  }
  return { is, take, done: () => i >= toks.length }
}
type Cursor = ReturnType<typeof cursor>

/** Alternatives split by `bar`, each a run of what `starts` begins, read by `item`. */
const alternation = (c: Cursor, bar: string, starts: Array<string>, item: () => Node): Node => {
  const alts: Array<Node> = []
  do {
    const items: Array<Node> = []
    while (c.is(...starts)) items.push(item())
    alts.push(seq(items))
  } while (c.is(bar) && c.take() !== "")
  return choice(alts)
}

const ebnf = (c: Cursor): Node => {
  const starts = ["str", "id", "special", "(", "[", "{"]
  const primary = (): Node => {
    const k = c.take(...starts)
    if (k.startsWith("\"") || k.startsWith("'")) return { type: "terminal", value: unescape(k) }
    if (k.startsWith("?")) return { type: "special", text: k.slice(1, -1).trim() }
    if (!"([{".includes(k)) return { type: "nonterminal", name: k }
    const inner = def()
    c.take(k === "(" ? ")" : k === "[" ? "]" : "}")
    return k === "[" ? optional(inner) : k === "{" ? times(inner, 0) : inner
  }
  // A term, its exception (`a - b`, kept as a, "-", b) and then its postfix operators, which apply to all of it.
  const term = (): Node => {
    let n = primary()
    if (c.is("-") && c.take()) n = seq([n, { type: "terminal", value: "-" }, primary()])
    while (c.is("?", "*", "+")) n = suffixed(n, c.take())
    if (c.is(",")) c.take()
    return n
  }
  const def = (): Node => alternation(c, "|", starts, term)
  return def()
}

/** ABNF's count before an element: `n*m`, `*m`, `n*`, `*` or an exact `n`; `0*1` is optional. */
const counted = (n: Node, rep: string | undefined): Node => {
  if (rep === undefined) return n
  const star = rep.indexOf("*")
  const min = star === 0 ? 0 : Number.parseInt(rep, 10)
  const max = star === -1 ? min : star < rep.length - 1 ? Number.parseInt(rep.slice(star + 1), 10) : undefined
  return min === 0 && max === 1 ? optional(n) : times(n, min, max)
}

const abnf = (c: Cursor): Node => {
  const starts = ["rep", "str", "num", "id", "(", "["]
  const element = (): Node => {
    const rep = c.is("rep") ? c.take() : undefined
    const k = c.take("str", "num", "id", "(", "[")
    if (k !== "(" && k !== "[") {
      return counted(
        k.startsWith("\"") || k.startsWith("%")
          ? { type: "terminal", value: k.startsWith("\"") ? k.slice(1, -1) : k }
          : { type: "nonterminal", name: k },
        rep
      )
    }
    const inner = alternation(c, "/", starts, element)
    c.take(k === "(" ? ")" : "]")
    return counted(k === "[" ? optional(inner) : inner, rep)
  }
  return alternation(c, "/", starts, element)
}

/** What a predicate shows of what it looks ahead for. */
const shown = (n: Node) =>
  n.type === "terminal" ? `"${n.value}"` : n.type === "nonterminal" ? n.name : n.type === "special" ? n.text : "(...)"

const peg = (c: Cursor): Node => {
  const starts = ["&", "!", "str", "id", ".", "("]
  const prefix = (): Node => {
    const op = c.is("&", "!") ? c.take() : undefined
    const k = c.take("str", "id", ".", "(")
    let n: Node = k === "." ?
      { type: "special", text: "." } :
      k === "(" ?
      def() :
      k.startsWith("\"") || k.startsWith("'")
      ? { type: "terminal", value: unescape(k) }
      : { type: "nonterminal", name: k }
    if (k === "(") c.take(")")
    if (c.is("?", "*", "+")) n = suffixed(n, c.take())
    return op === undefined ? n : { type: "special", text: op + shown(n) }
  }
  const def = (): Node => alternation(c, "/", starts, prefix)
  return def()
}

const constructors = (c: Cursor): Node => {
  const call = (): Node => {
    const f = c.take("id")
    c.take("(")
    if (f === "terminal" || f === "nonterminal" || f === "special") {
      const s = unescape(c.take("str"))
      c.take(")")
      return f === "terminal"
        ? { type: f, value: s }
        : f === "nonterminal"
        ? { type: f, name: s }
        : { type: f, text: s }
    }
    const args = [call()]
    while (c.is(",") && c.take()) args.push(call())
    c.take(")")
    const [one] = args
    if (f === "sequence" || f === "choice") return f === "sequence" ? seq(args) : choice(args)
    if (one === undefined || args.length > 1 || !["optional", "zeroOrMore", "oneOrMore"].includes(f)) {
      throw new Error(`${f}(...) is not one of Mermaid's railroad constructors`)
    }
    return f === "optional" ? optional(one) : times(one, f === "oneOrMore" ? 1 : 0)
  }
  return call()
}

const PARSE: Record<Notation, (c: Cursor) => Node> = { railroad: constructors, ebnf, abnf, peg }
const slug = (s: string): string => s.trim().replace(/[^\p{L}\p{N}_.-]+/gu, "_").replace(/^-/, "_") || "_"
const idOf = (name: string, taken: (id: string) => boolean) => {
  let id = slug(name)
  for (let k = 2, first = id; taken(id); k++) id = `${first}_${k}`
  return id
}
const NOTATIONS: ReadonlyArray<Notation> = ["railroad", "ebnf", "abnf", "peg"]
const notationOf = (keyword: string): Notation => NOTATIONS.find((n) => KEYWORDS[n] === keyword.toLowerCase()) ?? "ebnf"

const header: P = {
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: /*#__PURE__*/ NOTATIONS.map((n) => KEYWORDS[n]) } },
  read: (m, v) => ({ ...m, notation: notationOf(String(v["kw"])) })
}

const statement: P = {
  pattern: "{s:Rest}",
  slots: {},
  read: (m, v) => {
    const t = String(v["s"] ?? "").trim()
    const meta = META.exec(t)
    if (meta !== null && m.rules.length === 0) {
      const [, title, acc, said, block] = meta
      if (said !== undefined || block !== undefined) return { ...m, description: (said ?? block ?? "").trim() }
      const q = (title ?? acc ?? "").trim()
      const quoted = /^(["']).*\1$/s.test(q) && q.length > 1
      return { ...m, title: quoted ? (m.notation === "abnf" ? q.slice(1, -1) : unescape(q)) : q }
    }
    const notation = m.notation ?? "ebnf"
    const c = cursor(scan(t, SPECS[notation]))
    const name = c.take("id")
    c.take(...(notation === "peg" ? ["<-"] : notation === "ebnf" ? ["=", "::="] : ["="]))
    const definition = PARSE[notation](c)
    c.take(";")
    if (!c.done()) throw new Error(`expected the end of the rule ${name}`)
    const id = idOf(name, (id) => m.rules.some((r) => r.id === id))
    return { ...m, rules: [...m.rules, { id, name, definition }] }
  }
}

/** The header and the lines before the rules a line each, then each rule from its name to the `;` that ends it. */
const lines = (text: string): Array<Grammar.Line> => {
  const raw = text.split(/\r?\n/)
  const out: Array<Grammar.Line> = []
  let i = 0
  for (; i < raw.length; i++) {
    const [start, t] = [i, (raw[i] ?? "").trim()]
    if (t === "" || t.startsWith("%%")) continue
    if (out.length > 0 && !/^(?:title(?:\s|$)|accTitle\s*:|accDescr\s*[:{])/.test(t)) break
    let s = raw[i] ?? ""
    if (/^\s*accDescr\s*\{/.test(s)) { while (!s.includes("}") && i + 1 < raw.length) s += "\n" + raw[++i] }
    out.push({ line: start + 1, endLine: i + 1, text: s })
  }
  const rest = raw.slice(i).join("\n")
  const lineAt = (at: number) => i + 1 + (rest.slice(0, at).match(/\n/g)?.length ?? 0)
  let from: number | undefined
  for (const tok of scan(rest, SPECS[notationOf(out[0]?.text.trim() ?? "")])) {
    from ??= tok.at
    if (tok.k !== ";") continue
    out.push({ line: lineAt(from), endLine: lineAt(tok.at), text: rest.slice(from, tok.at + 1) })
    from = undefined
  }
  if (from !== undefined) out.push({ line: lineAt(from), endLine: lineAt(rest.length), text: rest.slice(from) })
  return out
}

const PREDICATE = /^[!&](?:"(?:[^"\\]|\\.)*"|[A-Za-z_][\w-]*)$/
const NUMVAL = /^%[xXdDbB][0-9A-Fa-f]+(?:-[0-9A-Fa-f]+|(?:\.[0-9A-Fa-f]+)+)?$/
const quote = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n")}"`
const count = (min: number, max: number | undefined) =>
  max === undefined ? `${min === 0 ? "" : min}*` : min === max ? `${min}` : `${min === 0 ? "" : min}*${max}`

/** A definition in a notation: at the top (0), as an alternative (1), as an element (2) or under a suffix (3). */
const writer = (notation: Notation, lossy: (what: string) => void) => {
  const bar = notation === "ebnf" ? " | " : " / "
  const group = (s: string, level: number, at: number) => (level >= at ? `( ${s} )` : s)
  const write = (n: Node, level: number): string => {
    switch (n.type) {
      case "terminal":
        if (notation !== "abnf") return notation === "railroad" ? `terminal(${quote(n.value)})` : quote(n.value)
        if (n.value.includes("\"") || n.value.includes("\n")) lossy(`the terminal ${n.value} has no ABNF string`)
        return NUMVAL.test(n.value) ? n.value : `"${n.value.replace(/["\n]/g, "")}"`
      case "nonterminal":
        return notation === "railroad" ? `nonterminal(${quote(n.name)})` : n.name
      case "special":
        if (notation === "railroad") return `special(${quote(n.text)})`
        if (notation === "ebnf") return `? ${n.text} ?`
        if (notation === "peg" && (n.text === "." || PREDICATE.test(n.text))) {
          return level === 3
            ? `(${n.text})`
            : n.text
        }
        lossy(`the special ${n.text} is written as a terminal`)
        return notation === "abnf" ? `"<${n.text.replace(/["\n]/g, "")}>"` : quote(n.text)
      case "sequence":
        if (notation === "railroad") return `sequence(${n.elements.map((e) => write(e, 0)).join(", ")})`
        return n.elements.length === 1 && n.elements[0] !== undefined
          ? write(n.elements[0], level)
          : group(n.elements.map((e) => write(e, 2)).join(" "), level, 2)
      case "choice":
        if (notation === "railroad") return `choice(${n.alternatives.map((e) => write(e, 0)).join(", ")})`
        return n.alternatives.length === 1 && n.alternatives[0] !== undefined
          ? write(n.alternatives[0], level)
          : group(n.alternatives.map((e) => write(e, 1)).join(bar), level, 1)
      case "optional":
        if (notation === "railroad") return `optional(${write(n.element, 0)})`
        return notation === "peg" ? `${write(n.element, 3)}?` : `[ ${write(n.element, 0)} ]`
      case "repetition": {
        if (notation === "abnf") return `${count(n.min, n.max)}${write(n.element, 3)}`
        if (n.min === 1 && n.max === 1) return write(n.element, level)
        if (n.max !== undefined || n.min > 1) {
          lossy(`a count of ${n.min} to ${n.max ?? "any"} is written as one or more`)
        }
        const more = n.min === 0 ? "zeroOrMore" : "oneOrMore"
        if (notation === "railroad") return `${more}(${write(n.element, 0)})`
        if (notation === "ebnf" && n.min === 0) return `{ ${write(n.element, 0)} }`
        return `${write(n.element, 3)}${n.min === 0 ? "*" : "+"}`
      }
    }
  }
  return (n: Node) => write(n, 0)
}

/** The railroad grammar: the header, the title lines, then a rule a statement. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "railroad-ebnf-beta",
  aliases: ["railroad-beta", "railroad-abnf-beta", "railroad-peg-beta"],
  ignoreCase: true,
  empty: () => ({ rules: [] }),
  patterns: [header, statement],
  lines,
  rows: (m, report) => {
    const notation = m.notation ?? "ebnf"
    const given = new Set<string>()
    const meta = [
      ...(m.title === undefined || m.title.includes("\n") ? [] : [`title ${m.title}`]),
      ...(m.description === undefined ? [] : [`accDescr {\n${m.description.replace(/\}/g, ")")}\n}`])
    ]
    const rules = m.rules.map((r) => {
      const lossy = (what: string) =>
        report({ code: "lossy", severity: "warning", at: `/rules/${r.id}`, message: `${r.name}: ${what}` })
      const id = idOf(r.name, (id) => given.has(id))
      given.add(id)
      if (id !== r.id) lossy(`reads back as ${id}`)
      if (!(notation === "abnf" ? /^[A-Za-z][A-Za-z0-9-]*$/ : /^[A-Za-z_][\w-]*$/).test(r.name)) lossy("is not a name")
      const arrow = notation === "peg" ? "<-" : "="
      return `${r.name} ${arrow} ${writer(notation, lossy)(r.definition)} ;`
    })
    const s = [...meta, ...rules].map((s) => ({ pattern: statement, values: { s } }))
    return [{ pattern: header, values: { kw: KEYWORDS[notation] }, children: s }]
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Railroad, grammar)
