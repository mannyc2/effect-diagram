/**
 * The plain half of `Grammar`: compiled line patterns, logical lines, zero-throw reading with typed state `S`,
 * `cx.fail`, `cx.track`, `Block.body`, line-1 `header` precedence, declarative `front`, and `Writer` output.
 */
import type * as Problem from "../../Problem.ts"
import * as Keys from "../model/keys.ts"
import { problem } from "../model/problem.ts"
import type * as Grammar from "./grammarTypes.ts"

type Slot = Grammar.Slot
type Span = Problem.Span
type Compiled = {
  readonly regex: RegExp
  readonly names: ReadonlyArray<readonly [string, Slot]>
  readonly lead: string
}

const SOURCE = {
  Id: "([\\p{L}\\p{N}_.][\\p{L}\\p{N}_.\\-]*)",
  Label: "(\"(?:[^\"\\\\]|\\\\.)*\"|[^\\s\"][^\"]*?)",
  Number: "(-?\\d+(?:\\.\\d+)?)",
  Date: "(\\d{4}-\\d{2}-\\d{2})",
  Rest: "(.*?)"
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const source = (slot: Slot): string => {
  if (slot._tag === "Word") {
    const whole = (w: string) => esc(w) + (/^\p{L}.*[\p{L}\p{N}_]$/u.test(w) ? "(?![\\p{L}\\p{N}_])" : "")
    return `(${[...slot.of].sort((a, b) => b.length - a.length).map(whole).join("|")})`
  }
  if (slot._tag !== "Date" || slot.format === undefined) return SOURCE[slot._tag]
  return `(${
    esc(slot.format).replace(/YYYY|MM|DD|HH|mm|ss|M|D|H/g, (t) =>
      t === "YYYY" ? "\\d{4}" : t.length === 1 ? "\\d{1,2}" : "\\d{2}")
  })`
}

const compiled = /*#__PURE__*/ new WeakMap<object, Array<Compiled>>()

const compile = <S>(pattern: Grammar.Pattern<S>, ic: boolean, semi: boolean): Compiled => {
  const key = (ic ? 2 : 0) + (semi ? 1 : 0)
  const known = compiled.get(pattern)?.[key]
  if (known) return known
  const slots = pattern.slots ?? {}
  const names: Array<readonly [string, Slot]> = []
  const parts = pattern.pattern.split(/(\{[A-Za-z_$][\w$]*(?::[A-Za-z]+)?\})/)
  const body = parts.map((part, i) => {
    const named = /^\{([A-Za-z_$][\w$]*)(?::([A-Za-z]+))?\}$/.exec(part)
    if (!named) {
      return part.split(/(\s+)/).map((p, j, ps) => {
        if (!/^\s+$/.test(p)) return esc(p)
        const [b, a] = [ps[j - 1] || parts[i - 1] || "", ps[j + 1] || parts[i + 1] || ""]
        return /[\w}]$/.test(b) && /^[\w{]/.test(a) ? "\\s+" : "\\s*"
      }).join("")
    }
    const [, name = "", tag] = named
    const slot: Slot = slots[name] ??
      { _tag: tag === "Id" || tag === "Label" || tag === "Number" || tag === "Date" ? tag : "Rest" }
    names.push([name, slot])
    return source(slot)
  }).join("")
  const lead = /^[!-~]*/.exec(parts[0]?.trimStart() ?? "")?.[0] ?? ""
  const out = { regex: new RegExp(`^\\s*${body}\\s*${semi ? ";?\\s*" : ""}$`, ic ? "sui" : "su"), names, lead }
  compiled.set(pattern, Object.assign(compiled.get(pattern) ?? [], { [key]: out }))
  return out
}

const match = <S>(pattern: Grammar.Pattern<S>, line: string, ic = false, semi = true) => {
  const { regex, names, lead } = compile(pattern, ic, semi)
  const head = line.trimStart().slice(0, lead.length)
  const ok = head === lead || (ic && (/[^\0-\x7f]/.test(head) || head.toLowerCase() === lead.toLowerCase()))
  const m = ok ? regex.exec(line) : null
  if (!m) return undefined
  const out: Record<string, unknown> = {}
  names.forEach(([name, slot], i) => {
    const raw = m[i + 1]?.trim()
    if (raw === undefined) return
    out[name] = slot._tag === "Number" ?
      Number(raw)
      : slot._tag === "Label" ?
      (/^".*"$/s.test(raw) ? raw.slice(1, -1).replace(/\\(.)/g, "$1") : raw)
      : slot._tag === "Word" && ic ?
      (slot.of.find((w) => w.toLowerCase() === raw.toLowerCase()) ?? raw)
      : raw
  })
  return out
}

const format = <S>(p: Grammar.Pattern<S>, v: Grammar.Values): string =>
  p.pattern.replace(/\{([A-Za-z_$][\w$]*)(?::[A-Za-z]+)?\}/g, (_, n: string) => String(v[n] ?? "")).replace(/\s+$/, "")

/** Whether a `"` or `{` stays open, respecting `\"`/`\\` escapes and `%%` comments outside quotes. */
const open = (s: string): boolean => {
  if (!s.includes("\"") && !s.includes("{")) return false
  let [quoted, braces] = [false, 0]
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted && c === "\\") i++
    else if (c === "\"") quoted = !quoted
    else if (!quoted && c === "%" && s[i + 1] === "%") {
      const nl = s.indexOf("\n", i + 2)
      if (nl < 0) break
      i = nl
    } else if (!quoted) braces += c === "{" ? 1 : c === "}" ? -1 : 0
  }
  return quoted || braces > 0
}

/** Logical lines: runs on while a quote or `{` is open (at most 50 lines). */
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

const frontOf = (s: Record<string, unknown>): Readonly<Record<string, unknown>> =>
  Keys.isRec(s["mermaid/front"]) ? s["mermaid/front"] : {}

const run = <M, S>(
  spec: Grammar.BaseSpec<M, S>,
  initial: (front: Readonly<Record<string, unknown>>) => S,
  done: (state: S, cx: Grammar.Context<S>) => M,
  text: string,
  extra: Record<string, unknown>,
  opts?: { readonly ignoreCase?: boolean | undefined; readonly keywords?: ReadonlyArray<string> | undefined }
) => {
  const problems: Array<Problem.Problem> = []
  const spans = new Map<string, Array<Span>>()
  const opened: Array<Grammar.Open<S>> = []
  const [ic, semi, front] = [opts?.ignoreCase ?? spec.ignoreCase === true, spec.lines === undefined, frontOf(extra)]
  const head = spec.header && opts?.keywords
    ? { ...spec.header, slots: { ...spec.header.slots, kw: { _tag: "Word" as const, of: opts.keywords } } }
    : spec.header
  const isClose = (b: Grammar.Block<S>, t: string) => {
    const s = t.replace(/\s*;$/, "")
    return s === b.close || (ic && s.toLowerCase() === b.close.toLowerCase())
  }
  let state = initial(front)
  let span: Span = { line: 1, column: 1, endLine: 1, endColumn: 1 }
  let started = false
  const report: Grammar.Report = (p) => void problems.push(p.span ? p : { ...p, span })
  const fail: Grammar.Context<S>["fail"] = (message, o) => {
    const at = o?.span ?? span
    const more = { severity: "error" as const, span: at, ...(o?.fix === undefined ? {} : { fix: o.fix }) }
    report(problem(o?.code ?? "syntax", "", `line ${at.line}: ${message}`, more))
  }
  const track: Grammar.Context<S>["track"] = (coll, i, at = span) => {
    if (i < 0) return
    const list = spans.get(coll) ?? []
    spans.set(coll, list)
    list[i] = at
  }
  const cx = (): Grammar.Context<S> => ({ blocks: [...opened], state: extra, front, report, fail, track, span })
  const syntax = (message: string) => report(problem("syntax", "", message))
  const apply = (next: S | void) => {
    if (next !== undefined) state = next
  }
  const first = <P>(list: ReadonlyArray<P> | undefined, of: (p: P) => Grammar.Pattern<S>, t: string) => {
    for (const p of list ?? []) {
      const values = match(of(p), t, ic, semi)
      if (values) return { p, values }
    }
  }
  const close = (b: Grammar.Block<S>) => {
    if (b.closed) apply(b.closed(state, cx()))
    opened.pop()
  }
  const step = (t: string, line: number): void => {
    if (!started && (started = true) && head) {
      const hv = match(head, t, ic, semi)
      if (hv) return apply(head.read(state, hv, cx()))
    }
    const top = opened.at(-1)
    if (top && isClose(top.block, t)) return close(top.block)
    const scoped = first(top?.block.dividers, (d) => d, t) ?? first(top?.block.body, (d) => d, t)
    if (scoped) return apply(scoped.p.read(state, scoped.values, cx()))
    const block = first(spec.blocks, (b) => b.open, t)
    if (block) {
      opened.push({ block: block.p, values: block.values, line, state: {} })
      return apply(block.p.open.read(state, block.values, cx()))
    }
    const pat = first(spec.patterns, (p) => p, t)
    if (pat) return apply(pat.p.read(state, pat.values, cx()))
    if (spec.blocks?.some((b) => isClose(b, t))) syntax(`line ${line}: ${t} closes no block`)
    else if (spec.blocks?.some((b) => first(b.dividers, (d) => d, t))) {
      syntax(`line ${line}: ${t.split(/\s/)[0]} is outside the block that takes it`)
    } else syntax(`line ${line}: does not read: ${t.slice(0, 80)}`)
  }
  for (const l of (spec.lines ?? lines)(text)) {
    const t = l.text.trim()
    if (t === "" || t.startsWith("%%")) continue
    const col = l.column ?? 1
    span = {
      line: l.line,
      column: col + l.text.length - l.text.trimStart().length,
      endLine: l.endLine,
      endColumn: col + (l.text.split("\n").at(-1) ?? "").length
    }
    step(t, l.line)
    if (typeof state === "object" && state !== null) {
      for (const [k, v] of Object.entries(state)) {
        if (!Array.isArray(v)) continue
        const list = spans.get(k) ?? []
        spans.set(k, list)
        list.length = Math.min(list.length, v.length)
        for (let i = list.length; i < v.length; i++) list[i] ??= span
      }
    }
  }
  for (let top = opened.at(-1); top !== undefined; top = opened.at(-1)) {
    span = { line: top.line, column: 1, endLine: top.line, endColumn: 1 }
    syntax(`the block opened on line ${top.line} has no ${top.block.close}`)
    close(top.block)
  }
  return { model: done(state, { ...cx(), blocks: [] }), problems, spans }
}

const writer = (out: Array<string>): Grammar.Writer => {
  let depth = 0
  const indent = (body: () => void) => {
    depth++
    body()
    depth--
  }
  return {
    line: (t) => void out.push(`${"  ".repeat(depth)}${t}`),
    divider: (t) => void out.push(`${"  ".repeat(Math.max(0, depth - 1))}${t}`),
    indent,
    block: (head, body, close) => {
      out.push(`${"  ".repeat(depth)}${head}`)
      indent(body)
      if (close !== undefined) out.push(`${"  ".repeat(depth)}${close}`)
    }
  }
}

const compileFront = <M>(f: Grammar.FrontSpec<M>) => {
  const secs = typeof f.section === "string" ? [f.section] : f.section
  const primary = secs[0] ?? ""
  return {
    readFront: (m: M, path: string, v: unknown, report: Grammar.Report) => {
      const hit = secs.find((s) => path.startsWith(`config.${s}.`))
      const key = hit === undefined ? "" : path.slice(hit.length + 8)
      return hit !== undefined && Object.hasOwn(f.fields, key)
        ? f.fields[key]?.read(m, v, report)
        : f.read?.(m, path, v, report)
    },
    writeFront: (m: M): Readonly<Record<string, unknown>> => {
      const cfg: Record<string, unknown> = {}
      for (const [k, field] of Object.entries(f.fields)) {
        const v = field.write?.(m)
        if (v !== undefined) cfg[k] = v
      }
      const extra = f.write?.(m) ?? {}
      if (Object.keys(cfg).length === 0) return extra
      const prev = Keys.isRec(extra["config"]) ? extra["config"] : {}
      const prevSec = Keys.isRec(prev[primary]) ? prev[primary] : {}
      return { ...extra, config: { ...prev, [primary]: { ...prevSec, ...cfg } } }
    }
  }
}

const printModel = <M, S>(spec: Grammar.Spec<M, S>, model: M, keyword?: string) => {
  const problems: Array<Problem.Problem> = []
  const report: Grammar.Report = (p) => void problems.push(p)
  let out: Array<string> = []
  if (spec.write) spec.write(model, writer(out), report)
  else if (!("init" in spec)) {
    const pats = spec.header ? [spec.header, ...spec.patterns] : spec.patterns
    out = [
      ...pats.flatMap((p) => (p.print?.(model, report) ?? []).map((v) => format(p, v))),
      ...(spec.blocks ?? []).flatMap((b) =>
        (b.open.print?.(model, report) ?? []).flatMap((v) => [format(b.open, v), b.close])
      )
    ]
  }
  if (keyword !== undefined && out[0]?.startsWith(spec.keyword)) out[0] = keyword + out[0].slice(spec.keyword.length)
  return { text: out.join("\n"), problems }
}

/** Compiles a `Grammar.Spec<M, S>` into an encapsulated `Grammar<M>`. */
export const make = <M, S>(spec: Grammar.Spec<M, S>): Grammar.Grammar<M> => {
  const f = spec.front && compileFront(spec.front)
  const readFront = f
    ? (m: M, p: string, v: unknown, r: Grammar.Report) => f.readFront(m, p, v, r) ?? spec.readFront?.(m, p, v, r)
    : spec.readFront
  const writeFront = f ? f.writeFront : spec.writeFront
  return {
    keyword: spec.keyword,
    ...(spec.aliases ? { aliases: spec.aliases } : {}),
    ...(spec.ignoreCase === undefined ? {} : { ignoreCase: spec.ignoreCase }),
    ...(readFront ? { readFront } : {}),
    ...(writeFront ? { writeFront } : {}),
    _read: (text, extra = {}, opts) =>
      "init" in spec
        ? run(spec, (front) => spec.init({ front }), spec.finish, text, extra, opts)
        : run(spec, spec.empty, (s, c) => (spec.finish ? spec.finish(s, c) : s), text, extra, opts),
    _print: (model, keyword) => printModel(spec, model, keyword)
  }
}

/** Clones a grammar under a different header keyword (used by `swimlane`). */
export const withKeyword = <M>(
  g: Grammar.Grammar<M>,
  keyword: string,
  aliases: ReadonlyArray<string> = []
): Grammar.Grammar<M> => ({
  ...g,
  keyword,
  aliases,
  _read: (t, s, o) => g._read(t, s, { ...o, keywords: o?.keywords ?? [keyword, ...aliases] }),
  _print: (m, kw) => g._print(m, kw ?? keyword)
})

export const read = <M>(g: Grammar.Grammar<M>) => (t: string, s: Record<string, unknown> = {}) =>
  g._read(t, s, { ignoreCase: g.ignoreCase })

export const print = <M>(g: Grammar.Grammar<M>) => (m: M) => g._print(m)
