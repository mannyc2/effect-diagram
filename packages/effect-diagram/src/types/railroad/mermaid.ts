/**
 * Railroad, part 4 of 4: the Mermaid grammar and codec in four notations (`railroad-beta`, `railroad-ebnf-beta`,
 * `railroad-abnf-beta`, `railroad-peg-beta`). Zero-throw recursive-descent parser via `cx.fail`.
 *
 * Portions ported from Pele 1.13.0 (src/diagrams/railroad/ebnf.ts, abnf.ts, peg.ts, ir.ts), Copyright (c) 2026
 * kepano, MIT License; the licence's text is in test/corpus/LICENSE-pele.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as R from "../../internal/formats/mermaid/index.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Railroad } from "./index.ts"
import type { Node, Railroad as Model } from "./model.ts"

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
const META = /^(?:title(?:\s+(.*))?|accTitle\s*:\s*(.*)|accDescr\s*(?::\s*(.*)|\{([^}]*)\}))$/s
const [WS, PCT, STR, ID] = [/\s+/y, /%%[^\n]*/y, /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/y, /[A-Za-z_][\w-]*/y]
const BLOCK = /\/\*[\s\S]*?\*\//y
// dprint-ignore: each notation's tokens, in order; "" is skipped, "=" names the token by its text
const SPECS: Record<Notation, ReadonlyArray<readonly [string, RegExp]>> = {
  railroad: [["", WS], ["", PCT], ["", BLOCK], ["str", STR], ["id", ID], ["=", /[=;(),]/y]],
  ebnf: [
    ["", WS], ["", PCT], ["", /\(\*[\s\S]*?\*\)/y], ["", BLOCK],
    ["special", /\?(?=[^?;]*[^?\s;][^?;]*\?)[^?;]*\?/y], ["str", STR], ["id", ID], ["=", /::=|[=;|,()[\]{}?*+-]/y]
  ],
  abnf: [
    ["", WS], ["", PCT], ["", /;[ \t]*[^\s][^\n]*/y], ["str", /"[^"\n]*"/y],
    ["num", /%[xXdDbB][0-9A-Fa-f]+(?:-[0-9A-Fa-f]+|(?:\.[0-9A-Fa-f]+)+)?/y],
    ["rep", /\d*\*\d*|\d+/y], ["id", /[A-Za-z][A-Za-z0-9-]*/y], ["=", /[=/()[\];]/y]
  ],
  peg: [["", WS], ["", PCT], ["", /#[^\n]*/y], ["str", STR], ["id", ID], ["=", /<-|[;/&!?*+().]/y]]
}

const scan = (src: string, specs: ReadonlyArray<readonly [string, RegExp]>): Array<Tok> => {
  const out: Array<Tok> = []
  for (let at = 0; at < src.length;) {
    let hit: Tok = { k: "bad", v: src.charAt(at), at }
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

const cursor = (toks: ReadonlyArray<Tok>, cx: Grammar.Context<Model>) => {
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
    if (ks.length > 0 && !is(...ks)) return fail(`expected ${ks.join(" or ")}, found ${toks[i]?.v ?? "the end"}`)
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
    if (k.startsWith("\"") || k.startsWith("'")) return { type: "terminal", value: unescape(k) }
    if (k.startsWith("?")) return { type: "special", text: k.slice(1, -1).trim() }
    if (!"([{".includes(k)) return { type: "nonterminal", name: k }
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

const counted = (n: Node, rep: string | undefined): Node => {
  if (rep === undefined) return n
  const star = rep.indexOf("*")
  const min = star === 0 ? 0 : Number.parseInt(rep, 10)
  const max = star === -1 ? min : star < rep.length - 1 ? Number.parseInt(rep.slice(star + 1), 10) : undefined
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
        k.startsWith("\"") || k.startsWith("%")
          ? { type: "terminal", value: k.startsWith("\"") ? k.slice(1, -1) : k }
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
      : k.startsWith("\"") || k.startsWith("'")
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
const notationOf = (keyword: string): Notation => NOTATIONS.find((n) => KEYWORDS[n] === keyword.toLowerCase()) ?? "ebnf"

const header: Grammar.Pattern<Model> = {
  pattern: "{kw}",
  slots: { kw: { _tag: "Word", of: /*#__PURE__*/ NOTATIONS.map((n) => KEYWORDS[n]) } },
  read: (m, v) => ({ ...m, notation: notationOf(String(v["kw"])) })
}

const statement = /*#__PURE__*/ R.stmt<Model>((m, raw, cx) => {
  const t = raw.trim()
  const meta = META.exec(t)
  if (meta !== null && m.rules.length === 0) {
    const [, title, acc, said, block] = meta
    if (said !== undefined || block !== undefined) return { ...m, description: (said ?? block ?? "").trim() }
    const q = (title ?? acc ?? "").trim()
    const quoted = /^(["']).*\1$/s.test(q) && q.length > 1
    return { ...m, title: quoted ? (m.notation === "abnf" ? q.slice(1, -1) : unescape(q)) : q }
  }
  const notation = m.notation ?? "ebnf"
  const c = cursor(scan(t, SPECS[notation]), cx)
  const name = c.take("id")
  if (name === undefined) return
  if (c.take(...(notation === "peg" ? ["<-"] : notation === "ebnf" ? ["=", "::="] : ["="])) === undefined) return
  const definition = PARSE[notation](c)
  if (definition === undefined || c.take(";") === undefined) return
  if (!c.done()) return cx.fail(`expected the end of the rule ${name}`)
  const id = R.uniqueId(new Set(m.rules.map((r) => r.id)), name)
  return { ...m, rules: [...m.rules, { id, name, definition }] }
})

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
const count = (min: number, max: number | undefined) =>
  max === undefined ? `${min === 0 ? "" : min}*` : min === max ? `${min}` : `${min === 0 ? "" : min}*${max}`

const formatDef = (notation: Notation, lossy: (what: string) => void) => {
  const bar = notation === "ebnf" ? " | " : " / "
  const group = (s: string, level: number, at: number) => (level >= at ? `( ${s} )` : s)
  const writeTerminal = (value: string) => {
    if (notation !== "abnf") {
      return notation === "railroad"
        ? `terminal(${R.escapeQuote(value)})`
        : R.escapeQuote(value)
    }
    if (value.includes("\"") || value.includes("\n")) lossy(`the terminal ${value} has no ABNF string`)
    return NUMVAL.test(value) ? value : `"${value.replace(/["\n]/g, "")}"`
  }
  const writeSpecial = (text: string, level: number) => {
    if (notation === "railroad") return `special(${R.escapeQuote(text)})`
    if (notation === "ebnf") return `? ${text} ?`
    if (notation === "peg" && (text === "." || PREDICATE.test(text))) return level === 3 ? `(${text})` : text
    lossy(`the special ${text} is written as a terminal`)
    return notation === "abnf" ? `"<${text.replace(/["\n]/g, "")}>"` : R.escapeQuote(text)
  }
  const writeList = (items: ReadonlyArray<Node>, level: number, at: number, name: string, sep: string) =>
    notation === "railroad"
      ? `${name}(${items.map((e) => write(e, 0)).join(", ")})`
      : items.length === 1 && items[0] !== undefined
      ? write(items[0], level)
      : group(items.map((e) => write(e, at)).join(sep), level, at)
  const writeRep = (element: Node, min: number, max: number | undefined, level: number) => {
    if (notation === "abnf") return `${count(min, max)}${write(element, 3)}`
    if (min === 1 && max === 1) return write(element, level)
    if (max !== undefined || min > 1) lossy(`a count of ${min} to ${max ?? "any"} is written as one or more`)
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

/** The railroad grammar: the header, the title lines, then a rule a statement. */
export const grammar: Grammar.Grammar<Model> = /*#__PURE__*/ Grammar.make<Model>({
  keyword: "railroad-ebnf-beta",
  aliases: ["railroad-beta", "railroad-abnf-beta", "railroad-peg-beta"],
  ignoreCase: true,
  empty: () => ({ rules: [] }),
  header,
  patterns: [statement],
  lines,
  write: (m, w, report) => {
    const notation = m.notation ?? "ebnf"
    const given = new Set<string>()
    const arrow = notation === "peg" ? "<-" : "="
    w.block(KEYWORDS[notation], () => {
      if (m.title !== undefined && !m.title.includes("\n")) w.line(`title ${m.title}`)
      if (m.description !== undefined) w.line(`accDescr {\n${m.description.replace(/\}/g, ")")}\n}`)
      for (const r of m.rules) {
        const lossy = (what: string) => R.lossy({ report }, `${r.name}: ${what}`, `/rules/${r.id}`)
        const id = R.uniqueId(given, r.name)
        if (id !== r.id) lossy(`reads back as ${id}`)
        if (!(notation === "abnf" ? /^[A-Za-z][A-Za-z0-9-]*$/ : /^[A-Za-z_][\w-]*$/).test(r.name)) {
          lossy("is not a name")
        }
        w.line(`${r.name} ${arrow} ${formatDef(notation, lossy)(r.definition)} ;`)
      }
    })
  }
})

export const mermaid = /*#__PURE__*/ Mermaid.make(Railroad, grammar)
