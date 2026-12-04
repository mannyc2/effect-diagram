/**
 * The plain half of `Grammar` (s0-11): patterns compiled to regular expressions, logical lines, reading and printing.
 * A type's reader may import `lines`, `match` and `format` from here.
 */
import type * as Grammar from "../Grammar.ts"
import type * as Problem from "../Problem.ts"

type Slot = Grammar.Slot
type Span = Problem.Span

const SOURCE = {
  Id: "([\\p{L}\\p{N}_.][\\p{L}\\p{N}_.\\-]*)",
  Label: "(\"(?:[^\"\\\\]|\\\\.)*\"|[^\\s\"][^\"]*?)",
  Number: "(-?\\d+(?:\\.\\d+)?)",
  Date: "(\\d{4}-\\d{2}-\\d{2})",
  Rest: "(.*?)"
}
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const inline = (t?: string): Slot => ({
  _tag: t === "Id" || t === "Label" || t === "Number" || t === "Date" ? t : "Rest"
})

/**
 * A slot's expression. A Date's format reads YYYY, MM, DD, HH, mm and ss as digits (ISO without one); a Word is one of
 * its words, longest first, and a word that starts with a letter and ends in one must end there (whole words).
 */
const source = (slot: Slot): string => {
  if (slot._tag === "Word") {
    const whole = (w: string) => escape(w) + (/^\p{L}.*[\p{L}\p{N}_]$/u.test(w) ? "(?![\\p{L}\\p{N}_])" : "")
    return `(${[...slot.of].sort((a, b) => b.length - a.length).map(whole).join("|")})`
  }
  if (slot._tag !== "Date" || slot.format === undefined) return SOURCE[slot._tag]
  const digits = (t: string) => (t === "YYYY" ? "\\d{4}" : t.length === 1 ? "\\d{1,2}" : "\\d{2}")
  return `(${escape(slot.format).replace(/YYYY|MM|DD|HH|mm|ss|M|D|H/g, digits)})`
}

interface Compiled {
  readonly regex: RegExp
  readonly names: ReadonlyArray<readonly [string, Slot]>
  /** The ASCII the pattern starts with, before any slot or space: a line that cannot start so is no match. */
  readonly lead: string
}

const compiled = /*#__PURE__*/ new WeakMap<object, Array<Compiled>>()

/** A space between two words (or slots) needs one there; elsewhere it is optional. */
const compile = <M>(pattern: Grammar.Pattern<M>, ignoreCase: boolean, semi: boolean): Compiled => {
  const key = (ignoreCase ? 2 : 0) + (semi ? 1 : 0)
  const known = compiled.get(pattern)?.[key]
  if (known !== undefined) return known
  const names: Array<readonly [string, Slot]> = []
  const parts = pattern.pattern.split(/(\{[A-Za-z_$][\w$]*(?::[A-Za-z]+)?\})/)
  const body = parts.map((part, i) => {
    const named = /^\{([A-Za-z_$][\w$]*)(?::([A-Za-z]+))?\}$/.exec(part)
    if (named === null) {
      return part.split(/(\s+)/).map((piece, j, pieces) => {
        if (!/^\s+$/.test(piece)) return escape(piece)
        const [before, after] = [pieces[j - 1] || parts[i - 1] || "", pieces[j + 1] || parts[i + 1] || ""]
        return /[\w}]$/.test(before) && /^[\w{]/.test(after) ? "\\s+" : "\\s*"
      }).join("")
    }
    const [, name = "", tag] = named
    const slot = pattern.slots[name] ?? inline(tag)
    names.push([name, slot])
    return source(slot)
  }).join("")
  const lead = /^[!-~]*/.exec(parts[0]?.trimStart() ?? "")?.[0] ?? ""
  const out = { regex: new RegExp(`^\\s*${body}\\s*${semi ? ";?\\s*" : ""}$`, ignoreCase ? "sui" : "su"), names, lead }
  compiled.set(pattern, Object.assign(compiled.get(pattern) ?? [], { [key]: out }))
  return out
}

/** Whether a line may start with a lead: ignoring case, a head past ASCII is left to the expression (`K` is `k`). */
const leads = (line: string, lead: string, ignoreCase: boolean): boolean => {
  const head = line.trimStart().slice(0, lead.length)
  return head === lead || (ignoreCase && (/[^\0-\x7f]/.test(head) || head.toLowerCase() === lead.toLowerCase()))
}

/** The values a line gives a pattern, or undefined; a line may end in `;` unless the grammar cuts its own lines. */
export const match = <M>(pattern: Grammar.Pattern<M>, line: string, ignoreCase = false, semi = true) => {
  const { regex, names, lead } = compile(pattern, ignoreCase, semi)
  const m = leads(line, lead, ignoreCase) ? regex.exec(line) : null
  if (m === null) return undefined
  const out: Record<string, unknown> = {}
  names.forEach(([name, slot], i) => {
    const raw = m[i + 1]?.trim()
    if (raw === undefined) return
    if (slot._tag === "Number") out[name] = Number(raw)
    else if (slot._tag === "Label") out[name] = /^".*"$/s.test(raw) ? raw.slice(1, -1).replace(/\\(.)/g, "$1") : raw
    else if (slot._tag === "Word" && ignoreCase) {
      out[name] = slot.of.find((w) => w.toLowerCase() === raw.toLowerCase()) ?? raw
    } else out[name] = raw
  })
  return out
}

/** A pattern with its slots filled: what printing writes for one values record. */
export const format = <M>(pattern: Grammar.Pattern<M>, values: Grammar.Values): string =>
  pattern.pattern.replace(/\{([A-Za-z_$][\w$]*)(?::[A-Za-z]+)?\}/g, (_, name: string) => String(values[name] ?? ""))
    .replace(/\s+$/, "")

/** A quote or a `{` left open: braces count outside quotes, and a `%%` comment not at all. */
const open = (s: string): boolean => {
  if (!s.includes("\"") && !s.includes("{")) return false
  let quotes = 0
  let braces = 0
  for (const c of s.replace(/%%.*$/, "")) {
    if (c === "\"") quotes++
    else if (quotes % 2 === 0) braces += c === "{" ? 1 : c === "}" ? -1 : 0
  }
  return quotes % 2 === 1 || braces > 0
}

/** Logical lines: a line runs on while a quote or a `{` is open (at most 50 lines), so quoted labels may span lines. */
export const lines = (text: string): Array<Grammar.Line> => {
  const raw = text.split(/\r?\n/)
  const out: Array<Grammar.Line> = []
  for (let i = 0; i < raw.length; i++) {
    const start = i
    let t = raw[i] ?? ""
    while (open(t) && !t.trimStart().startsWith("%%") && i + 1 < raw.length && i - start < 50) t += "\n" + raw[++i]
    out.push({ line: start + 1, text: t, endLine: i + 1 })
  }
  return out
}

/**
 * Reads text; also the span of the line that added each element of each top-level array (for Mermaid's spans). `seed`
 * starts the read's state: `Mermaid.read` puts the front matter, directives in, at `mermaid/front`.
 */
export const read = <M>(grammar: Grammar.Grammar<M>) => (text: string, seed: Record<string, unknown> = {}) => {
  const problems: Array<Problem.Problem> = []
  const spans = new Map<string, Array<Span>>()
  const [ic, semi] = [grammar.ignoreCase === true, grammar.lines === undefined]
  const state: Record<string, unknown> = { ...seed }
  const open: Array<Grammar.Open<M>> = []
  const isClose = (b: Grammar.Block<M>, t: string) => {
    const s = t.replace(/\s*;$/, "")
    return s === b.close || (ic && s.toLowerCase() === b.close.toLowerCase())
  }
  let model = grammar.empty()
  let span: Span = { line: 1, column: 1, endLine: 1, endColumn: 1 }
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
    const [indent, last] = [l.text.length - l.text.trimStart().length, l.text.split("\n").at(-1) ?? ""]
    span = { line: l.line, column: column + indent, endLine: l.endLine, endColumn: column + last.length }
    try {
      step(t, l.line)
    } catch (e) {
      syntax(`line ${l.line}: ${e instanceof Error ? e.message : String(e)}`)
    }
    // Each top-level array's new elements get this line's span (an array that shrank drops the spans past its end).
    for (const k in model) {
      const v: unknown = model[k]
      if (!Array.isArray(v)) continue
      const list = spans.get(k) ?? spans.set(k, []).get(k) ?? []
      list.length = Math.min(list.length, v.length)
      for (let i = list.length; i < v.length; i++) list[i] = span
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

/** Rows nested and indented: a divider at its block's depth, a block's close after its children. */
const printRows = <M>(
  g: Grammar.Grammar<M>,
  rows: ReadonlyArray<Grammar.Row<M>>,
  depth: number,
  inside?: Grammar.Block<M>
) =>
  rows.flatMap((row): Array<string> => {
    const divider = inside?.dividers?.includes(row.pattern) === true
    const pad = "  ".repeat(divider ? depth - 1 : depth)
    const block = g.blocks?.find((b) => b.open === row.pattern)
    const children = printRows(g, row.children ?? [], divider ? depth : depth + 1, block ?? inside)
    return [pad + format(row.pattern, row.values), ...children, ...(block === undefined ? [] : [pad + block.close])]
  })

export const print = <M>(grammar: Grammar.Grammar<M>) => (model: M) => {
  const problems: Array<Problem.Problem> = []
  const report: Grammar.Report = (p) => void problems.push(p)
  const out = grammar.rows !== undefined ? printRows(grammar, grammar.rows(model, report), 0) : [
    ...grammar.patterns.flatMap((p) => (p.print?.(model, report) ?? []).map((values) => format(p, values))),
    ...(grammar.blocks ?? []).flatMap((b) =>
      (b.open.print?.(model, report) ?? []).flatMap((v) => [format(b.open, v), b.close])
    )
  ]
  return { text: out.join("\n"), problems }
}
