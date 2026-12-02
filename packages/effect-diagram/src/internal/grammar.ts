/**
 * The plain half of `Grammar` (s0-11): patterns compiled to regular expressions, logical lines, reading and printing.
 * A type's reader may import `lines`, `match` and `format` from here.
 */
import type * as Grammar from "../Grammar.ts"
import type * as Problem from "../Problem.ts"

type Kind = Grammar.Slot["_tag"]

const SLOT: Readonly<Record<Exclude<Kind, "Word" | "Date">, string>> = {
  Id: "([\\p{L}\\p{N}_.][\\p{L}\\p{N}_.\\-]*)",
  Label: "(\"(?:[^\"\\\\]|\\\\.)*\"|[^\\s\"][^\"]*?)",
  Number: "(-?\\d+(?:\\.\\d+)?)",
  Rest: "(.*?)"
}

const PLACEHOLDER = /(\{[A-Za-z_$][\w$]*(?::[A-Za-z]+)?\})/
const NAMED = /^\{([A-Za-z_$][\w$]*)(?::([A-Za-z]+))?\}$/

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** A Date slot: ISO by default, or its format's YYYY, MM, DD, HH, mm and ss as digits. */
const date = (format: string | undefined): string =>
  format === undefined ?
    "(\\d{4}-\\d{2}-\\d{2})" :
    `(${
      escape(format).replace(
        /YYYY|YY|MM|DD|HH|mm|ss|M|D|H/g,
        (t) => (t === "YYYY" ? "\\d{4}" : t.length === 1 ? "\\d{1,2}" : "\\d{2}")
      )
    })`

/** A Word slot: one of its words, longest first; a word that starts with a letter and ends in one must end there. */
const words = (of: ReadonlyArray<string>): string =>
  `(${
    [...of].sort((a, b) => b.length - a.length).map((w) =>
      escape(w) + (/^\p{L}.*[\p{L}\p{N}_]$/u.test(w) ? "(?![\\p{L}\\p{N}_])" : "")
    )
      .join("|")
  })`

const slotOf = (
  slots: Readonly<Record<string, Grammar.Slot>>,
  name: string,
  inline: string | undefined
): Grammar.Slot => {
  const own = slots[name]
  if (own !== undefined) return own
  return inline === "Id" || inline === "Label" || inline === "Number" || inline === "Date"
    ? { _tag: inline }
    : { _tag: "Rest" }
}

interface Compiled {
  readonly regex: RegExp
  readonly names: ReadonlyArray<readonly [string, Grammar.Slot]>
}

const compiled = /*#__PURE__*/ new WeakMap<object, Map<string, Compiled>>()

const compile = <M>(pattern: Grammar.Pattern<M>, flags: string, semi: boolean): Compiled => {
  const key = flags + semi
  const known = compiled.get(pattern)?.get(key)
  if (known !== undefined) return known
  const names: Array<readonly [string, Grammar.Slot]> = []
  const parts = pattern.pattern.split(PLACEHOLDER)
  let source = ""
  parts.forEach((part, i) => {
    const named = NAMED.exec(part)
    if (named !== null) {
      const [, name = "", inline] = named
      const slot = slotOf(pattern.slots, name, inline)
      names.push([name, slot])
      source += slot._tag === "Word" ? words(slot.of) : slot._tag === "Date" ? date(slot.format) : SLOT[slot._tag]
      return
    }
    const pieces = part.split(/(\s+)/)
    source += pieces.map((piece, j) => {
      if (!/^\s+$/.test(piece)) return escape(piece)
      const before = pieces[j - 1] || parts[i - 1] || ""
      const after = pieces[j + 1] || parts[i + 1] || ""
      return /[\w}]$/.test(before) && /^[\w{]/.test(after) ? "\\s+" : "\\s*"
    }).join("")
  })
  const out = { regex: new RegExp(`^\\s*${source}\\s*${semi ? ";?\\s*" : ""}$`, flags), names }
  compiled.set(pattern, (compiled.get(pattern) ?? new Map()).set(key, out))
  return out
}

const unquote = (s: string): string =>
  s.length >= 2 && s.startsWith("\"") && s.endsWith("\"") ? s.slice(1, -1).replace(/\\(.)/g, "$1") : s

/** The values a line gives a pattern, or undefined; a line may end in `;` unless the grammar cuts its own lines. */
export const match = <M>(
  pattern: Grammar.Pattern<M>,
  line: string,
  ignoreCase = false,
  semi = true
): Record<string, unknown> | undefined => {
  const c = compile(pattern, ignoreCase ? "sui" : "su", semi)
  const m = c.regex.exec(line)
  if (m === null) return undefined
  const out: Record<string, unknown> = {}
  c.names.forEach(([name, slot], i) => {
    const raw = m[i + 1]?.trim()
    if (raw === undefined) return
    out[name] = slot._tag === "Number"
      ? Number(raw)
      : slot._tag === "Label"
      ? unquote(raw)
      : slot._tag === "Word" && ignoreCase
      ? slot.of.find((w) => w.toLowerCase() === raw.toLowerCase()) ?? raw
      : raw
  })
  return out
}

/** A pattern with its slots filled: what printing writes for one values record. */
export const format = <M>(pattern: Grammar.Pattern<M>, values: Grammar.Values): string =>
  pattern.pattern.replace(/\{([A-Za-z_$][\w$]*)(?::[A-Za-z]+)?\}/g, (_, name: string) => {
    const v = values[name]
    return v === undefined ? "" : String(v)
  }).replace(/\s+$/, "")

/** Logical lines: a line runs on while a quote or a `{` is open (at most 50 lines), so quoted labels may span lines. */
export const lines = (text: string): Array<Grammar.Line> => {
  const raw = text.split(/\r?\n/)
  const open = (s: string): boolean => {
    let quotes = 0
    let braces = 0
    for (const c of s.replace(/%%.*$/, "")) {
      if (c === "\"") quotes++
      else if (quotes % 2 === 0 && c === "{") braces++
      else if (quotes % 2 === 0 && c === "}") braces--
    }
    return quotes % 2 === 1 || braces > 0
  }
  const out: Array<Grammar.Line> = []
  for (let i = 0; i < raw.length; i++) {
    const start = i
    let t = raw[i] ?? ""
    while (!t.trimStart().startsWith("%%") && open(t) && i + 1 < raw.length && i - start < 50) t += "\n" + raw[++i]
    out.push({ line: start + 1, text: t, endLine: i + 1 })
  }
  return out
}

/** What `read` returns here: also the span of the line that added each element of each top-level array. */
export interface Read<M> {
  readonly model: M
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly spans: ReadonlyMap<string, ReadonlyArray<Problem.Span>>
}

const lengths = (model: unknown): Map<string, number> => {
  const out = new Map<string, number>()
  if (typeof model === "object" && model !== null) {
    for (const [k, v] of Object.entries(model)) if (Array.isArray(v)) out.set(k, v.length)
  }
  return out
}

export const read = <M>(grammar: Grammar.Grammar<M>) => (text: string): Read<M> => {
  const problems: Array<Problem.Problem> = []
  const spans = new Map<string, Array<Problem.Span>>()
  const ic = grammar.ignoreCase === true
  const semi = grammar.lines === undefined
  const state: Record<string, unknown> = {}
  const open: Array<Grammar.Open<M>> = []
  const closes = new Map<string, RegExp>()
  const isClose = (b: Grammar.Block<M>, t: string) => {
    const re = closes.get(b.close) ?? new RegExp(`^${escape(b.close)}\\s*;?$`, ic ? "i" : "")
    closes.set(b.close, re)
    return re.test(t)
  }
  let model = grammar.empty()
  let span: Problem.Span = { line: 1, column: 1, endLine: 1, endColumn: 1 }
  const report: Grammar.Report = (p) => void problems.push(p.span === undefined ? { ...p, span } : p)
  const context = (): Grammar.Context<M> => ({ blocks: [...open], state, report, span })
  const syntax = (message: string) => report({ code: "syntax", severity: "error", at: "", message })
  const first = <P>(list: ReadonlyArray<P> | undefined, of: (p: P) => Grammar.Pattern<M>, t: string) => {
    for (const p of list ?? []) {
      const values = match(of(p), t, ic, semi)
      if (values !== undefined) return { p, values }
    }
    return undefined
  }
  const step = (t: string, line: number): void => {
    const top = open.at(-1)
    if (top !== undefined && isClose(top.block, t)) {
      if (top.block.closed !== undefined) model = top.block.closed(model, context())
      return void open.pop()
    }
    const divider = first(top?.block.dividers, (d) => d, t)
    if (divider !== undefined) return void (model = divider.p.read(model, divider.values, context()))
    const block = first(grammar.blocks, (b) => b.open, t)
    if (block !== undefined) {
      open.push({ block: block.p, values: block.values, line, state: {} })
      return void (model = block.p.open.read(model, block.values, context()))
    }
    const pattern = first(grammar.patterns, (p) => p, t)
    if (pattern !== undefined) return void (model = pattern.p.read(model, pattern.values, context()))
    if (grammar.blocks?.some((b) => isClose(b, t))) syntax(`line ${line}: ${t} closes no block`)
    else if (grammar.blocks?.some((b) => b.dividers?.some((d) => match(d, t, ic, semi) !== undefined))) {
      syntax(`line ${line}: ${t.split(/\s/)[0]} is outside the block that takes it`)
    } else syntax(`line ${line}: does not read: ${t.slice(0, 80)}`)
  }
  for (const l of (grammar.lines ?? lines)(text)) {
    const t = l.text.trim()
    if (t === "" || t.startsWith("%%")) continue
    const column = l.column ?? 1
    span = {
      line: l.line,
      column: column + l.text.length - l.text.trimStart().length,
      endLine: l.endLine,
      endColumn: column + (l.text.split("\n").at(-1) ?? "").length
    }
    const before = lengths(model)
    try {
      step(t, l.line)
    } catch (e) {
      syntax(`line ${l.line}: ${e instanceof Error ? e.message : String(e)}`)
    }
    for (const [k, n] of lengths(model)) {
      const list = spans.get(k) ?? []
      for (let i = before.get(k) ?? 0; i < n; i++) list[i] = span
      spans.set(k, list)
    }
  }
  for (let top = open.at(-1); top !== undefined; top = open.at(-1)) {
    span = { line: top.line, column: 1, endLine: top.line, endColumn: 1 }
    syntax(`the block opened on line ${top.line} has no ${top.block.close}`)
    if (top.block.closed !== undefined) model = top.block.closed(model, context())
    open.pop()
  }
  if (grammar.finish !== undefined) model = grammar.finish(model, { ...context(), blocks: [] })
  return { model, problems, spans }
}

const printRows = <M>(
  grammar: Grammar.Grammar<M>,
  rows: ReadonlyArray<Grammar.Row<M>>,
  depth: number,
  inside: Grammar.Block<M> | undefined,
  out: Array<string>
): void => {
  for (const row of rows) {
    const divider = inside?.dividers?.includes(row.pattern) === true
    const pad = "  ".repeat(Math.max(0, divider ? depth - 1 : depth))
    const block = grammar.blocks?.find((b) => b.open === row.pattern)
    out.push(pad + format(row.pattern, row.values))
    if (row.children !== undefined) printRows(grammar, row.children, divider ? depth : depth + 1, block ?? inside, out)
    if (block !== undefined) out.push(pad + block.close)
  }
}

export const print =
  <M>(grammar: Grammar.Grammar<M>) =>
  (model: M): { readonly text: string; readonly problems: ReadonlyArray<Problem.Problem> } => {
    const out: Array<string> = []
    const problems: Array<Problem.Problem> = []
    const report: Grammar.Report = (p) => void problems.push(p)
    if (grammar.rows !== undefined) printRows(grammar, grammar.rows(model, report), 0, undefined, out)
    else {
      for (const p of grammar.patterns) for (const values of p.print?.(model, report) ?? []) out.push(format(p, values))
      for (const b of grammar.blocks ?? []) {
        for (const values of b.open.print?.(model, report) ?? []) out.push(format(b.open, values), b.close)
      }
    }
    return { text: out.join("\n"), problems }
  }
