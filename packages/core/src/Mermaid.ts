/**
 * Mermaid text in and out. A reader is a Schema codec from text to a model (`decodeTo`), so decoding checks the
 * model in the same pass and every problem carries its source `span`; encoding writes Mermaid back with front matter.
 *
 * @since 1.0.0
 */
import * as Data from "@effect-diagram/doc/Data"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Grammar from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Yaml from "effect/encoding/Yaml"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"
import * as SchemaGetter from "effect/SchemaGetter"
import * as SchemaIssue from "effect/SchemaIssue"
import * as String from "effect/String"
import { isTooLarge } from "./internal/kits/tags.ts"
import type * as Diagram from "./internal/run/diagramTypes.ts"

type Span = Problem.Span
type Prob = Problem.Problem
/** A text read as a type: the type's name, the model, and what reading found on the way. */
type Read<M> = { readonly type: string; readonly model: M; readonly problems: ReadonlyArray<Prob> }
/** A model written as Mermaid text, and what could not be written. */
type Written = { readonly text: string; readonly problems: ReadonlyArray<Prob> }
type Budget = Partial<Kernel.Limits> | undefined

/**
 * A type's Mermaid reader and writer, and the type itself, so a test can draw what it read. Everything a reader needs
 * is a field of the codec: `Mermaid.read` and `Mermaid.write` read only these, so a copy of a codec, or a wrapper that
 * forwards its fields, reads and writes as it does.
 */
export interface Codec<M> {
  /** Marks a codec: an own field, kept by a copy. */
  readonly _tag: "MermaidCodec"
  /** The type's first word, as Mermaid writes it. */
  readonly keyword: string
  /** Every first word that picks this reader: the keyword, then its aliases. */
  readonly keywords: ReadonlyArray<string>
  /** Whether a first word picks this reader in any case. */
  readonly ignoreCase: boolean
  readonly codec: Schema.Codec<M, string>
  // oxlint-disable-next-line typescript/no-explicit-any -- declared: a test draws with the type, whatever it encodes to
  readonly diagram: Diagram.Diagram<M, any>
  /**
   * Reads a whole Mermaid text as this type, whatever its first word: front matter, directives and body. Past the
   * budget's `maxSource` it fails `too-large`.
   */
  readonly parseBody: (text: string, budget?: Budget) => Result.Result<Read<M>, Problem.DiagramError>
  /** Writes a model as Mermaid text, front matter included (`layout:`, `look:` and the grammar's `writeFront`). */
  readonly printBody: (model: M) => Written
}
/** An object as YAML, JSON and the model hold one. */
type Rec = { readonly [key: string]: unknown }
type Origin = { readonly type: string; readonly span: Span }
type Front = {
  readonly front: Rec
  readonly body: string
  readonly span: Span | undefined
  readonly problems: ReadonlyArray<Prob>
}
type Dirs = {
  readonly config: Rec
  readonly body: string
  readonly origins: Map<string, Origin>
  readonly problems: ReadonlyArray<Prob>
}
const START: Span = { line: 1, column: 1, endLine: 1, endColumn: 1 }
const CORE = ["title", "description", "layout", "look"]
const NEWLINE = /\r?\n/
const FENCE = /^[ \t]*---[ \t]*$/
const DIRECTIVE = /^\s*%%\{/
const BLOCK_SCALAR = /(?:^[^#]*?:\s*|\s*-\s+)[|>][+-]?\d*[+-]?\s*(?:#.*)?$/

const prob = (code: "syntax" | "lossy" | "unsupported", message: string, span?: Span): Prob =>
  Problem.make(code, "", message, { severity: code === "lossy" ? "info" : "error", ...(span ? { span } : {}) })
const failWith = (reason: Problem.Invalid | Problem.Unreadable | Problem.TooLarge) =>
  Result.fail(new Problem.DiagramError({ reason }))
const tooLong = (text: string, budget: Budget) => {
  const { maxSource: max } = Kernel.limits(budget)
  return text.length > max ? failWith(new Problem.TooLarge({ limit: "source", max, actual: text.length })) : undefined
}
const spanOf = (line: number, endLine: number, endColumn: number): Span => ({ line, column: 1, endLine, endColumn })

/** s3-5: folds under-indented multi-line double-quoted YAML values onto one line while preserving valid escapes. */
const foldQuoted = (yaml: string): string => {
  const escapes = /\\(?:["\\/bfnrt0aveN_LP ]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8})|[\\"]/g
  const raw = String.split(yaml, NEWLINE)
  const out: Array<string> = []
  for (let i = 0; i < raw.length; i++) {
    const open = /^(\s*[^\s#"'][^"']*?:\s+)"((?:[^"\\]|\\.)*)$/.exec(raw[i] ?? "")
    const end = open ? Array.findFirstIndex(raw, (l, j) => j > i && /^(?:[^"\\]|\\.)*"\s*$/.test(l)) : Option.none()
    if (!open || Option.isNone(end)) out.push(raw[i] ?? "")
    else {
      const text = String.replace(
        Array.join([open[2] ?? "", ...Array.map(raw.slice(i + 1, end.value + 1), (l) => String.trim(l))], " "),
        /"\s*$/,
        ""
      )
      // pattern-exception: PAT-04 — a lone quote or backslash escaped, an escape kept (no Effect form: String.replace takes no replacer function)
      // oxlint-disable-next-line effecttsgo/prefer-effect-string
      out.push(`${open[1]}"${text.replace(escapes, (m) => (m.length > 1 ? m : `\\${m}`))}"`)
      i = end.value
    }
  }
  return Array.join(out, "\n")
}

/** The lines of the front matter's two fences, the YAML between them not read; undefined for a text with none. */
const fencesOf = (raw: ReadonlyArray<string>): { readonly start: number; readonly end: number } | undefined => {
  const top = Array.findFirstIndex(raw, (l) => String.trim(l) !== "")
  if (Option.isNone(top) || !FENCE.test(raw[top.value] ?? "")) return undefined
  const start = top.value
  let block: number | undefined = undefined
  for (let i = start + 1; i < raw.length; i++) {
    const l = raw[i] ?? ""
    const indent = l.length - String.trimStart(l).length
    if (block !== undefined && (String.trim(l) === "" || indent > block)) continue
    if (FENCE.test(l)) return { start, end: i }
    block = BLOCK_SCALAR.test(l) ? indent : undefined
  }
  return undefined
}

const frontOf = (text: string): Front => {
  const raw = String.split(text, NEWLINE)
  const fences = fencesOf(raw)
  if (fences === undefined) return { front: {}, body: text, span: undefined, problems: [] }
  const { start, end } = fences
  const span = spanOf(start + 1, end + 1, 4)
  const inner = Array.join(raw.slice(start + 1, end), "\n")
  const body = String.repeat("\n", end + 1) + Array.join(raw.slice(end + 1), "\n")
  if (!String.hasNonWhitespace(inner)) return { front: {}, body, span, problems: [] }
  const first = Yaml.parse(inner)
  const parsed = Result.isSuccess(first) ? first : Yaml.parse(foldQuoted(inner))
  if (Result.isFailure(parsed)) {
    return {
      front: {},
      body,
      span,
      problems: [
        prob("syntax", `the front matter does not read: ${Result.isFailure(first) ? first.failure.message : ""}`, span)
      ]
    }
  }
  if (parsed.success == null) return { front: {}, body, span, problems: [] }
  return Predicate.isObject(parsed.success)
    ? { front: parsed.success, body, span, problems: [] }
    : { front: {}, body, span, problems: [prob("syntax", "the front matter must be a YAML mapping", span)] }
}

const setOwn = (o: Record<string, unknown>, k: string, value: unknown) =>
  Object.defineProperty(o, k, { value, writable: true, enumerable: true, configurable: true })

/** Leaf by leaf, `b` over `a`, immune to `__proto__` prototype mutation (S3). */
const deep = (a: Rec, b: Rec): Rec => {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Record.toEntries(a)) setOwn(out, k, v)
  for (const [k, v] of Record.toEntries(b)) {
    const was = Record.has(a, k) ? a[k] : undefined
    setOwn(out, k, Predicate.isObject(was) && Predicate.isObject(v) ? deep(was, v) : v)
  }
  return out
}

const markOrigins = (origins: Map<string, Origin>, v: unknown, path: string, origin: Origin): void => {
  if (!Predicate.isObject(v) || Record.isEmptyRecord(v)) return void origins.set(path, origin)
  for (const [k, child] of Record.toEntries(v)) markOrigins(origins, child, `${path}.${k}`, origin)
}

/** The line that closes the directive opened at line `from`; undefined when none does. */
const closeOf = (raw: ReadonlyArray<string>, from: number): number | undefined => {
  for (let i = from; i < raw.length; i++) if (String.includes(raw[i] ?? "", "}%%")) return i
  return undefined
}

/**
 * The line of a text's first word: the first past the front matter, the directives, the blank lines and the comments.
 * It reads no YAML, so `read` picks a reader by it and leaves the front matter and directives to that reader.
 */
const headOf = (raw: ReadonlyArray<string>): number | undefined => {
  for (let i = (fencesOf(raw)?.end ?? -1) + 1; i < raw.length; i++) {
    const l = raw[i] ?? ""
    if (DIRECTIVE.test(l)) {
      const end = closeOf(raw, i)
      if (end === undefined) return undefined
      i = end
    } else if (String.hasNonWhitespace(l) && !String.startsWith(String.trimStart(l), "%%")) return i
  }
  return undefined
}

/** Single- and multi-line `%%{init}%%`, `%%{initialize}%%`, `%%{wrap}%%` merged into one config record. */
const directives = (body: string): Dirs => {
  let config: Rec = {}
  const origins = new Map<string, Origin>()
  const problems: Array<Prob> = []
  const raw = String.split(body, NEWLINE)
  const out = [...raw]
  for (let i = 0; i < raw.length; i++) {
    if (!DIRECTIVE.test(raw[i] ?? "")) continue
    const close = closeOf(raw, i)
    const end = close ?? raw.length - 1
    const at = spanOf(i + 1, end + 1, (raw[end] ?? "").length + 1)
    const block = Array.join(raw.slice(i, end + 1), "\n")
    out.fill("", i, end + 1)
    i = end
    if (close === undefined) {
      problems.push(prob("syntax", "the directive is not closed", at))
      break
    }
    const m = /^\s*%%\{\s*(\w+)\s*(?::([\s\S]*))?\}%%\s*$/.exec(block)
    const name = m?.[1]
    if (!m || !name) {
      problems.push(prob("syntax", "the directive does not read", at))
      continue
    }
    const type = String.toLowerCase(name)
    if (!["wrap", "init", "initialize"].includes(type)) {
      problems.push(prob("lossy", `the ${type} directive is not kept`, at))
      continue
    }
    const parsed = type === "wrap" ? Result.succeed<unknown>({ wrap: true }) : Yaml.parse(m[2] ?? "")
    if (Result.isFailure(parsed)) {
      problems.push(prob("syntax", `the ${type} directive does not read: ${parsed.failure.message}`, at))
    } else if (!Predicate.isObject(parsed.success)) {
      problems.push(prob("syntax", `the ${type} directive must be a YAML mapping`, at))
    } else {
      markOrigins(origins, parsed.success, "config", { type, span: at })
      config = deep(config, parsed.success)
    }
  }
  return { config, body: Array.join(out, "\n"), origins, problems }
}

const joined = (front: unknown, own: unknown): unknown => {
  if (!Predicate.isObject(front) || !Predicate.isObject(own)) return own ?? front
  const rules = Array.flatMap([front["rules"], own["rules"]], (r) => (Array.isArray(r) ? r : []))
  return { ...front, ...own, ...(rules.length === 0 ? {} : { rules }) }
}
const hasPath = (root: Rec, path: string): boolean =>
  Array.reduce<string, unknown>(
    String.split(path, "."),
    root,
    (c, k) => (Predicate.isObject(c) && Record.has(c, k) ? c[k] : undefined)
  ) !== undefined
const scalar = (
  v: unknown
) => (typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? globalThis.String(v) : v)

/** Pairs a diagram type with its grammar (the type's `mermaid.ts` module does this). */
export const make = <M, E>(diagram: Diagram.Diagram<M, E>, grammar: Grammar.Grammar<M>): Codec<M> => {
  const colls = diagram.collections
  const core = (k: string) =>
    CORE.includes(k) &&
    (!SchemaAST.isObjects(diagram.schema.ast) || Array.some(diagram.schema.ast.propertySignatures, (p) => p.name === k))
  /**
   * The model with the front matter's keys the grammar reads (`readFront`, a leaf at a time) and the core keys the
   * diagram keeps (title, description, layout, look); every other key is reported `lossy`, at the directive it came
   * from when one did.
   */
  const applyFront = (f: Front, d: Dirs, front: Rec, model: M, problems: Array<Prob>) => {
    /** The directives that set a key at or under `p`. */
    const under = (p: string) =>
      Array.map(Array.filter([...d.origins], ([k]) => k === p || String.startsWith(k, `${p}.`)), ([, o]) => o)
    /** Reports the key at `p` not kept: as the front matter's, or as the directive's that set it. */
    const lossy = (p: string) => {
      const o = d.origins.get(p) ?? (hasPath(f.front, p) ? undefined : under(p)[0])
      if (!o) return void problems.push(prob("lossy", `front matter ${p} is not kept`, f.span ?? START))
      const what = p === "config" || (o.type === "wrap" && p === "config.wrap")
        ? `the ${o.type} directive`
        : `the ${o.type} directive's ${String.slice(p, 7)}`
      problems.push(prob("lossy", `${what} is not kept`, o.span))
    }
    /** Whether the grammar reads the leaf `v` at `path`: when it does, the model is what it read. */
    const readLeaf = (v: unknown, path: string): boolean => {
      const at = d.origins.get(path)?.span ?? f.span ?? START
      const report: Grammar.Report = (p) => void problems.push(p.span ? p : { ...p, span: at })
      const next = grammar.readFront?.(model, path, v, report)
      if (next === undefined) return false
      model = next
      return true
    }
    /**
     * Whether the grammar keeps any of `v` at `path`. A mapping is kept apart (each of its keys reported on its own)
     * when the grammar reads some of it, or when it mixes keys from the front matter and directives; else it is kept
     * or lost whole, as its parent says.
     */
    const walk = (v: unknown, path: string): boolean => {
      if (!Predicate.isObject(v) || Record.isEmptyRecord(v)) return readLeaf(v, path)
      const kept = Array.map(Record.toEntries(v), ([k, c]) => [`${path}.${k}`, walk(c, `${path}.${k}`)] as const)
      const sub = under(path)
      const mixed = sub.length > 0 &&
        (hasPath(f.front, path) || new Set(Array.map(sub, (o) => `${o.type}:${o.span.line}`)).size > 1)
      const split = Array.some(kept, ([, r]) => r) || mixed
      if (!split) return false
      for (const [p, r] of kept) {
        if (!r) lossy(p)
      }
      return true
    }
    for (const [k, v] of Record.toEntries(front)) {
      if (!core(k) && (CORE.includes(k) || !walk(v, k))) lossy(k)
    }
    const own: Rec = Predicate.isObject(model) ? model : {}
    const doc: Record<string, unknown> = { ...own }
    for (const k of ["title", "description"] as const) {
      if (core(k) && Record.has(front, k) && front[k] !== undefined && own[k] === undefined) {
        doc[k] = scalar(front[k])
      }
    }
    for (const k of ["layout", "look"] as const) {
      if (core(k) && Record.has(front, k) && front[k] !== undefined) doc[k] = joined(front[k], own[k])
    }
    return doc
  }
  const read = (text: string, budget: Budget): Result.Result<Read<M>, Problem.DiagramError> => {
    const long = tooLong(text, budget)
    if (long) return long
    const f = frontOf(text)
    const d = directives(f.body)
    const cfg = Record.has(f.front, "config") ? f.front["config"] : undefined
    const front = Record.isEmptyRecord(d.config)
      ? f.front
      : { ...f.front, config: deep(Predicate.isObject(cfg) ? cfg : {}, d.config) }
    const r = Grammar.read(grammar)(d.body, { front })
    const problems = [...f.problems, ...d.problems, ...r.problems]
    const doc = applyFront(f, d, front, r.model, problems)
    const inspected = Data.inspect(diagram.schema, doc, { budget })
    if (Result.isFailure(inspected)) return Result.fail(inspected.failure)
    const unreadable = Array.some(problems, Problem.isError)
    const checked = inspected.success
    for (const p of checked.problems) {
      const [key = "", id = ""] = Option.getOrElse(Part.tokens(p.at), () => [])
      const i = Part.indexOf(colls, doc, key, id)
      const at = p.span ?? r.spans.get(key)?.[i >= 0 ? i : /^\d+$/.test(id) ? Number(id) : -1] ??
        (CORE.includes(key) ? f.span : undefined)
      problems.push(at ? { ...p, span: at } : p)
    }
    const errors = Array.filter(problems, Problem.isError)
    if (errors.length === 0 && checked.model !== undefined) {
      return Result.succeed({ type: diagram.name, model: checked.model, problems })
    }
    const [first = Problem.make("wrong-value", "", "the model did not decode", { severity: "error" }), ...rest] = errors
    return failWith(new (unreadable ? Problem.Unreadable : Problem.Invalid)({ problems: [first, ...rest] }))
  }
  const write = (model: M): Written => {
    const body = Grammar.print(grammar)(model)
    const own: Rec = Predicate.isObject(model) ? model : {}
    const given: Record<string, unknown> = { ...grammar.writeFront?.(model) }
    for (const k of ["layout", "look"]) if (own[k] !== undefined && !(k in given)) given[k] = own[k]
    const front = Record.filter(given, Predicate.isNotUndefined)
    const yaml = Record.isEmptyRecord(front) ? Result.succeed("") : Yaml.stringify(front)
    const problems = [...body.problems]
    if (Result.isFailure(yaml)) {
      problems.push(prob("unsupported", `the front matter does not write: ${yaml.failure.message}`))
    }
    const head = Result.isSuccess(yaml) && yaml.success !== "" ? `---\n${yaml.success}---\n` : ""
    const pad = String.repeat("\n", String.split(head, "\n").length - 1)
    for (const p of Grammar.read(grammar)(pad + body.text, { front }).problems) {
      if (Problem.isError(p)) problems.push(prob("unsupported", `Mermaid would not read this back: ${p.message}`))
    }
    return { text: `${head}${body.text}\n`, problems }
  }
  const issue = (message: string, code: string, input: unknown) =>
    new SchemaIssue.InvalidValue({ message, "diagram/code": code }, input)
  const codec: Schema.Codec<M, string> = Schema.String.pipe(Schema.decodeTo(Schema.toType(diagram.schema), {
    decode: SchemaGetter.transformEffect((text: string) => {
      const r = read(text, undefined)
      if (Result.isSuccess(r)) return Effect.succeed(r.success.model)
      const why = r.failure.reason
      const [msg, code] = isTooLarge(why)
        ? [`${why.actual} ${why.limit}, past ${why.max}`, "too-large"]
        : [Array.join(Array.map(why.problems, (p) => p.message), "; "), why.problems[0].code]
      return Effect.fail(issue(msg, code, text))
    }),
    encode: SchemaGetter.transformEffect((model: M) => {
      const w = write(model)
      return Option.match(Array.findFirst(w.problems, Problem.isError), {
        onNone: () => Effect.succeed(w.text),
        onSome: (error) => Effect.fail(issue(error.message, error.code, model))
      })
    })
  }))
  return {
    _tag: "MermaidCodec",
    keyword: grammar.keyword,
    keywords: [grammar.keyword, ...(grammar.aliases ?? [])],
    ignoreCase: grammar.ignoreCase === true,
    codec,
    diagram,
    parseBody: read,
    printBody: write
  }
}

// oxlint-disable-next-line typescript/no-explicit-any -- declared: one read takes every type's codec
type Codecs = ReadonlyArray<Codec<any>>
/** Picks the codec a text's first word names. */
type ReaderOf = (word: string) => Option.Option<Codec<unknown>>

/**
 * The reader for a text's first word: the first of `codecs` with a keyword that is the word or, for a grammar that
 * ignores case, the word in any case. A text costs two lookups, not a scan of every codec's keywords.
 */
const dispatch = (codecs: Codecs): ReaderOf => {
  // Each keyword's first codec: as written, and lowercased for the grammars that ignore case.
  const exact = new Map<string, number>()
  const folded = new Map<string, number>()
  Array.forEach(codecs, (x, i) => {
    for (const k of x.keywords) {
      if (!exact.has(k)) exact.set(k, i)
      const lower = String.toLowerCase(k)
      if (x.ignoreCase && !folded.has(lower)) folded.set(lower, i)
    }
  })
  return (word) => {
    const i = Math.min(exact.get(word) ?? Infinity, folded.get(String.toLowerCase(word)) ?? Infinity)
    return i === Infinity ? Option.none() : Option.fromNullishOr(codecs[i])
  }
}

/** Each list's dispatch, with the codecs it was built from. */
const dispatches = /*#__PURE__*/ new WeakMap<Codecs, { readonly codecs: Codecs; readonly readerOf: ReaderOf }>()

/**
 * The dispatch of a list, built once while the list holds the same codecs: one changed in place since is built again,
 * so the cache only saves work (PAT-19).
 */
const readerFor = (codecs: Codecs): ReaderOf => {
  const known = dispatches.get(codecs)
  if (known?.codecs.length === codecs.length && Array.every(known.codecs, (c, i) => c === codecs[i])) {
    return known.readerOf
  }
  const held = [...codecs]
  const readerOf = dispatch(held)
  dispatches.set(codecs, { codecs: held, readerOf })
  return readerOf
}

/**
 * Reads any supported Mermaid text: detects the type from its first keyword (or alias). The codecs are taken as they
 * are when `read` is given them.
 */
export const read = (
  // oxlint-disable-next-line typescript/no-explicit-any -- declared: one read takes every type's codec
  codecs: ReadonlyArray<Codec<any>>
) => {
  const readerOf = readerFor(codecs)
  return (
    text: string,
    options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
  ): Result.Result<Read<unknown>, Problem.DiagramError> => {
    const long = tooLong(text, options?.budget)
    if (long) return long
    const raw = String.split(text, NEWLINE)
    const at = headOf(raw)
    const line = at === undefined ? "" : raw[at] ?? ""
    const word = /^[\w-]+/.exec(String.trim(line))?.[0] ?? ""
    const reader = readerOf(word)
    if (Option.isSome(reader)) return reader.value.parseBody(text, options?.budget)
    if (at === undefined) {
      // No reader takes the text, so what its front matter and directives say is read here.
      const f = frontOf(text)
      const [first, ...rest] = Array.filter([...f.problems, ...directives(f.body).problems], Problem.isError)
      if (first !== undefined) return failWith(new Problem.Unreadable({ problems: [first, ...rest] }))
    }
    const span = at === undefined ? START : spanOf(at + 1, at + 1, line.length + 1)
    return failWith(
      new Problem.Unreadable({
        problems: [
          prob("syntax", word === "" ? "the text names no diagram type" : `no reader here takes ${word}`, span)
        ]
      })
    )
  }
}

/** Writes a model back to Mermaid, front matter included (`layout:`, `look:` and `writeFront`). */
export const write = <M>(codec: Codec<M>) => (model: M): Written => codec.printBody(model)
