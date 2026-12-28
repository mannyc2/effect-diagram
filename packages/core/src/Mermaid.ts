/**
 * Mermaid text in and out: a form's lines, and round them the front matter and the directives. A reader is a Schema codec
 * from text to a model, so decoding checks the model in the same pass and every problem carries its source `span`.
 *
 * @since 1.0.0
 */
import * as Data from "@effect-diagram/doc/Data"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as F from "@effect-diagram/grammar/Grammar"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Yaml from "effect/encoding/Yaml"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaGetter from "effect/SchemaGetter"
import * as SchemaIssue from "effect/SchemaIssue"
import * as String from "effect/String"
import * as K from "./internal/formats/mermaid/form.ts"
import type * as Diagram from "./internal/run/diagramTypes.ts"

type Span = Problem.Span
type Prob = Problem.Problem
/** A text read as a type: the type and its name, the model, and what reading found on the way. */
export interface Read<M> {
  readonly type: string
  // oxlint-disable-next-line typescript/no-explicit-any -- declared: a read is drawn with its type, whatever it encodes to
  readonly diagram: Diagram.Diagram<M, any>
  readonly model: M
  readonly problems: ReadonlyArray<Problem.Problem>
}
/** A model written as Mermaid text, and what could not be written. */
export interface Written {
  readonly text: string
  readonly problems: ReadonlyArray<Problem.Problem>
}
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
   * Reads a whole Mermaid text as this type, whatever its first word: front matter, directives and lines. Past the
   * budget's `maxSource` it fails `too-large`.
   */
  readonly parseBody: (text: string, budget?: Budget) => Result.Result<Read<M>, Problem.DiagramError>
  /** Writes a model as Mermaid text, front matter included. */
  readonly printBody: (model: M) => Written
}

const CORE = ["title", "description", "layout", "look"]
const prob = (code: "syntax" | "lossy", message: string, span: Span): Prob =>
  Problem.make(code, "", message, { severity: code === "lossy" ? "info" : "error", span })
const failWith = (reason: Problem.Invalid | Problem.Unreadable | Problem.TooLarge) =>
  Result.fail(new Problem.DiagramError({ reason }))
const tooLong = (text: string, budget: Budget) => {
  const { maxSource: max } = Kernel.limits(budget)
  return text.length > max ? failWith(new Problem.TooLarge({ limit: "source", max, actual: text.length })) : undefined
}

/** What a text's YAML says: its front matter, or a directive, whose keys are the front matter's `config`. */
interface Block {
  /** Its name in problems. */
  readonly name: string
  readonly span: Span
  readonly said: F.Fields
}
const FRONT = "the front matter"
/** The lines of a text's two fences: a `---` deeper than the first is in a block of the YAML between them. */
const fencesOf = (lines: ReadonlyArray<string>): readonly [number, number] | undefined => {
  const depthOf = (i: number) => /^(\s*)---\s*$/.exec(lines[i] ?? "")?.[1]?.length
  const from = Option.getOrElse(Array.findFirstIndex(lines, String.hasNonWhitespace), () => 0)
  const depth = depthOf(from)
  if (depth === undefined) return undefined
  const to = Array.findFirstIndex(lines, (_, i) => i > from && (depthOf(i) ?? Infinity) <= depth)
  return Option.getOrUndefined(Option.map(to, (to) => [from, to] as const))
}
/** Reads a block's YAML, which refuses a quoted text whose later lines are not indented, so those are joined. */
const blockOf = (name: string, yaml: string, span: Span): Result.Result<Block, Prob> => {
  const joined = Array.map(
    String.split(yaml, /((?<=^|\s)#[^\n]*|"(?:[^"\\]|\\.)*")/s),
    (t, i) => (i % 2 === 0 ? t : String.replace(t, /\s*\n\s*/g, " "))
  )
  const read = Result.orElse(Yaml.parse(yaml), (e) => Result.mapError(Yaml.parse(Array.join(joined, "")), () => e))
  if (Result.isFailure(read)) return Result.fail(prob("syntax", `${name} does not read: ${read.failure.message}`, span))
  const said = read.success === null && name === FRONT ? {} : read.success
  if (!Predicate.isObject(said)) return Result.fail(prob("syntax", `${name} must be a YAML mapping`, span))
  return Result.succeed({ name, span, said: name === FRONT || Record.isEmptyRecord(said) ? said : { config: said } })
}
/** A line's words and the directive it ends in, which may stand anywhere in a text but in quotes or a comment. */
const besideOf = (line: string): readonly [string, string] | undefined => {
  if (!String.endsWith(String.trimEnd(line), "}%%")) return undefined
  const [, words = "", directive] = /^(.*?\S)\s+(%%\{.*)$/.exec(line) ?? []
  const open = String.includes(words, "%%") || String.split(words, "\"").length % 2 === 0
  return directive === undefined || open ? undefined : [words, directive]
}
/** A text cut into its front matter and directives, read, and its lines, theirs left blank. */
const cut = (text: string) => {
  const lines = String.split(text, /\r?\n/)
  const problems: Array<Prob> = []
  const blocks: Array<Block> = []
  const take = (from: number, to: number): readonly [string, Span] => {
    const said = lines.slice(from, to + 1)
    lines.fill("", from, to + 1)
    const endColumn = (said.at(-1) ?? "").length + 1
    return [Array.join(said, "\n"), { line: from + 1, column: 1, endLine: to + 1, endColumn }]
  }
  const add = (name: string, yaml: string, span: Span) =>
    Result.match(blockOf(name, yaml, span), { onFailure: (p) => problems.push(p), onSuccess: (b) => blocks.push(b) })
  const fences = fencesOf(lines)
  if (fences) {
    const [said, span] = take(...fences)
    add(FRONT, String.replace(said, /^.*\n?|\n?.*$/g, ""), span)
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    const [words = "", beside] = besideOf(line) ?? []
    if (beside === undefined && !/^\s*%%\{/.test(line)) continue
    const end = Array.findFirstIndex(lines, (l, j) => j >= i && String.includes(l, "}%%"))
    const [whole, at] = take(i, Option.getOrElse(end, () => lines.length - 1))
    const said = beside ?? whole
    const span = beside === undefined ? at : { ...at, column: line.length - beside.length + 1 }
    lines[i] = words
    const [, word = "", yaml = ""] = /^\s*%%\{\s*(\w+)\s*(?::([\s\S]*))?\}%%\s*$/.exec(said) ?? []
    const name = `the ${String.toLowerCase(word)} directive`
    const why = Option.isNone(end) ? "is not closed" : "does not read"
    if (word === "") problems.push(prob("syntax", `the directive ${why}`, span))
    else if (/^wrap$/i.test(word)) add(name, "wrap: true", span)
    else if (/^init(ialize)?$/i.test(word)) add(name, yaml, span)
    else problems.push(prob("lossy", `${name} is not kept`, span))
  }
  return { blocks, problems, lines }
}

const joined = (front: unknown, own: unknown): unknown => {
  if (!Predicate.isObject(front) || !Predicate.isObject(own)) return own ?? front
  const rules = Array.flatMap([front["rules"], own["rules"]], (r) => (Array.isArray(r) ? r : []))
  return { ...front, ...own, ...(rules.length === 0 ? {} : { rules }) }
}

/** Pairs a diagram type with its form. */
export const make = <M, E>(diagram: Diagram.Diagram<M, E>, form: K.Form): Codec<M> => {
  const lines = F.read(diagram, form)
  const print = F.write(diagram, form)
  const setting = K.setting(diagram, form)
  const frontOf = K.front(form)
  const core = (k: string) => CORE.includes(k) && Array.some(F.fieldsOf(diagram), (p) => p.name === k)

  /** Reads what a block says into the model: the core keys it keeps, what `setting` reads; the rest is lost. */
  const settle = (model: F.Fields, { name, said, span }: Block, report: F.Reading["report"]): F.Fields => {
    let out = model
    const front = name === FRONT
    const at = (p: Prob) => report(p.span ? p : { ...p, span })
    const lost = (path: string) => {
      const what = path === "config" || path === "config.wrap" ? name : `${name}'s ${String.slice(path, 7)}`
      report(prob("lossy", `${front ? `front matter ${path}` : what} is not kept`, span))
    }
    /** Whether anything at `path` is read; a mapping some of which is has the rest of its keys lost apart. */
    const walk = (v: unknown, path: string): boolean => {
      if (!Predicate.isObject(v) || Record.isEmptyRecord(v)) {
        const next = setting(out, path, v, at)
        out = next ?? out
        return next !== undefined
      }
      const not = Array.filter(Record.toEntries(v), ([k, c]) => !walk(c, `${path}.${k}`))
      const kept = not.length < Record.size(v)
      if (kept) Array.forEach(not, ([k]) => lost(`${path}.${k}`))
      return kept
    }
    for (const [k, v] of Record.toEntries(said)) {
      if (!core(k)) {
        if (CORE.includes(k) || !walk(v, k)) lost(k)
      } else if (k === "layout" || k === "look") out = { ...out, [k]: joined(v, out[k]) }
      else out = { [k]: Predicate.isObject(v) || v === null ? v : globalThis.String(v), ...out }
    }
    return out
  }
  const read = (text: string, budget?: Budget): Result.Result<Read<M>, Problem.DiagramError> => {
    const long = tooLong(text, budget)
    if (long) return long
    const { blocks, lines: rest, problems } = cut(text)
    const front = Array.filter(blocks, (b) => b.name === FRONT)[0]
    const configs = Array.filter(Array.map(blocks, (b) => b.said["config"]), Predicate.isObject)
    const body = lines(Array.join(rest, "\n"), { ...front?.said, config: Object.assign({}, ...configs) })
    const doc = Array.reduce(blocks, body.model, (doc, block) => settle(doc, block, (p) => void problems.push(p)))
    problems.push(...body.problems)
    const unreadable = Array.some(problems, Problem.isError)
    return Result.flatMap(Data.inspect(diagram.schema, doc, { budget }), (checked) => {
      for (const p of checked.problems) {
        const [key = "", id = ""] = Option.getOrElse(Part.tokens(p.at), () => [])
        const i = Part.indexOf(diagram.collections, doc, key, id)
        const span = p.span ?? body.spans.get(key)?.[i >= 0 ? i : /^\d+$/.test(id) ? Number(id) : -1] ??
          (CORE.includes(key) ? front?.span : undefined)
        problems.push(span ? { ...p, span } : p)
      }
      const [first, ...more] = Array.filter(problems, Problem.isError)
      if (first === undefined && checked.model !== undefined) {
        return Result.succeed({ type: diagram.name, diagram, model: checked.model, problems })
      }
      const of = first ?? Problem.make("wrong-value", "", "the model did not decode", { severity: "error" })
      return failWith(new (unreadable ? Problem.Unreadable : Problem.Invalid)({ problems: [of, ...more] }))
    })
  }
  const write = (model: M): Written => {
    const own: F.Fields = Predicate.isObject(model) ? model : {}
    const front = Record.filter(frontOf(own), Predicate.isNotUndefined)
    // Front matter that YAML cannot say is left out, and reading the text back says what went with it.
    const yaml = Record.isEmptyRecord(front) ? "" : Result.getOrElse(Yaml.stringify(front), () => "")
    const said: Array<Prob> = []
    const text = `${yaml === "" ? "" : `---\n${yaml}---\n`}${print(own, (p) => void said.push(p))}\n`
    return { text, problems: [...said, ...K.refused(form, own), ...K.losses(diagram, read(text), model)] }
  }
  const issue = (message: string, code: string, input: unknown) =>
    new SchemaIssue.InvalidValue({ message, "diagram/code": code }, input)
  return {
    _tag: "MermaidCodec",
    keyword: form.keyword,
    keywords: [form.keyword, ...(form.aliases ?? [])],
    ignoreCase: form.ignoreCase === true,
    codec: Schema.String.pipe(Schema.decodeTo(Schema.toType(diagram.schema), {
      decode: SchemaGetter.transformEffect((text: string) =>
        Effect.fromResult(Result.mapBoth(read(text), {
          onSuccess: ({ model }) => model,
          onFailure: ({ problems }) =>
            issue(Array.join(Array.map(problems, (p) => p.message), "; "), problems[0].code, text)
        }))
      ),
      encode: SchemaGetter.transformEffect((model: M) => {
        const { problems, text } = write(model)
        return Option.match(Array.findFirst(problems, Problem.isError), {
          onNone: () => Effect.succeed(text),
          onSome: ({ code, message }) => Effect.fail(issue(message, code, model))
        })
      })
    })),
    diagram,
    parseBody: read,
    printBody: write
  }
}

/** The model a codec reads: unknown for one that says none (`Codec<any>`). */
type ModelOf<C> = C extends Codec<infer M> ? 0 extends 1 & M ? unknown : M : never

/**
 * Reads any supported Mermaid text: its first word picks the first codec that has it as a keyword, and the model is one
 * of those the codecs read. The codecs are taken as they are when `read` is given them.
 */
// oxlint-disable-next-line typescript/no-explicit-any -- declared: one read takes every type's codec
export const read = <const C extends Codec<any>>(codecs: ReadonlyArray<C>) => {
  const held = [...codecs]
  return (
    text: string,
    options?: { readonly budget?: Budget }
  ): Result.Result<Read<ModelOf<C>>, Problem.DiagramError> => {
    const long = tooLong(text, options?.budget)
    if (long) return long
    const { lines, problems } = cut(text)
    const first = Option.getOrElse(Array.findFirstIndex(lines, (l) => /^\s*(?!%%)\S/.test(l)), () => -1)
    const line = lines[first] ?? ""
    const word = /^[\w-]+/.exec(String.trim(line))?.[0] ?? ""
    const lower = String.toLowerCase(word)
    const picks = (c: Codec<unknown>) => (k: string) => k === word || (c.ignoreCase && String.toLowerCase(k) === lower)
    const reader = Array.findFirst(held, (c) => Array.some(c.keywords, picks(c)))
    if (Option.isSome(reader)) return reader.value.parseBody(text, options?.budget)
    const at = Math.max(first, 0) + 1
    const span = { line: at, column: 1, endLine: at, endColumn: line.length + 1 }
    const none = prob("syntax", word === "" ? "the text names no diagram type" : `no reader here takes ${word}`, span)
    // Of a text with no lines, what is wrong with its front matter and directives says more.
    const [said = none, ...more] = first < 0 ? Array.filter(problems, Problem.isError) : []
    return failWith(new Problem.Unreadable({ problems: [said, ...more] }))
  }
}

/** Writes a model back to Mermaid, front matter included. */
export const write = <M>(codec: Codec<M>) => (model: M): Written => codec.printBody(model)
