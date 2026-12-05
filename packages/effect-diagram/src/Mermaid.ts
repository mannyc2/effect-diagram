/**
 * Mermaid text in and out. A reader is a Schema codec from text to a model (`decodeTo`), so decoding checks the
 * model in the same pass and every problem carries the `span` it came from; encoding writes Mermaid back.
 * Layout settings and look overrides travel in front matter (`layout:`, `look:`), so a hand-tuned diagram
 * round-trips. What Mermaid cannot hold is reported as `lossy`, never dropped silently.
 *
 * Readers are written with `Grammar` tables. A full reader runs to hundreds of lines: sequence took s2 349 lines to
 * read and 97 to write, and flowchart's statement language took s0 752 lines with its writer.
 *
 * A grammar builds the model as its Schema encodes it, which for every built-in type is the model itself; the
 * problems a read returns (their fixes included) are built here, where text is read, never on the draw path.
 *
 * Sources: d1 (readers as decodeTo codecs with source spans, front matter), d2 (grammar tables that read and
 * write), d4 (`lossy`), d3 (detect the type from the first line).
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import * as Yaml from "effect/encoding/Yaml"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as SchemaIssue from "effect/SchemaIssue"
import type * as Diagram from "./Diagram.ts"
import type * as Grammar from "./Grammar.ts"
import * as Check from "./internal/check.ts"
import * as Plain from "./internal/grammar.ts"
import * as Keys from "./internal/keys.ts"
import * as Run from "./internal/run.ts"
import type * as Kernel from "./Kernel.ts"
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
type Budget = Partial<Run.Limits> | undefined

/** Text cut at its front matter: the parsed record, the body with blank lines in its place, and their problems. */
interface Front {
  readonly front: Keys.Rec
  readonly body: string
  readonly span: Span | undefined
  readonly problems: ReadonlyArray<Prob>
}

/** What `make` keeps for `read` and `write`. Methods, so one map holds every type's. */
interface Internals {
  readonly keywords: ReadonlyArray<string>
  readonly ignoreCase: boolean
  read(front: Front, budget: Budget): Result.Result<Read<unknown>, Problem.DiagramError>
  write(model: unknown): Written
}

const internals = /*#__PURE__*/ new WeakMap<object, Internals>()

const START: Span = { line: 1, column: 1, endLine: 1, endColumn: 1 }
const CLOSES = /^(?:[^"\\]|\\.)*"\s*$/

const problem = (code: "syntax" | "lossy" | "unsupported", message: string, span?: Span): Prob => ({
  code,
  severity: code === "lossy" ? "info" : "error",
  at: "",
  message,
  ...(span ? { span } : {})
})

const failWith = (reason: Problem.Invalid | Problem.Unreadable | Problem.TooLarge) =>
  Result.fail(new Problem.DiagramError({ reason }))

/** Text past `maxSource`, refused before parsing. */
const tooLong = (text: string, budget: Budget) => {
  const { maxSource: max } = Run.limits(budget)
  return text.length > max ? failWith(new Problem.TooLarge({ limit: "source", max, actual: text.length })) : undefined
}

/**
 * s3-5: Mermaid takes a double-quoted value whose lines are less indented than YAML allows (the docs' gantt sampler
 * has one); a refused front matter is read once more with such values folded onto one line.
 */
const foldQuoted = (yaml: string): string => {
  const lines = yaml.split("\n")
  const out: Array<string> = []
  for (let i = 0; i < lines.length; i++) {
    const open = /^(\s*[^\s#"'][^"']*?:\s+)"((?:[^"\\]|\\.)*)$/.exec(lines[i] ?? "")
    const end = open === null ? -1 : lines.findIndex((l, j) => j > i && CLOSES.test(l))
    if (open === null || end < 0) out.push(lines[i] ?? "")
    else {
      const text = [open[2], ...lines.slice(i + 1, end + 1).map((l) => l.trim())].join(" ").replace(/"\s*$/, "")
      out.push(`${open[1]}"${text.replace(/\\./g, " ").replace(/[\\"]/g, "\\$&")}"`)
      i = end
    }
  }
  return out.join("\n")
}

const frontOf = (text: string): Front => {
  const m = /^\s*---[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*---[ \t]*(?:\r?\n|$)/.exec(text)
  if (m === null) return { front: {}, body: text, span: undefined, problems: [] }
  const lines = m[0].split("\n").length - 1
  const span = { line: 1, column: 1, endLine: lines, endColumn: 4 }
  const body = "\n".repeat(lines) + text.slice(m[0].length)
  const first = Yaml.parse(m[1] ?? "")
  const parsed = Result.isSuccess(first) ? first : Yaml.parse(foldQuoted(m[1] ?? ""))
  if (Result.isSuccess(parsed)) {
    return { front: Keys.isRec(parsed.success) ? parsed.success : {}, body, span, problems: [] }
  }
  const message = `the front matter does not read: ${Result.isFailure(first) ? first.failure.message : ""}`
  return { front: {}, body, span, problems: [problem("syntax", message, span)] }
}

/** Leaf by leaf, `b` over `a`. */
const deep = (a: Keys.Rec, b: Keys.Rec): Keys.Rec => {
  const out: Record<string, unknown> = { ...a }
  for (const [k, v] of Object.entries(b)) {
    const was = a[k]
    out[k] = Keys.isRec(was) && Keys.isRec(v) ? deep(was, v) : v
  }
  return out
}

/** `%%{init}%%`, `%%{initialize}%%` and `%%{wrap}%%` as one config record, later over earlier; the first one's span. */
const directives = (body: string) => {
  let config: Keys.Rec = {}
  const problems: Array<Problem.Problem> = []
  let [span, first]: [Span | undefined, string | undefined] = [undefined, undefined]
  body.split(/\r?\n/).forEach((line, i) => {
    const m = /^\s*%%\{\s*(\w+)\s*(?::([\s\S]*))?\}%%\s*$/.exec(line)
    const type = m?.[1]?.toLowerCase()
    if (m === null || type === undefined) return
    const at = { line: i + 1, column: 1, endLine: i + 1, endColumn: line.length + 1 }
    if (!["wrap", "init", "initialize"].includes(type)) {
      return void problems.push(problem("lossy", `the ${type} directive is not kept`, at))
    }
    const parsed = type === "wrap" ? Result.succeed({ wrap: true }) : Yaml.parse(m[2] ?? "")
    if (Result.isFailure(parsed)) {
      problems.push(problem("syntax", `the ${type} directive does not read: ${parsed.failure.message}`, at))
    } else if (Keys.isRec(parsed.success)) {
      if (span === undefined) [span, first] = [at, type]
      config = deep(config, parsed.success)
    }
  })
  return { config, type: first, span, problems }
}

/** Front `layout:` or `look:` under the text's own, their rules joined, the front's first. */
const joined = (front: unknown, own: unknown): unknown => {
  if (!Keys.isRec(front) || !Keys.isRec(own)) return own ?? front
  const rules = [front["rules"], own["rules"]].flatMap((r) => (Array.isArray(r) ? r : []))
  return { ...front, ...own, ...(rules.length === 0 ? {} : { rules }) }
}

const CORE = ["title", "description", "layout", "look"]

/** Pairs a diagram type with its grammar (the type's `mermaid.ts` module does this). */
export const make = <M, E>(diagram: Diagram.Diagram<M, E>, grammar: Grammar.Grammar<M>): Codec<M> => {
  const catalog = Part.catalog(diagram)
  const colls = Keys.collsOf(catalog)
  const core = (k: string) =>
    CORE.includes(k) && (diagram.ast._tag !== "Objects" || diagram.ast.propertySignatures.some((p) => p.name === k))
  /** Applies front matter and directive config onto the parsed model, reporting unread branches as `lossy`. */
  const applyFront = (f: Front, d: ReturnType<typeof directives>, front: Keys.Rec, model: M, problems: Array<Prob>) => {
    const span = f.span ?? d.span ?? START
    const report: Grammar.Report = (p) => void problems.push(p.span ? p : { ...p, span })
    const lossy = (path: string) => {
      const what = !f.span && d.type
        ? `the ${d.type} directive${path === "config" ? "" : `'s ${path.slice(7)}`}`
        : `front matter ${path}`
      problems.push(problem("lossy", `${what} is not kept`, span))
    }
    /** Each leaf (an array or an empty record is one) to `readFront`; a read branch's unread children are lossy. */
    const walk = (value: unknown, path: string): boolean => {
      if (!Keys.isRec(value) || Object.keys(value).length === 0) {
        const next = grammar.readFront?.(model, path, value, report)
        model = next ?? model
        return next !== undefined
      }
      const kept = Object.entries(value).map(([k, v]) => ({ path: `${path}.${k}`, read: walk(v, `${path}.${k}`) }))
      const some = kept.some((c) => c.read)
      if (some) { for (const c of kept) if (!c.read) lossy(c.path) }
      return some
    }
    for (const [key, value] of Object.entries(front)) {
      if (!core(key) && (CORE.includes(key) || !walk(value, key))) lossy(key)
    }
    const own: Keys.Rec = Keys.isRec(model) ? model : {}
    const doc: Record<string, unknown> = { ...own }
    if (core("title") && typeof front["title"] === "string" && own["title"] === undefined) doc["title"] = front["title"]
    if (core("description") && typeof front["description"] === "string") doc["description"] = front["description"]
    for (const k of ["layout", "look"]) if (core(k) && front[k] !== undefined) doc[k] = joined(front[k], own[k])
    return doc
  }
  const read = (f: Front, budget: Budget): Result.Result<Read<M>, Problem.DiagramError> => {
    const d = directives(f.body)
    const config = f.front["config"]
    const front = Object.keys(d.config).length === 0
      ? f.front
      : { ...f.front, config: deep(Keys.isRec(config) ? config : {}, d.config) }
    const r = Plain.read(grammar)(f.body, { "mermaid/front": front })
    const problems = [...f.problems, ...d.problems, ...r.problems]
    const doc = applyFront(f, d, front, r.model, problems)
    const over = Check.overParts(catalog, doc, budget)
    if (over) return over
    const unreadable = problems.some(Problem.isError)
    const checked = Check.inspect(diagram, doc)
    for (const p of checked.problems) {
      const [key = "", id = ""] = Keys.tokens(p.at)
      const index = Keys.indexOf(colls, doc, key, id)
      const at = p.span ?? r.spans.get(key)?.[index >= 0 ? index : /^\d+$/.test(id) ? Number(id) : -1]
      problems.push(at ? { ...p, span: at } : p)
    }
    const errors = problems.filter(Problem.isError)
    if (errors.length === 0 && checked.model !== undefined) {
      return Result.succeed({ type: diagram.name, model: checked.model, problems })
    }
    const [first = Check.error("wrong-value", "", "the model did not decode"), ...rest] = errors
    return failWith(new (unreadable ? Problem.Unreadable : Problem.Invalid)({ problems: [first, ...rest] }))
  }
  const write = (model: M): Written => {
    const body = Plain.print(grammar)(model)
    const own: Keys.Rec = Keys.isRec(model) ? model : {}
    // A grammar that returns `layout:` or `look:` itself writes the rest its lines do not carry.
    const front: Record<string, unknown> = { ...grammar.writeFront?.(model) }
    for (const k of ["layout", "look"]) if (own[k] !== undefined && !(k in front)) front[k] = own[k]
    for (const k in front) if (front[k] === undefined) delete front[k]
    const yaml = Object.keys(front).length === 0 ? Result.succeed("") : Yaml.stringify(front)
    const problems = [...body.problems]
    if (Result.isFailure(yaml)) {
      problems.push(problem("unsupported", `the front matter does not write: ${yaml.failure.message}`))
    }
    const head = Result.isSuccess(yaml) && yaml.success !== "" ? `---\n${yaml.success}---\n` : ""
    // What Mermaid would not read back as this grammar reads it: a reserved word as an id, a line read as another.
    for (const p of Plain.read(grammar)("\n".repeat(head.split("\n").length - 1) + body.text).problems) {
      if (Problem.isError(p)) problems.push(problem("unsupported", `Mermaid would not read this back: ${p.message}`))
    }
    return { text: `${head}${body.text}\n`, problems }
  }
  const issue = (message: string, code: string, input: unknown) =>
    new SchemaIssue.InvalidValue({ message, "diagram/code": code }, input)
  const codec: Schema.Codec<M, string> = Schema.String.pipe(Schema.decodeTo(Schema.toType(diagram), {
    decode: SchemaGetter.transformEffect((text: string) => {
      const r = tooLong(text, undefined) ?? read(frontOf(text), undefined)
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
  const keywords = [grammar.keyword, ...(grammar.aliases ?? [])]
  internals.set(out, { keywords, ignoreCase: grammar.ignoreCase === true, read, write })
  return out
}

/**
 * Reads any supported Mermaid text: detects the type from its first keyword (or a grammar's alias). Text longer
 * than `maxSource` fails `too-large` before parsing. A read that succeeds keeps its warnings (`lossy`, `unsupported`).
 *
 * The `%%{init}%%`, `%%{initialize}%%` (YAML) and `%%{wrap}%%` directives merge into the front matter's `config`,
 * leaf by leaf, later wins; other directives are `lossy`, and one that does not parse is `syntax`. The core takes
 * `title` (the text's own title wins), `description`, `layout:` and `look:`; every other leaf goes to the grammar's
 * `readFront` with its dotted path, and a leaf it does not read is `lossy`, one problem per unread branch.
 */
export const read = (
  // oxlint-disable-next-line typescript/no-explicit-any -- declared: one read takes every type's codec
  codecs: ReadonlyArray<Codec<any>>
) =>
(
  text: string,
  options?: { readonly budget?: Partial<Kernel.Limits> | undefined }
): Result.Result<
  { readonly type: string; readonly model: unknown; readonly problems: ReadonlyArray<Problem.Problem> },
  Problem.DiagramError
> => {
  const long = tooLong(text, options?.budget)
  if (long) return long
  const f = frontOf(text)
  const lines = f.body.split("\n")
  const at = lines.findIndex((l) => l.trim() !== "" && !l.trim().startsWith("%%"))
  const word = /^[\w-]+/.exec(lines[at]?.trim() ?? "")?.[0] ?? ""
  for (const codec of codecs) {
    const inside = internals.get(codec)
    const takes = (k: string) => k === word || (inside?.ignoreCase === true && k.toLowerCase() === word.toLowerCase())
    if (inside?.keywords.some(takes) === true) return inside.read(f, options?.budget)
  }
  const span = at < 0 ? START : { line: at + 1, column: 1, endLine: at + 1, endColumn: (lines[at] ?? "").length + 1 }
  const message = word === "" ? "the text names no diagram type" : `no reader here takes ${word}`
  return failWith(new Problem.Unreadable({ problems: [problem("syntax", message, span)] }))
}

/**
 * Writes a model back to Mermaid, front matter included (`layout:`, `look:` and the grammar's `writeFront`), with
 * what the grammar reported: `lossy` for what Mermaid cannot hold, and `unsupported` with severity `error` for what
 * Mermaid could not read back (a reserved word such as `end` as an id, a repeated id), so a caller checks for errors
 * before using the text.
 */
export const write = <M>(
  codec: Codec<M>
) =>
(model: M): { readonly text: string; readonly problems: ReadonlyArray<Problem.Problem> } =>
  internals.get(codec)?.write(model) ??
    { text: "", problems: [problem("unsupported", "not a codec Mermaid.make made")] }
