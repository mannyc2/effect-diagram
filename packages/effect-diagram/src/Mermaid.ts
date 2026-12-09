/**
 * Mermaid text in and out. A reader is a Schema codec from text to a model (`decodeTo`), so decoding checks the
 * model in the same pass and every problem carries its source `span`; encoding writes Mermaid back with front matter.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import * as Yaml from "effect/encoding/Yaml"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as SchemaIssue from "effect/SchemaIssue"
import * as Data from "./Data.ts"
import type * as Grammar from "./Grammar.ts"
import * as Plain from "./internal/formats/grammar.ts"
import type * as Diagram from "./internal/run/diagramTypes.ts"
import * as Kernel from "./Kernel.ts"
import * as Part from "./Part.ts"
import * as Problem from "./Problem.ts"

/** A type's Mermaid reader and writer, and the type itself, so a test can draw what it read. */
export interface Codec<M> {
  readonly keyword: string
  readonly codec: Schema.Codec<M, string>
  // oxlint-disable-next-line typescript/no-explicit-any -- declared: a test draws with the type, whatever it encodes to
  readonly diagram: Diagram.Diagram<M, any>
}

type Span = Problem.Span
type Prob = Problem.Problem
type Read<M> = { readonly type: string; readonly model: M; readonly problems: ReadonlyArray<Prob> }
type Written = { readonly text: string; readonly problems: ReadonlyArray<Prob> }
type Budget = Partial<Kernel.Limits> | undefined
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
interface Internals {
  readonly keywords: ReadonlyArray<string>
  readonly ignoreCase: boolean
  read(front: Front, dirs: Dirs, budget: Budget): Result.Result<Read<unknown>, Problem.DiagramError>
  write(model: unknown): Written
}

const internals = /*#__PURE__*/ new WeakMap<object, Internals>()
const START: Span = { line: 1, column: 1, endLine: 1, endColumn: 1 }
const CORE = ["title", "description", "layout", "look"]
const FENCE = /^[ \t]*---[ \t]*$/
const BLOCK_SCALAR = /(?:^[^#]*?:\s*|\s*-\s+)[|>][+-]?\d*[+-]?\s*(?:#.*)?$/
const YAML_ESC = /\\(?:["\\/bfnrt0aveN_LP ]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8})|[\\"]/g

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
  const raw = yaml.split(/\r?\n/)
  const out: Array<string> = []
  for (let i = 0; i < raw.length; i++) {
    const open = /^(\s*[^\s#"'][^"']*?:\s+)"((?:[^"\\]|\\.)*)$/.exec(raw[i] ?? "")
    const end = open ? raw.findIndex((l, j) => j > i && /^(?:[^"\\]|\\.)*"\s*$/.test(l)) : -1
    if (!open || end < 0) out.push(raw[i] ?? "")
    else {
      const text = [open[2], ...raw.slice(i + 1, end + 1).map((l) => l.trim())].join(" ").replace(/"\s*$/, "")
      out.push(`${open[1]}"${text.replace(YAML_ESC, (m) => (m.length > 1 ? m : `\\${m}`))}"`)
      i = end
    }
  }
  return out.join("\n")
}

const frontOf = (text: string): Front => {
  const raw = text.split(/\r?\n/)
  const start = raw.findIndex((l) => l.trim() !== "")
  if (start < 0 || !FENCE.test(raw[start] ?? "")) return { front: {}, body: text, span: undefined, problems: [] }
  let [block, end]: [number | undefined, number] = [undefined, -1]
  for (let i = start + 1; i < raw.length && end < 0; i++) {
    const l = raw[i] ?? ""
    const indent = l.length - l.trimStart().length
    if (block !== undefined && (l.trim() === "" || indent > block)) continue
    block = BLOCK_SCALAR.test(l) ? indent : undefined
    if (FENCE.test(l)) end = i
  }
  if (end < 0) return { front: {}, body: text, span: undefined, problems: [] }
  const [span, inner, body] = [
    spanOf(start + 1, end + 1, 4),
    raw.slice(start + 1, end).join("\n"),
    "\n".repeat(end + 1) + raw.slice(end + 1).join("\n")
  ]
  if (inner.trim() === "") return { front: {}, body, span, problems: [] }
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
  for (const [k, v] of Object.entries(a)) setOwn(out, k, v)
  for (const [k, v] of Object.entries(b)) {
    const was = Object.hasOwn(a, k) ? a[k] : undefined
    setOwn(out, k, Predicate.isObject(was) && Predicate.isObject(v) ? deep(was, v) : v)
  }
  return out
}

const markOrigins = (origins: Map<string, Origin>, v: unknown, path: string, origin: Origin): void => {
  if (!Predicate.isObject(v) || Object.keys(v).length === 0) return void origins.set(path, origin)
  for (const [k, child] of Object.entries(v)) markOrigins(origins, child, `${path}.${k}`, origin)
}

/** Single- and multi-line `%%{init}%%`, `%%{initialize}%%`, `%%{wrap}%%` merged into one config record. */
const directives = (body: string): Dirs => {
  let config: Rec = {}
  const origins = new Map<string, Origin>()
  const problems: Array<Prob> = []
  const raw = body.split(/\r?\n/)
  const out = [...raw]
  for (let i = 0; i < raw.length; i++) {
    if (!/^\s*%%\{/.test(raw[i] ?? "")) continue
    let j = i
    while (j < raw.length && !(raw[j] ?? "").includes("}%%")) j++
    const closed = j < raw.length
    const end = closed ? j : raw.length - 1
    const at = spanOf(i + 1, end + 1, (raw[end] ?? "").length + 1)
    const block = raw.slice(i, end + 1).join("\n")
    out.fill("", i, end + 1)
    i = end
    if (!closed) {
      problems.push(prob("syntax", "the directive is not closed", at))
      break
    }
    const m = /^\s*%%\{\s*(\w+)\s*(?::([\s\S]*))?\}%%\s*$/.exec(block)
    const type = m?.[1]?.toLowerCase()
    if (!m || !type) {
      problems.push(prob("syntax", "the directive does not read", at))
      continue
    }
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
  return { config, body: out.join("\n"), origins, problems }
}

const joined = (front: unknown, own: unknown): unknown => {
  if (!Predicate.isObject(front) || !Predicate.isObject(own)) return own ?? front
  const rules = [front["rules"], own["rules"]].flatMap((r) => (Array.isArray(r) ? r : []))
  return { ...front, ...own, ...(rules.length === 0 ? {} : { rules }) }
}
const hasPath = (root: Rec, path: string): boolean =>
  path.split(".").reduce<unknown>((c, k) => (Predicate.isObject(c) && Object.hasOwn(c, k) ? c[k] : undefined), root) !==
    undefined
const scalar = (
  v: unknown
) => (typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : v)

/** Pairs a diagram type with its grammar (the type's `mermaid.ts` module does this). */
export const make = <M, E>(diagram: Diagram.Diagram<M, E>, grammar: Grammar.Grammar<M>): Codec<M> => {
  const colls = diagram.collections
  const core = (k: string) =>
    CORE.includes(k) && (diagram.ast._tag !== "Objects" || diagram.ast.propertySignatures.some((p) => p.name === k))
  const applyFront = (f: Front, d: Dirs, front: Rec, model: M, problems: Array<Prob>) => {
    const under = (p: string) => [...d.origins].filter(([k]) => k === p || k.startsWith(`${p}.`)).map(([, o]) => o)
    const lossy = (p: string) => {
      const o = d.origins.get(p) ?? (hasPath(f.front, p) ? undefined : under(p)[0])
      if (!o) return void problems.push(prob("lossy", `front matter ${p} is not kept`, f.span ?? START))
      const what = p === "config" || (o.type === "wrap" && p === "config.wrap")
        ? `the ${o.type} directive`
        : `the ${o.type} directive's ${p.slice(7)}`
      problems.push(prob("lossy", `${what} is not kept`, o.span))
    }
    const walk = (v: unknown, path: string): boolean => {
      const at = d.origins.get(path)?.span ?? f.span ?? START
      const report: Grammar.Report = (p) => void problems.push(p.span ? p : { ...p, span: at })
      if (!Predicate.isObject(v) || Object.keys(v).length === 0) {
        const next = grammar.readFront?.(model, path, v, report)
        return next !== undefined && ((model = next), true)
      }
      const kept = Object.entries(v).map(([k, c]) => [`${path}.${k}`, walk(c, `${path}.${k}`)] as const)
      const sub = under(path)
      const mixed = sub.length > 0 &&
        (hasPath(f.front, path) || new Set(sub.map((o) => `${o.type}:${o.span.line}`)).size > 1)
      const split = kept.some(([, r]) => r) || mixed
      if (split) { for (const [p, r] of kept) if (!r) lossy(p) }
      return split
    }
    for (const [k, v] of Object.entries(front)) if (!core(k) && (CORE.includes(k) || !walk(v, k))) lossy(k)
    const own: Rec = Predicate.isObject(model) ? model : {}
    const doc: Record<string, unknown> = { ...own }
    for (const k of ["title", "description"] as const) {
      if (core(k) && Object.hasOwn(front, k) && front[k] !== undefined && own[k] === undefined) {
        doc[k] = scalar(front[k])
      }
    }
    for (const k of ["layout", "look"] as const) {
      if (core(k) && Object.hasOwn(front, k) && front[k] !== undefined) doc[k] = joined(front[k], own[k])
    }
    return doc
  }
  const read = (f: Front, d: Dirs, budget: Budget): Result.Result<Read<M>, Problem.DiagramError> => {
    const cfg = Object.hasOwn(f.front, "config") ? f.front["config"] : undefined
    const front = Object.keys(d.config).length === 0
      ? f.front
      : { ...f.front, config: deep(Predicate.isObject(cfg) ? cfg : {}, d.config) }
    const r = Plain.read(grammar)(d.body, { "mermaid/front": front })
    const problems = [...f.problems, ...d.problems, ...r.problems]
    const doc = applyFront(f, d, front, r.model, problems)
    const inspected = Data.inspect(diagram, doc, { budget })
    if (Result.isFailure(inspected)) return Result.fail(inspected.failure)
    const unreadable = problems.some(Problem.isError)
    const checked = inspected.success
    for (const p of checked.problems) {
      const [key = "", id = ""] = Option.getOrElse(Part.tokens(p.at), () => [])
      const i = Part.indexOf(colls, doc, key, id)
      const at = p.span ?? r.spans.get(key)?.[i >= 0 ? i : /^\d+$/.test(id) ? Number(id) : -1] ??
        (CORE.includes(key) ? f.span : undefined)
      problems.push(at ? { ...p, span: at } : p)
    }
    const errors = problems.filter(Problem.isError)
    if (errors.length === 0 && checked.model !== undefined) {
      return Result.succeed({ type: diagram.name, model: checked.model, problems })
    }
    const [first = Problem.make("wrong-value", "", "the model did not decode", { severity: "error" }), ...rest] = errors
    return failWith(new (unreadable ? Problem.Unreadable : Problem.Invalid)({ problems: [first, ...rest] }))
  }
  const write = (model: M): Written => {
    const body = Plain.print(grammar)(model)
    const own: Rec = Predicate.isObject(model) ? model : {}
    const front: Record<string, unknown> = { ...grammar.writeFront?.(model) }
    for (const k of ["layout", "look"]) if (own[k] !== undefined && !(k in front)) front[k] = own[k]
    for (const k in front) if (front[k] === undefined) delete front[k]
    const yaml = Object.keys(front).length === 0 ? Result.succeed("") : Yaml.stringify(front)
    const problems = [...body.problems]
    if (Result.isFailure(yaml)) {
      problems.push(prob("unsupported", `the front matter does not write: ${yaml.failure.message}`))
    }
    const head = Result.isSuccess(yaml) && yaml.success !== "" ? `---\n${yaml.success}---\n` : ""
    const pad = "\n".repeat(head.split("\n").length - 1)
    for (const p of Plain.read(grammar)(pad + body.text, { "mermaid/front": front }).problems) {
      if (Problem.isError(p)) problems.push(prob("unsupported", `Mermaid would not read this back: ${p.message}`))
    }
    return { text: `${head}${body.text}\n`, problems }
  }
  const issue = (message: string, code: string, input: unknown) =>
    new SchemaIssue.InvalidValue({ message, "diagram/code": code }, input)
  const codec: Schema.Codec<M, string> = Schema.String.pipe(Schema.decodeTo(Schema.toType(diagram), {
    decode: SchemaGetter.transformEffect((text: string) => {
      const f = frontOf(text)
      const r = tooLong(text, undefined) ?? read(f, directives(f.body), undefined)
      if (Result.isSuccess(r)) return Effect.succeed(r.success.model)
      const why = r.failure.reason
      const [msg, code] = why._tag === "TooLarge"
        ? [`${why.actual} ${why.limit}, past ${why.max}`, "too-large"]
        : [why.problems.map((p) => p.message).join("; "), why.problems[0].code]
      return Effect.fail(issue(msg, code, text))
    }),
    encode: SchemaGetter.transformEffect((model: M) => {
      const w = write(model)
      const error = w.problems.find(Problem.isError)
      return error ? Effect.fail(issue(error.message, error.code, model)) : Effect.succeed(w.text)
    })
  }))
  const out: Codec<M> = { keyword: grammar.keyword, codec, diagram }
  internals.set(out, {
    keywords: [grammar.keyword, ...(grammar.aliases ?? [])],
    ignoreCase: grammar.ignoreCase === true,
    read,
    write
  })
  return out
}

/** Reads any supported Mermaid text: detects the type from its first keyword (or alias). */
export const read = (
  // oxlint-disable-next-line typescript/no-explicit-any -- declared: one read takes every type's codec
  codecs: ReadonlyArray<Codec<any>>
) =>
(
  text: string,
  options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
): Result.Result<Read<unknown>, Problem.DiagramError> => {
  const long = tooLong(text, options?.budget)
  if (long) return long
  const f = frontOf(text)
  const d = directives(f.body)
  const ls = d.body.split("\n")
  const at = ls.findIndex((l) => l.trim() !== "" && !l.trim().startsWith("%%"))
  const word = /^[\w-]+/.exec(ls[at]?.trim() ?? "")?.[0] ?? ""
  for (const codec of codecs) {
    const inside = internals.get(codec)
    const takes = (k: string) => k === word || (inside?.ignoreCase === true && k.toLowerCase() === word.toLowerCase())
    if (inside?.keywords.some(takes) === true) return inside.read(f, d, options?.budget)
  }
  const prior = [...f.problems, ...d.problems].filter(Problem.isError)
  if (at < 0 && prior[0] !== undefined) {
    return failWith(new Problem.Unreadable({ problems: [prior[0], ...prior.slice(1)] }))
  }
  const span = at < 0 ? START : spanOf(at + 1, at + 1, (ls[at] ?? "").length + 1)
  return failWith(
    new Problem.Unreadable({
      problems: [prob("syntax", word === "" ? "the text names no diagram type" : `no reader here takes ${word}`, span)]
    })
  )
}

/** Writes a model back to Mermaid, front matter included (`layout:`, `look:` and `writeFront`). */
export const write = <M>(codec: Codec<M>) => (model: M): Written =>
  internals.get(codec)?.write(model) ?? { text: "", problems: [prob("unsupported", "not a codec Mermaid.make made")] }
