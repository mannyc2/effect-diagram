/**
 * Venn diagram, part 4 of 4: the Mermaid grammar and codec. `venn-beta`, `title`, `set`, `union`, `text` (indented
 * under a set/union or naming its sets explicitly), and `style`. Zero-throw `Result` lexer.
 *
 * @since 1.0.0
 */
import * as R from "@effect-diagram/core/kit/Mermaid"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as String from "effect/String"
import { Venn as VennType } from "./index.ts"
import { keyOf } from "./layout.ts"
import type { Venn } from "./model.ts"

type Kind = "id" | "word" | "label" | "number" | "value" | "," | ":"
type Token = { readonly kind: Kind; readonly text: string }
type Cx = Grammar.Context<Venn>

/** The tokens in order, made for each text read: an expression keeps its place in the text (`lastIndex`). */
const tokenRules = (): ReadonlyArray<readonly [RegExp, Kind | "skip"]> => [
  [/[ \t]+/y, "skip"],
  [/(?:venn-beta|set|union|text|style)(?![\w-])/iy, "word"],
  [/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*[\d.]+\s*)?\)/iy, "value"],
  [/[a-zA-Z_][\w-]*/y, "id"],
  [/\["([^"]*)"\]|\[([^\]"]+)\]/y, "label"],
  [/[+-]?(?:\d+(?:\.\d+)?|\.\d+)/y, "number"],
  [/#[0-9a-fA-F]{3,8}/y, "value"],
  [/"[^"]*"/y, "id"],
  [/,/y, ","],
  [/:/y, ":"]
]

const lex = (s: string): Result.Result<Array<Token>, string> => {
  const rules = tokenRules()
  const out: Array<Token> = []
  for (let at = 0; at < s.length;) {
    let hit: { readonly kind: Kind | "skip"; readonly m: RegExpExecArray } | undefined
    for (const [re, kind] of rules) {
      re.lastIndex = at
      const m = re.exec(s)
      if (m !== null) {
        hit = { kind, m }
        break
      }
    }
    if (hit === undefined) return Result.fail(`Mermaid's venn lexer reads nothing at ${String.slice(s, at, at + 20)}`)
    at += hit.m[0].length
    if (hit.kind === "label") out.push({ kind: "label", text: String.trim(hit.m[1] ?? hit.m[2] ?? "") })
    else if (hit.kind !== "skip") out.push({ kind: hit.kind, text: hit.m[0] })
  }
  return Result.succeed(out)
}

/** A token's text without its double quotes, as written inside them. */
const bare = (s: string) => R.unquote(String.trim(s), { escapes: false })

const reader = (raw: string, cx: Cx) => {
  const tokens = lex(raw)
  if (Result.isFailure(tokens)) {
    cx.fail(tokens.failure)
    return undefined
  }
  const list = tokens.success
  let i = 0
  let bad = false
  const peek = () => list[i]
  const fail = (wanted: string): undefined => {
    if (!bad) cx.fail(`expecting ${wanted}, got ${peek()?.text ?? "the line's end"}`)
    bad = true
    return undefined
  }
  const id = (numbers = false): string | undefined => {
    const t = peek()
    if (t === undefined || !(t.kind === "id" || (numbers && t.kind === "number"))) return fail("an id")
    i++
    return bare(t.text)
  }
  const ids = (): Array<string> | undefined => {
    const first = id()
    if (first === undefined) return undefined
    const out = [first]
    while (peek()?.kind === ",") {
      i++
      const next = id()
      if (next === undefined) return undefined
      out.push(next)
    }
    return out.sort()
  }
  const label = () => {
    const t = peek()
    if (t?.kind !== "label") return undefined
    i++
    return bare(t.text) || undefined
  }
  const size = (): number | undefined => {
    if (peek()?.kind !== ":") return undefined
    i++
    const t = peek()
    return t?.kind === "number" ? (i++, Number.parseFloat(t.text)) : fail("a number")
  }
  const end = () => {
    if (!bad && i < list.length) fail("the line's end")
    return !bad
  }
  return { peek, fail, id, ids, label, size, end, take: () => list[i++] }
}

/** A style's value: one quoted word, else the ids, numbers and values up to the next comma or the end. */
const valueOf = (r: NonNullable<ReturnType<typeof reader>>): Array<string> => {
  const words: Array<string> = []
  const next = r.peek()
  if (next?.kind === "id" && String.startsWith(next.text, "\"")) words.push(r.take()?.text ?? "")
  else while (["id", "number", "value"].includes(r.peek()?.kind ?? "")) words.push(r.take()?.text ?? "")
  return words
}

const put = <A>(list: ReadonlyArray<A>, same: (a: A) => boolean, a: A) =>
  Array.some(list, same) ? Array.map(list, (b) => (same(b) ? a : b)) : [...list, a]

/** Whether Mermaid's lexer reads `s` back as one unquoted token of `kinds` (zero-throw via `Result`). */
const plain = (s: string, kinds: ReadonlyArray<Kind>): boolean => {
  const r = lex(s)
  return Result.isSuccess(r) && r.success.length === 1 && r.success[0]?.text === s &&
    kinds.includes(r.success[0].kind) && !String.startsWith(s, "\"")
}
const titled = (t: string | undefined): t is string => t !== undefined && /^[^\s#;](?:[^\n#;]*[^\s#;])?$/.test(t)
const bad = (report: Grammar.Report, what: string) => R.unsupported(report, `Mermaid's venn reads no ${what}`)
const idOf = (s: string, report: Grammar.Report) => {
  if (/["\r\n]/.test(s) || s !== String.trim(s) || s === "") bad(report, `the id ${R.chartQuote(s)}`)
  return plain(s, ["id"]) && !/^title$/i.test(s) ? s : `"${s}"`
}
const labelOf = (s: string | undefined, report: Grammar.Report) => {
  if (s === undefined) return ""
  if (/["\r\n]/.test(s) || s !== String.trim(s)) bad(report, `the label ${R.chartQuote(s)}`)
  return `["${s}"]`
}

const set = /*#__PURE__*/ R.rest<Venn>("set", (m, raw, cx) => {
  const r = reader(raw, cx)
  if (r === undefined) return
  const one = r.id()
  const said = r.label()
  const size = r.size()
  if (!r.end() || one === undefined) return
  cx.state["region"] = [one]
  const made = { id: one, ...(said === undefined ? {} : { label: said }), ...(size === undefined ? {} : { size }) }
  return { ...m, sets: put(m.sets, (s) => s.id === one, made) }
})

const union = /*#__PURE__*/ R.rest<Venn>("union", (m, raw, cx) => {
  const r = reader(raw, cx)
  if (r === undefined) return
  const sets = r.ids()
  const said = r.label()
  const size = r.size()
  if (!r.end() || sets === undefined) return
  if (sets.length < 2) return cx.fail("a union names two or more sets")
  const lost = Array.filter(sets, (s) => !Array.some(m.sets, (k) => k.id === s))
  if (lost.length > 0) return cx.fail(`a union names ${Array.join(lost, ", ")}, which no set is`)
  cx.state["region"] = sets
  const overlap = { sets, ...(said === undefined ? {} : { label: said }), ...(size === undefined ? {} : { size }) }
  return { ...m, overlaps: put(m.overlaps ?? [], (o) => keyOf(o.sets) === keyOf(sets), overlap) }
})

const text = /*#__PURE__*/ R.rest<Venn>("text", (m, raw, cx) => {
  const r = reader(raw, cx)
  if (r === undefined) return
  const region = cx.state["region"]
  const under = cx.span.column > 1 && Array.isArray(region) && r.peek() !== undefined
  const first = r.ids()
  if (first === undefined) return
  const explicit = r.peek()?.kind === "id" || r.peek()?.kind === "number" || !under || first.length > 1
  const [sets, one] = explicit
    ? [first, r.id(true)]
    : [Array.isArray(region) ? Array.map(region, globalThis.String) : [], first[0]]
  const said = r.label()
  if (!r.end() || one === undefined) return
  return { ...m, texts: [...(m.texts ?? []), { id: one, ...(said && { label: said }), in: [...sets].sort() }] }
})

const style = /*#__PURE__*/ R.rest<Venn>("style", (m, raw, cx) => {
  const r = reader(raw, cx)
  if (r === undefined) return
  const on = r.ids()
  if (on === undefined) return
  const css: Record<string, string> = {}
  do {
    const key = r.take()
    if (key?.kind !== "id" || r.take()?.kind !== ":") return r.fail("a key and a colon")
    const words = valueOf(r)
    if (words.length === 0) return r.fail("a value")
    css[key.text] = bare(Array.join(words, " "))
  } while (r.peek()?.kind === "," && r.take() !== undefined)
  if (!r.end()) return
  return { ...m, styles: [...(m.styles ?? []), { on, style: css }] }
})

/** The venn grammar. */
export const grammar: Grammar.Grammar<Venn> = /*#__PURE__*/ Grammar.make<Venn>({
  keyword: "venn-beta",
  ignoreCase: true,
  empty: () => ({ sets: [] }),
  header: /*#__PURE__*/ R.header("venn-beta"),
  patterns: [/*#__PURE__*/ R.title(), set, union, text, style],
  writeFront: (m) => ({
    ...(m.title !== undefined && !titled(m.title) ? { title: m.title } : {}),
    ...(m.description === undefined ? {} : { description: m.description })
  }),
  write: (m, w, report) => {
    w.line("venn-beta")
    if (titled(m.title)) w.line(`title ${m.title}`)
    for (const s of m.sets) {
      w.line(
        `set ${idOf(s.id, report)}${labelOf(s.label, report)}${s.size === undefined ? "" : `:${R.written(s.size)}`}`
      )
    }
    for (const o of m.overlaps ?? []) {
      if (new Set(o.sets).size < 2) bad(report, `overlap of fewer than two sets (${Array.join(o.sets, ", ")})`)
      const sz = o.size === undefined ? "" : `:${R.written(o.size)}`
      w.line(`union ${Array.join(Array.map(o.sets, (s) => idOf(s, report)), ",")}${labelOf(o.label, report)}${sz}`)
    }
    for (const t of m.texts ?? []) {
      if (t.in.length === 0) bad(report, `text in no set (${t.id})`)
      w.line(
        `text ${Array.join(Array.map(t.in, (s) => idOf(s, report)), ",")} ${idOf(t.id, report)}${
          labelOf(t.label, report)
        }`
      )
    }
    for (const s of m.styles ?? []) {
      const pairs = Array.map(Record.toEntries(s.style), ([k, v]) => {
        if (!/^[a-zA-Z_][\w-]*$/.test(k) || /["\r\n]/.test(v)) bad(report, `style ${k}: ${v}`)
        return `${k}:${plain(v, ["id", "number", "value"]) ? v : `"${v}"`}`
      })
      if (pairs.length === 0) bad(report, `style on ${Array.join(s.on, ", ")} with nothing in it`)
      w.line(`style ${Array.join(Array.map(s.on, (k) => idOf(k, report)), ",")} ${Array.join(pairs, ",")}`)
    }
  }
})

/** `venn-beta` text in and out. */
export const mermaid: Mermaid.Codec<Venn> = /*#__PURE__*/ Mermaid.make(VennType, grammar)
