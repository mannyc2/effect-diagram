/**
 * Venn diagram, part 4 of 4: the Mermaid grammar and codec. `venn-beta`, then `title`, `set` lines (an id, a label
 * in brackets, a size after a colon), `union` lines naming two or more sets already there, `text` lines (indented
 * under a set or union, they are written in it; else they name the sets first) and `style` lines for a set, a union
 * or a text, as Mermaid's lexer reads them (a value of several words is joined by spaces: `2px` is `2 px`). A set or
 * union stated twice keeps the later statement, where the first stood. A title with `#` or `;` goes to front matter.
 *
 * Writing puts every text after the sets and unions, naming its sets; what Mermaid cannot read back is refused with
 * an `unsupported` error: a quote or a line break in an id, a label or a style, an overlap of fewer than two sets.
 *
 * @since 1.0.0
 */
import * as Grammar from "../../Grammar.ts"
import * as Text from "../../internal/chartText.ts"
import * as Mermaid from "../../Mermaid.ts"
import { Venn as VennType } from "./index.ts"
import { keyOf } from "./layout.ts"
import type { Venn } from "./model.ts"

type P = Grammar.Pattern<Venn>
type Kind = "id" | "word" | "label" | "number" | "value" | "," | ":"
type Token = { readonly kind: Kind; readonly text: string }

/** Mermaid's venn lexer within a line, in its order; a keyword is a `word` an id may not be. */
const LEX: ReadonlyArray<readonly [RegExp, Kind | "skip"]> = [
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

const lex = (s: string): Array<Token> => {
  const out: Array<Token> = []
  for (let at = 0; at < s.length;) {
    const hit = LEX.flatMap(([re, kind]) => {
      re.lastIndex = at
      const m = re.exec(s)
      return m === null ? [] : [{ kind, m }]
    })[0]
    if (hit === undefined) throw new Error(`Mermaid's venn lexer reads nothing at ${s.slice(at, at + 20)}`)
    at += hit.m[0].length
    if (hit.kind === "label") out.push({ kind: "label", text: (hit.m[1] ?? hit.m[2] ?? "").trim() })
    else if (hit.kind !== "skip") out.push({ kind: hit.kind, text: hit.m[0] })
  }
  return out
}

/** Mermaid takes one pair of quotes off an id, a label or a style value. */
const bare = (s: string) => {
  const t = s.trim()
  return t.length >= 2 && t.startsWith("\"") && t.endsWith("\"") ? t.slice(1, -1) : t
}

/** A line's tokens, read in turn; `fail` says what was expected, as Mermaid's parser does. */
const reader = (rest: unknown) => {
  const list = lex(String(rest))
  let i = 0
  const peek = () => list[i]
  const fail = (wanted: string): never => {
    throw new Error(`expecting ${wanted}, got ${peek()?.text ?? "the line's end"}`)
  }
  const id = (numbers = false) => {
    const t = peek()
    if (t === undefined || !(t.kind === "id" || (numbers && t.kind === "number"))) return fail("an id")
    i++
    return bare(t.text)
  }
  const ids = () => {
    const out = [id()]
    while (peek()?.kind === ",") {
      i++
      out.push(id())
    }
    return out.sort()
  }
  const label = () => {
    const t = peek()
    if (t?.kind !== "label") return undefined
    i++
    return bare(t.text) || undefined
  }
  const size = () => {
    if (peek()?.kind !== ":") return undefined
    i++
    const t = peek()
    return t?.kind === "number" ? (i++, Number.parseFloat(t.text)) : fail("a number")
  }
  const end = () => (i < list.length ? fail("the line's end") : undefined)
  const take = () => list[i++]
  return { peek, fail, id, ids, label, size, end, take }
}

/** Puts a set or overlap where its first statement stood, or last. */
const put = <A>(list: ReadonlyArray<A>, same: (a: A) => boolean, a: A) =>
  list.some(same) ? list.map((b) => (same(b) ? a : b)) : [...list, a]

/** Whether Mermaid's lexer reads `s` back as one token of a kind, unquoted. */
const plain = (s: string, kinds: ReadonlyArray<Kind>) => {
  try {
    const t = lex(s)
    return t.length === 1 && t[0]?.text === s && kinds.includes(t[0].kind) && !s.startsWith("\"")
  } catch {
    return false
  }
}
const titled = (t: string | undefined): t is string => t !== undefined && /^[^\s#;](?:[^\n#;]*[^\s#;])?$/.test(t)

/** An id as Mermaid reads it back: bare when it is a plain word that is no keyword, else quoted. */
const id = (s: string, report: Grammar.Report) => {
  if (/["\r\n]/.test(s) || s !== s.trim() || s === "") unsupported(report, `the id ${Text.quote(s)}`)
  return plain(s, ["id"]) && !/^title$/i.test(s) ? s : `"${s}"`
}
const label = (s: string | undefined, report: Grammar.Report) => {
  if (s === undefined) return ""
  if (/["\r\n]/.test(s) || s !== s.trim()) unsupported(report, `the label ${Text.quote(s)}`)
  return `["${s}"]`
}
const unsupported = (report: Grammar.Report, what: string) =>
  report({ code: "unsupported", severity: "error", at: "", message: `Mermaid's venn reads no ${what}` })

const header: P = { pattern: "venn-beta", slots: {}, read: (m) => m, print: () => [{}] }

const title: P = {
  pattern: "title {t:Rest}",
  slots: {},
  read: (m, v) => ({ ...m, title: String(v["t"]) }),
  print: (m) => (titled(m.title) ? [{ t: m.title }] : [])
}

const set: P = {
  pattern: "set {rest:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const r = reader(v["rest"])
    const [one, said, size] = [r.id(), r.label(), r.size()]
    r.end()
    cx.state["region"] = [one]
    const made = { id: one, ...(said === undefined ? {} : { label: said }), ...(size === undefined ? {} : { size }) }
    return { ...m, sets: put(m.sets, (s) => s.id === one, made) }
  },
  print: (m, report) =>
    m.sets.map((s) => ({
      rest: `${id(s.id, report)}${label(s.label, report)}${s.size === undefined ? "" : `:${Text.written(s.size)}`}`
    }))
}

const union: P = {
  pattern: "union {rest:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const r = reader(v["rest"])
    const [sets, said, size] = [r.ids(), r.label(), r.size()]
    r.end()
    if (sets.length < 2) throw new Error("a union names two or more sets")
    const lost = sets.filter((s) => !m.sets.some((k) => k.id === s))
    if (lost.length > 0) throw new Error(`a union names ${lost.join(", ")}, which no set is`)
    cx.state["region"] = sets
    const overlap = { sets, ...(said === undefined ? {} : { label: said }), ...(size === undefined ? {} : { size }) }
    return { ...m, overlaps: put(m.overlaps ?? [], (o) => keyOf(o.sets) === keyOf(sets), overlap) }
  },
  print: (m, report) =>
    (m.overlaps ?? []).map((o) => {
      if (new Set(o.sets).size < 2) unsupported(report, `overlap of fewer than two sets (${o.sets.join(", ")})`)
      const size = o.size === undefined ? "" : `:${Text.written(o.size)}`
      return { rest: `${o.sets.map((s) => id(s, report)).join(",")}${label(o.label, report)}${size}` }
    })
}

const text: P = {
  pattern: "text {rest:Rest}",
  slots: {},
  read: (m, v, cx) => {
    const r = reader(v["rest"])
    const region = cx.state["region"]
    // Indented under a set or union, a text is written in it: `text A1["React"]`; else its sets come first.
    const under = cx.span.column > 1 && Array.isArray(region) && r.peek() !== undefined
    const first = r.ids()
    const [sets, one] = r.peek()?.kind === "id" || r.peek()?.kind === "number" || !under || first.length > 1
      ? [first, r.id(true)]
      : [region.map(String), first[0] ?? ""]
    const said = r.label()
    r.end()
    const made = { id: one, ...(said === undefined ? {} : { label: said }), in: [...sets].sort() }
    return { ...m, texts: [...(m.texts ?? []), made] }
  },
  print: (m, report) =>
    (m.texts ?? []).map((t) => {
      if (t.in.length === 0) unsupported(report, `text in no set (${t.id})`)
      return { rest: `${t.in.map((s) => id(s, report)).join(",")} ${id(t.id, report)}${label(t.label, report)}` }
    })
}

const style: P = {
  pattern: "style {rest:Rest}",
  slots: {},
  read: (m, v) => {
    const r = reader(v["rest"])
    const on = r.ids()
    const css: Record<string, string> = {}
    do {
      const key = r.take()
      if (key?.kind !== "id" || r.take()?.kind !== ":") return r.fail("a key and a colon")
      const words: Array<string> = []
      if (r.peek()?.kind === "id" && r.peek()?.text.startsWith("\"")) words.push(r.take()?.text ?? "")
      else while (["id", "number", "value"].includes(r.peek()?.kind ?? "")) words.push(r.take()?.text ?? "")
      if (words.length === 0) r.fail("a value")
      css[key.text] = bare(words.join(" "))
    } while (r.peek()?.kind === "," && r.take() !== undefined)
    r.end()
    return { ...m, styles: [...(m.styles ?? []), { on, style: css }] }
  },
  print: (m, report) =>
    (m.styles ?? []).map((s) => {
      const pairs = Object.entries(s.style).map(([k, v]) => {
        if (!/^[a-zA-Z_][\w-]*$/.test(k) || /["\r\n]/.test(v)) unsupported(report, `style ${k}: ${v}`)
        return `${k}:${plain(v, ["id", "number", "value"]) ? v : `"${v}"`}`
      })
      if (pairs.length === 0) unsupported(report, `style on ${s.on.join(", ")} with nothing in it`)
      return { rest: `${s.on.map((k) => id(k, report)).join(",")} ${pairs.join(",")}` }
    })
}

/** The venn grammar. */
export const grammar: Grammar.Grammar<Venn> = /*#__PURE__*/ Grammar.make<Venn>({
  keyword: "venn-beta",
  ignoreCase: true,
  empty: () => ({ sets: [] }),
  patterns: [header, title, set, union, text, style],
  writeFront: (m) => ({
    ...(m.title !== undefined && !titled(m.title) ? { title: m.title } : {}),
    ...(m.description === undefined ? {} : { description: m.description })
  })
})

/** `venn-beta` text in and out. */
export const mermaid: Mermaid.Codec<Venn> = /*#__PURE__*/ Mermaid.make(VennType, grammar)
