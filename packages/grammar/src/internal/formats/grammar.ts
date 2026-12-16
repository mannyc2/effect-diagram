/**
 * The plain half of `Grammar`: compiled line patterns, logical lines, zero-throw reading with typed state `S`,
 * `cx.fail`, `cx.track`, `Block.body`, line-1 `header` precedence, declarative `front`, and `Writer` output.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import { pipe } from "effect/Function"
import * as Match from "effect/Match"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as RegExp from "effect/RegExp"
import * as String from "effect/String"
import type * as Grammar from "./grammarTypes.ts"
import { INLINE, TypeId } from "./grammarTypes.ts"

type Slot = Grammar.Slot
type Span = Problem.Span
type Read = (raw: string) => Grammar.Value

/** A pattern compiled: its regex, each slot's name and how its text reads, and the text every match starts with. */
interface Compiled {
  readonly regex: globalThis.RegExp
  readonly slots: ReadonlyArray<readonly [name: string, read: Read]>
  readonly lead: string
}

/** A double-quoted string, its backslash escapes and all. */
const QUOTED = "\"(?:[^\"\\\\]|\\\\.)*\""

const SOURCE = {
  Id: "([\\p{L}\\p{N}_.][\\p{L}\\p{N}_.\\-]*)",
  Label: `(${QUOTED}|[^\\s"][^"]*?)`,
  Number: "(-?\\d+(?:\\.\\d+)?)",
  Date: "(\\d{4}-\\d{2}-\\d{2})",
  Rest: "(.*?)",
  Quoted: `(${QUOTED})`,
  Meta: `(@\\{(?:${QUOTED}|'(?:[^']|'')*'|[^}"'])*\\})`
}

/** A word in an alternation: whole when it starts with a letter and ends in a word character (`end`, not `endless`). */
const whole = (w: string): string => RegExp.escape(w) + (/^\p{L}.*[\p{L}\p{N}_]$/u.test(w) ? "(?![\\p{L}\\p{N}_])" : "")

/** Longer words first, so that an alternation never stops at a word that begins a longer one. */
const longestFirst: Order.Order<string> = /*#__PURE__*/ Order.mapInput(
  /*#__PURE__*/ Order.flip(Order.Number),
  (w: string) => w.length
)

/** A date format's tokens as digits: `YYYY` four, `MM`, `DD`, `HH`, `mm` and `ss` two, a lone `M`, `D` or `H` one or two. */
const dateSource = (format: string): string =>
  pipe(
    RegExp.escape(format),
    String.replace(/YYYY/g, "\\d{4}"),
    String.replace(/MM|DD|HH|mm|ss/g, "\\d{2}"),
    String.replace(/[MDH]/g, "\\d{1,2}")
  )

/** An alternation of tokens, the longest first, each as `token` writes it. */
const alternation = (of: ReadonlyArray<string>, token: (w: string) => string): string =>
  `(${Array.join(Array.map(Array.sort(of, longestFirst), token), "|")})`

/** Brackets by their opening, the longest first, so `[[` is tried before `[`. */
const bracketsOf = (
  of: Readonly<Record<string, readonly [string, string]>>
): ReadonlyArray<readonly [string, readonly [string, string]]> =>
  Array.sort(
    Record.toEntries(of),
    Order.mapInput(longestFirst, ([, [o]]: readonly [string, readonly [string, string]]) => o)
  )

/** A `Shape` slot's brackets: any of them round a text, the text as short as it can be. */
const shapeSource = (of: Readonly<Record<string, readonly [string, string]>>): string =>
  `(${Array.join(Array.map(bracketsOf(of), ([, [o, c]]) => `${RegExp.escape(o)}.*?${RegExp.escape(c)}`), "|")})`

const source = (slot: Slot): string =>
  Match.valueTags(slot, {
    Word: ({ of }) => alternation(of, whole),
    Arrow: ({ of }) => alternation(Record.keys(of), RegExp.escape),
    Shape: ({ of }) => shapeSource(of),
    Date: ({ format }) => (format === undefined ? SOURCE.Date : `(${dateSource(format)})`),
    Id: () => SOURCE.Id,
    Label: () => SOURCE.Label,
    Number: () => SOURCE.Number,
    Rest: () => SOURCE.Rest,
    Quoted: () => SOURCE.Quoted,
    Meta: () => SOURCE.Meta,
    List: () => SOURCE.Rest
  })

/** Each pattern's compiled forms, by case and semicolon handling: four at most, made on first use. */
const compiled = /*#__PURE__*/ new WeakMap<object, Array<Compiled | undefined>>()

/** A slot in a pattern's text, `{name}` or `{name:Tag}`; and the same for `split`, which keeps it as a piece. */
const SLOT = /^\{([A-Za-z_$][\w$]*)(?::([A-Za-z]+))?\}$/
const PIECES = /(\{[A-Za-z_$][\w$]*(?::[A-Za-z]+)?\})/

const isInline = (tag: string): tag is typeof INLINE[number] => Array.contains(INLINE, tag)

/**
 * The slot a piece of a pattern is, by name: the spec's own, else its tag's (`{n:Number}`), else (`{name}`, no tag) the
 * rest of the line. A tag that names no inline slot is none: `make` refuses the pattern (`unknownTags`) before it reads.
 */
const slotOf = (slots: Readonly<Record<string, Slot>>, piece: string): Option.Option<readonly [string, Slot]> =>
  Option.map(Option.fromNullOr(SLOT.exec(piece)), ([, name = "", tag = "Rest"]): readonly [string, Slot] => [
    name,
    Option.getOrElse(Record.get(slots, name), (): Slot => ({ _tag: isInline(tag) ? tag : "Rest" }))
  ])

/** A pattern as written: its text and its own slots. */
type Written = Pick<Grammar.Pattern<unknown>, "pattern" | "slots">

/** The `{name:Tag}` pieces of a pattern whose tag names no inline slot and whose name the spec's `slots` lacks. */
const unknownTags = (pattern: Written): ReadonlyArray<string> =>
  Array.filter(String.split(pattern.pattern, PIECES), (piece) => {
    const [, name = "", tag] = SLOT.exec(piece) ?? []
    return tag !== undefined && !isInline(tag) && !Record.has(pattern.slots ?? {}, name)
  })

/**
 * A literal piece of a pattern as a regex: escaped, with a run of spaces `\s+` between two word characters (a slot
 * counts as one) and `\s*` elsewhere.
 */
const literal = (pieces: ReadonlyArray<string>, i: number): string => {
  const words = String.split(pieces[i] ?? "", /(\s+)/)
  return Array.join(
    Array.map(words, (w, j) => {
      if (!/^\s+$/.test(w)) return RegExp.escape(w)
      const before = words[j - 1] || pieces[i - 1] || ""
      const after = words[j + 1] || pieces[i + 1] || ""
      return /[\w}]$/.test(before) && /^[\w{]/.test(after) ? "\\s+" : "\\s*"
    }),
    ""
  )
}

const NO_ESCAPES: Readonly<Record<string, string>> = {}

/** Each `\x` escape undone: `x` as `escapes` maps it, else `x` itself. */
const unescape = (raw: string, escapes: Readonly<Record<string, string>>): string =>
  escapes === NO_ESCAPES
    ? String.replace(raw, /\\(.)/g, "$1")
    : Array.join(
      Array.map(String.split(raw, /\\(.)/), (piece, i) => (i % 2 === 0 ? piece : escapes[piece] ?? piece)),
      ""
    )

/** A label's text: inside its quotes with its escapes undone when quoted, else as written. */
const unquote = (raw: string): string => (/^".*"$/s.test(raw) ? unescape(String.slice(raw, 1, -1), NO_ESCAPES) : raw)

/** A `Meta` slot's pairs: each `key: value`, the value's quotes taken off (`''` in single ones is a quote). */
const PAIR = /(\w+)\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]*?)\s*(?:,|$)/g
const metaOf = (raw: string): Readonly<Record<string, string>> =>
  Record.fromEntries(
    Array.map(Array.fromIterable(String.matchAll(String.slice(raw, 2, -1), PAIR)), ([, k = "", v = ""]) => [
      k,
      String.startsWith(v, "'") ? String.replace(String.slice(v, 1, -1), /''/g, "'") : unquote(v)
    ])
  )

/** A `List` slot's pieces: cut at each `sep` outside double quotes, each trimmed; none when the text is empty. */
const listOf = (sep: string) => (raw: string): ReadonlyArray<string> => {
  if (raw === "") return []
  const out: Array<string> = []
  let quoted = false
  let from = 0
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]
    if (quoted && c === "\\") i++
    else if (c === "\"") quoted = !quoted
    else if (!quoted && String.startsWith(String.slice(raw, i), sep)) {
      out.push(String.trim(String.slice(raw, from, i)))
      from = i + sep.length
      i = from - 1
    }
  }
  out.push(String.trim(String.slice(raw, from)))
  return out
}

/** A `Shape` slot's value: the first of `of`'s brackets that open and close the text, and the text inside them. */
const shapedOf = (of: Readonly<Record<string, readonly [string, string]>>) => (raw: string): Grammar.Shaped => {
  const fits = ([, [o, c]]: readonly [string, readonly [string, string]]) =>
    String.startsWith(raw, o) && String.endsWith(raw, c) && raw.length >= o.length + c.length
  const [shape, [o, c]] = Option.getOrElse(Array.findFirst(bracketsOf(of), fits), () => ["", ["", ""]] as const)
  return { shape, text: String.slice(raw, o.length, raw.length - c.length) }
}

/** A word as the pattern spells it, matched without case. */
const spelled = (of: ReadonlyArray<string>, raw: string): string => {
  const lower = String.toLowerCase(raw)
  return Option.getOrElse(Array.findFirst(of, (w) => String.toLowerCase(w) === lower), () => raw)
}

/** Text as it is: a function of this module's own, not Function.identity, which every caller shares (parse 0.5%). */
const asIs = (raw: string): string => raw

/**
 * How a slot's matched text reads: a number, a label or quoted text unquoted, a word as the pattern spells it, an arrow
 * as what it stands for, metadata as its pairs, a list as its pieces, a shape as a `Shaped`; else as written.
 */
const reader = (slot: Slot, ic: boolean): Read =>
  Match.valueTags(slot, {
    Number: () => (raw: string) => Number(raw),
    Label: () => unquote,
    Quoted: ({ escapes }) => (raw: string) => unescape(String.slice(raw, 1, -1), escapes ?? NO_ESCAPES),
    Word: ({ of }) => (ic ? (raw: string) => spelled(of, raw) : asIs),
    Arrow: ({ of }) => (raw: string) => of[ic ? spelled(Record.keys(of), raw) : raw] ?? raw,
    Meta: () => metaOf,
    List: ({ sep }) => listOf(sep ?? ","),
    Shape: ({ of }) => shapedOf(of),
    Id: () => asIs,
    Date: () => asIs,
    Rest: () => asIs
  })

const compile = <S, B>(pattern: Grammar.Pattern<S, B>, ic: boolean, semi: boolean): Compiled => {
  const key = (ic ? 2 : 0) + (semi ? 1 : 0)
  const known = compiled.get(pattern)
  const hit = known?.[key]
  if (hit !== undefined) return hit
  const pieces = String.split(pattern.pattern, PIECES)
  const slotted = Array.map(pieces, (piece) => slotOf(pattern.slots ?? {}, piece))
  const body = Array.join(
    Array.map(
      slotted,
      (slot, i) => Option.match(slot, { onNone: () => literal(pieces, i), onSome: ([, s]) => source(s) })
    ),
    ""
  )
  const out: Compiled = {
    regex: new RegExp.RegExp(`^\\s*${body}\\s*${semi ? ";?\\s*" : ""}$`, ic ? "sui" : "su"),
    slots: Array.map(Array.getSomes(slotted), ([name, slot]) => [name, reader(slot, ic)] as const),
    lead: /^[!-~]*/.exec(String.trimStart(Array.headNonEmpty(pieces)))?.[0] ?? ""
  }
  compiled.set(pattern, Object.assign(known ?? [], { [key]: out }))
  return out
}

const frontOf = (s: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> => {
  const front = s["mermaid/front"]
  return Predicate.isObject(front) ? front : {}
}

// pattern-exception: PAT-04 — the reader's line loop (bench: parse, 400 runs, 14.3 ms a run, 16.1 on effect/String)
/* oxlint-disable effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-array */

/** A trimmed line's values by slot name, when the pattern matches it. */
const match = <S, B>(
  pattern: Grammar.Pattern<S, B>,
  line: string,
  ic: boolean,
  semi: boolean
): Option.Option<Grammar.Values> => {
  const { lead, regex, slots } = compile(pattern, ic, semi)
  const head = line.slice(0, lead.length)
  const near = head === lead || (ic && (/[^\0-\x7f]/.test(head) || head.toLowerCase() === lead.toLowerCase()))
  const m = near ? regex.exec(line) : null
  if (m === null) return Option.none()
  const values: Record<string, Grammar.Value> = {}
  slots.forEach(([name, read], i) => {
    const raw = m[i + 1]
    if (raw !== undefined) values[name] = read(raw.trim())
  })
  return Option.some(values)
}

/** Whether a `"` or `{` stays open, respecting `\"`/`\\` escapes and `%%` comments outside quotes. */
const open = (s: string): boolean => {
  if (!s.includes("\"") && !s.includes("{")) return false
  let quoted = false
  let braces = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted && c === "\\") i++
    else if (c === "\"") quoted = !quoted
    else if (!quoted && c === "%" && s[i + 1] === "%") {
      const nl = s.indexOf("\n", i + 2)
      if (nl < 0) break
      i = nl
    } else if (!quoted && c === "{") braces++
    else if (!quoted && c === "}") braces--
  }
  return quoted || braces > 0
}

/** Logical lines: one runs on while a quote or `{` is open, at most 50 lines more. */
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

/** How a read goes besides its spec: whether case matters, and the keywords a `withKeyword` header takes. */
type RunOptions = Grammar.ReadOpts | undefined

/** A logical line's span: from its first non-blank character to the end of its last line. */
const spanOf = (l: Grammar.Line): Span => {
  const col = l.column ?? 1
  return {
    line: l.line,
    column: col + l.text.length - l.text.trimStart().length,
    endLine: l.endLine,
    endColumn: col + (l.text.split("\n").at(-1) ?? "").length
  }
}

/** The header pattern, its keyword slot taking `keywords` instead when a `withKeyword` grammar gives them. */
const headerOf = <S, B>(
  header: Grammar.Pattern<S, B> | undefined,
  keywords: ReadonlyArray<string> | undefined
): Grammar.Pattern<S, B> | undefined =>
  header && keywords ? { ...header, slots: { ...header.slots, kw: { _tag: "Word", of: keywords } } } : header

/**
 * Reads `text` line by line with `spec`: the header on the first line, then for each line the innermost open block's
 * close, dividers and body, a block's open line, and the patterns, in that order. A line nothing reads is a `syntax`
 * problem, and so is a block left open at the end.
 */
const run = <M, S, B>(
  spec: Grammar.BaseSpec<M, S, B>,
  initial: (front: Readonly<Record<string, unknown>>) => S,
  done: (state: S, cx: Grammar.Context<S, B>) => M,
  text: string,
  extra: Record<string, unknown>,
  opts: RunOptions
) => {
  const problems: Array<Problem.Problem> = []
  const spans = new Map<string, Array<Span>>()
  const opened: Array<Grammar.Open<S, B>> = []
  const ic = opts?.ignoreCase ?? spec.ignoreCase === true
  const semi = spec.lines === undefined
  const front = frontOf(extra)
  const head = headerOf(spec.header, opts?.keywords)
  let state = initial(front)
  let span: Span = { line: 1, column: 1, endLine: 1, endColumn: 1 }
  let started = false

  const isClose = (b: Grammar.Block<S, B>, t: string) => {
    const s = t.replace(/\s*;$/, "")
    return s === b.close || (ic && s.toLowerCase() === b.close.toLowerCase())
  }
  const report: Grammar.Report = (p) => void problems.push(p.span ? p : { ...p, span })
  const syntax = (message: string) => report(Problem.make("syntax", "", message))
  const fail: Grammar.Context<S, B>["fail"] = (message, o) => {
    const at = o?.span ?? span
    const more = { severity: "error" as const, span: at, ...(o?.fix === undefined ? {} : { fix: o.fix }) }
    report(Problem.make(o?.code ?? "syntax", "", `line ${at.line}: ${message}`, more))
  }
  const track: Grammar.Context<S, B>["track"] = (coll, i, at = span) => {
    if (i < 0) return
    const list = spans.get(coll) ?? []
    spans.set(coll, list)
    list[i] = at
  }
  /** Gives each element a line added to a collection of the state that line's span, and drops removed ones'. */
  const record = (s: S, at: Span): void => {
    if (!Predicate.isObject(s)) return
    // Record.toEntries, not Object.entries: over parse's 400 runs, 0.1 s against 0.33 to 0.45 s.
    for (const [k, v] of Record.toEntries(s)) {
      if (!Array.isArray(v)) continue
      const list = spans.get(k) ?? []
      spans.set(k, list)
      list.length = Math.min(list.length, v.length)
      for (let i = list.length; i < v.length; i++) list[i] = at
    }
  }
  const enclosing: Grammar.Context<S, B>["enclosing"] = (key, skip = 0) => {
    for (let i = opened.length - 1 - skip; i >= 0; i--) {
      const v = opened[i]?.scope[key]
      if (v !== undefined) return v
    }
    return undefined
  }
  const cx = (): Grammar.Context<S, B> => ({
    blocks: [...opened],
    scope: opened.at(-1)?.scope ?? {},
    enclosing,
    state: extra,
    front,
    report,
    fail,
    track,
    span
  })
  const apply = (next: S | void) => {
    if (next !== undefined) state = next
  }
  const readWith = (p: Grammar.Pattern<S, B>, values: Grammar.Values) => apply(p.read(state, values, cx()))
  const itself = (p: Grammar.Pattern<S, B>) => p
  /** The first of `list` whose pattern (`of`) reads `t`, and what it reads. */
  const first = <P>(
    list: ReadonlyArray<P> | undefined,
    of: (p: P) => Grammar.Pattern<S, B>,
    t: string
  ): Option.Option<{ readonly p: P; readonly values: Grammar.Values }> => {
    for (const p of list ?? []) {
      const values = match(of(p), t, ic, semi)
      if (Option.isSome(values)) return Option.some({ p, values: values.value })
    }
    return Option.none()
  }
  const close = (b: Grammar.Block<S, B>) => {
    if (b.closed) apply(b.closed(state, cx()))
    opened.pop()
  }
  /** Says why no pattern reads `t`: it closes no open block, it divides a block that is not open, or it does not read. */
  const unread = (t: string, line: number): void => {
    const blocks = spec.blocks ?? []
    if (blocks.some((b) => isClose(b, t))) return syntax(`line ${line}: ${t} closes no block`)
    if (blocks.some((b) => Option.isSome(first(b.dividers, itself, t)))) {
      return syntax(`line ${line}: ${t.split(/\s/)[0]} is outside the block that takes it`)
    }
    syntax(`line ${line}: does not read: ${t.slice(0, 80)}`)
  }
  const step = (t: string, line: number): void => {
    const firstLine = !started
    started = true
    if (firstLine && head !== undefined) {
      const header = match(head, t, ic, semi)
      if (Option.isSome(header)) return readWith(head, header.value)
    }
    const top = opened.at(-1)
    if (top && isClose(top.block, t)) return close(top.block)
    const scoped = Option.orElse(first(top?.block.dividers, itself, t), () => first(top?.block.body, itself, t))
    if (Option.isSome(scoped)) return readWith(scoped.value.p, scoped.value.values)
    const block = first(spec.blocks, (b) => b.open, t)
    if (Option.isSome(block)) {
      opened.push({ block: block.value.p, values: block.value.values, line, scope: {} })
      return readWith(block.value.p.open, block.value.values)
    }
    const pattern = first(spec.patterns, itself, t)
    if (Option.isSome(pattern)) return readWith(pattern.value.p, pattern.value.values)
    unread(t, line)
  }

  for (const l of (spec.lines ?? lines)(text)) {
    const t = l.text.trim()
    if (t === "" || t.startsWith("%%")) continue
    span = spanOf(l)
    step(t, l.line)
    record(state, span)
  }
  Array.forEach(Array.reverse(opened), (top) => {
    span = { line: top.line, column: 1, endLine: top.line, endColumn: 1 }
    syntax(`the block opened on line ${top.line} has no ${top.block.close}`)
    close(top.block)
  })
  return { model: done(state, { ...cx(), blocks: [] }), problems, spans }
}

/* oxlint-enable effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-array */

/** A value as a pattern prints it: text as written, a number or boolean as text, anything else as nothing. */
const shown = (u: unknown): string =>
  Predicate.isString(u) ? u : Predicate.isNumber(u) || Predicate.isBoolean(u) ? globalThis.String(u) : ""

/** A slot anywhere in a pattern's text; `split` keeps its name. */
const SLOT_NAMES = /\{([A-Za-z_$][\w$]*)(?::[A-Za-z]+)?\}/

/** A pattern's text with each slot's value in its place. */
const format = <S, B>(p: Grammar.Pattern<S, B>, v: Readonly<Record<string, unknown>>): string =>
  String.trimEnd(
    Array.join(
      Array.map(String.split(p.pattern, SLOT_NAMES), (piece, i) => (i % 2 === 0 ? piece : shown(v[piece]))),
      ""
    )
  )

const writer = (out: Array<string>): Grammar.Writer => {
  let depth = 0
  const at = (d: number) => String.repeat("  ", Math.max(0, d))
  const indent = (body: () => void) => {
    depth++
    body()
    depth--
  }
  return {
    line: (t) => void out.push(`${at(depth)}${t}`),
    divider: (t) => void out.push(`${at(depth - 1)}${t}`),
    indent,
    block: (head, body, close) => {
      out.push(`${at(depth)}${head}`)
      indent(body)
      if (close !== undefined) out.push(`${at(depth)}${close}`)
    }
  }
}

const compileFront = <M>(f: Grammar.FrontSpec<M>) => {
  const sections = typeof f.section === "string" ? [f.section] : f.section
  const primary = sections[0] ?? ""
  return {
    readFront: (m: M, path: string, v: unknown, report: Grammar.Report) =>
      Option.match(
        Option.flatMap(
          Array.findFirst(sections, (s) => String.startsWith(path, `config.${s}.`)),
          (s) => Record.get(f.fields, String.slice(path, s.length + 8))
        ),
        { onNone: () => f.read?.(m, path, v, report), onSome: (field) => field.read(m, v, report, path) }
      ),
    writeFront: (m: M): Readonly<Record<string, unknown>> => {
      const config = Record.getSomes(Record.map(f.fields, (field) => Option.fromUndefinedOr(field.write?.(m))))
      const extra = f.write?.(m) ?? {}
      if (Record.isEmptyRecord(config)) return extra
      const prev = Predicate.isObject(extra["config"]) ? extra["config"] : {}
      const section = Predicate.isObject(prev[primary]) ? prev[primary] : {}
      return { ...extra, config: { ...prev, [primary]: { ...section, ...config } } }
    }
  }
}

/** A model's lines by each pattern's own `print`: the header and the patterns in table order, then the blocks. */
const printed = <M, B>(spec: Grammar.ModelSpec<M, B>, model: M, report: Grammar.Report): Array<string> =>
  Array.appendAll(
    Array.flatMap(
      spec.header ? [spec.header, ...spec.patterns] : spec.patterns,
      (p) => Array.map(p.print?.(model, report) ?? [], (v) => format(p, v))
    ),
    Array.flatMap(
      spec.blocks ?? [],
      (b) => Array.flatMap(b.open.print?.(model, report) ?? [], (v) => [format(b.open, v), b.close])
    )
  )

const printModel = <M, S, B>(spec: Grammar.Spec<M, S, B>, model: M, keyword?: string) => {
  const problems: Array<Problem.Problem> = []
  const report: Grammar.Report = (p) => void problems.push(p)
  const written: Array<string> = []
  if (spec.write) spec.write(model, writer(written), report)
  const out = Array.join(spec.write || "init" in spec ? written : printed(spec, model, report), "\n")
  return {
    text: keyword !== undefined && String.startsWith(out, spec.keyword)
      ? keyword + String.slice(out, spec.keyword.length)
      : out,
    problems
  }
}

/** Every pattern of a spec: the header, the patterns, and each block's open line, dividers and body. */
const patternsOf = (spec: {
  readonly header?: Written | undefined
  readonly patterns: ReadonlyArray<Written>
  readonly blocks?:
    | ReadonlyArray<{
      readonly open: Written
      readonly dividers?: ReadonlyArray<Written> | undefined
      readonly body?: ReadonlyArray<Written> | undefined
    }>
    | undefined
}): ReadonlyArray<Written> => [
  ...(spec.header ? [spec.header] : []),
  ...spec.patterns,
  ...Array.flatMap(spec.blocks ?? [], (b) => [b.open, ...(b.dividers ?? []), ...(b.body ?? [])])
]

/**
 * Compiles a `Grammar.Spec<M, S, B>` into an encapsulated `Grammar<M>`. A pattern that names a slot tag no inline slot
 * has (`{n:Nmber}`) and its `slots` do not define is a mistake in the grammar, not in a text it reads: `make` throws
 * on it, once, where the grammar is made, rather than read the slot as the rest of the line.
 */
export const make = <M, S, B>(spec: Grammar.Spec<M, S, B>): Grammar.Grammar<M> => {
  const unknown = Array.flatMap(patternsOf(spec), (p) => Array.map(unknownTags(p), (tag) => `${tag} in "${p.pattern}"`))
  if (unknown.length > 0) {
    throw new globalThis.Error(
      `grammar ${spec.keyword}: no inline slot is ${Array.join(unknown, ", ")} (inline: ${Array.join(INLINE, ", ")})`
    )
  }
  const f = spec.front && compileFront(spec.front)
  const readFront = f
    ? (m: M, p: string, v: unknown, r: Grammar.Report) => f.readFront(m, p, v, r) ?? spec.readFront?.(m, p, v, r)
    : spec.readFront
  const writeFront = f ? f.writeFront : spec.writeFront
  return {
    [TypeId]: TypeId,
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

/** Reads text, from its front matter when given; the front travels to `init` and patterns as `mermaid/front`. */
export const read = <M>(g: Grammar.Grammar<M>) => (t: string, options?: Grammar.ReadOptions): Grammar.ReadOut<M> =>
  g._read(t, options?.front === undefined ? {} : { "mermaid/front": options.front }, { ignoreCase: g.ignoreCase })

/** Prints a model via `write` (or each pattern's `print` in table order). */
export const print = <M>(g: Grammar.Grammar<M>) => (m: M): Grammar.PrintOut => g._print(m)
