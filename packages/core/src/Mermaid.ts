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
import * as F from "@effect-diagram/grammar/Form"
import * as Grammar from "@effect-diagram/grammar/Grammar"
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

/** A text's YAML: its front matter, or a directive's, called `name` in problems. */
interface Block {
  readonly name: string
  readonly yaml: string
  readonly span: Span
}
/** The lines of a text's two fences: a `---` deeper than the first is in a block of the YAML between them. */
const fencesOf = (lines: ReadonlyArray<string>): readonly [number, number] | undefined => {
  const depthOf = (i: number) => /^(\s*)---\s*$/.exec(lines[i] ?? "")?.[1]?.length
  const from = Option.getOrElse(Array.findFirstIndex(lines, String.hasNonWhitespace), () => 0)
  const depth = depthOf(from)
  if (depth === undefined) return undefined
  const to = Array.findFirstIndex(lines, (_, i) => i > from && (depthOf(i) ?? Infinity) <= depth)
  return Option.getOrUndefined(Option.map(to, (to) => [from, to] as const))
}
/** A text with its front matter and directives cut out: what they are, and the text's lines, theirs left blank. */
const cut = (text: string) => {
  const lines = String.split(text, /\r?\n/)
  const problems: Array<Prob> = []
  const directives: Array<Block> = []
  const take = (from: number, to: number): readonly [string, Span] => {
    const said = lines.slice(from, to + 1)
    lines.fill("", from, to + 1)
    return [Array.join(said, "\n"), {
      line: from + 1,
      column: 1,
      endLine: to + 1,
      endColumn: (said.at(-1) ?? "").length + 1
    }]
  }
  const fences = fencesOf(lines)
  const [fenced = "", span] = fences ? take(...fences) : []
  const front = span && { name: "the front matter", yaml: String.replace(fenced, /^.*\n?|\n?.*$/g, ""), span }
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*%%\{/.test(lines[i] ?? "")) continue
    const end = Array.findFirstIndex(lines, (l, j) => j >= i && String.includes(l, "}%%"))
    const [said, span] = take(i, Option.getOrElse(end, () => lines.length - 1))
    const [, word = "", yaml = ""] = /^\s*%%\{\s*(\w+)\s*(?::([\s\S]*))?\}%%\s*$/.exec(said) ?? []
    const name = `the ${String.toLowerCase(word)} directive`
    const why = Option.isNone(end) ? "is not closed" : "does not read"
    if (word === "") problems.push(prob("syntax", `the directive ${why}`, span))
    else if (/^wrap$/i.test(word)) directives.push({ name, yaml: "wrap: true", span })
    else if (/^init(ialize)?$/i.test(word)) directives.push({ name, yaml, span })
    else problems.push(prob("lossy", `${name} is not kept`, span))
  }
  const first = Option.getOrElse(Array.findFirstIndex(lines, (l) => /^\s*(?!%%)\S/.test(l)), () => -1)
  return { front, directives, problems, lines, first }
}

/** The mapping a block says; YAML refuses a quoted text whose later lines are not indented, so those are joined. */
const mapping = ({ name, span, yaml }: Block): Result.Result<F.Fields, Prob> => {
  const joined = Array.map(
    String.split(yaml, /((?<=^|\s)#[^\n]*|"(?:[^"\\]|\\.)*")/s),
    (t, i) => (i % 2 === 0 ? t : String.replace(t, /\s*\n\s*/g, " "))
  )
  const read = Result.orElse(Yaml.parse(yaml), (e) => Result.mapError(Yaml.parse(Array.join(joined, "")), () => e))
  if (Result.isFailure(read)) return Result.fail(prob("syntax", `${name} does not read: ${read.failure.message}`, span))
  if (Predicate.isObject(read.success)) return Result.succeed(read.success)
  return read.success === null && name === "the front matter"
    ? Result.succeed({})
    : Result.fail(prob("syntax", `${name} must be a YAML mapping`, span))
}

const joined = (front: unknown, own: unknown): unknown => {
  if (!Predicate.isObject(front) || !Predicate.isObject(own)) return own ?? front
  const rules = Array.flatMap([front["rules"], own["rules"]], (r) => (Array.isArray(r) ? r : []))
  return { ...front, ...own, ...(rules.length === 0 ? {} : { rules }) }
}

/** What `make` needs of a form, or of a grammar until the last type has a form. */
interface Engine<M> {
  readonly keyword: string
  readonly aliases?: ReadonlyArray<string> | undefined
  readonly ignoreCase?: boolean | undefined
  readonly lines: (text: string, front: F.Fields) => {
    readonly model: F.Fields
    readonly problems: ReadonlyArray<Prob>
    readonly spans: ReadonlyMap<string, ReadonlyArray<Span>>
  }
  readonly setting: ReturnType<typeof K.setting>
  readonly front: (model: F.Fields) => Record<string, unknown>
  readonly print: (model: F.Fields, report: F.Writing["report"]) => string
  readonly losses: (
    text: string,
    back: () => Result.Result<Read<M>, Problem.DiagramError>,
    model: M
  ) => ReadonlyArray<Prob>
}
const formed = <M, E>(diagram: Diagram.Diagram<M, E>, form: K.Form): Engine<M> => ({
  ...form,
  lines: F.read(diagram, form),
  setting: K.setting(diagram, form),
  front: K.front(form),
  print: F.write(diagram, form),
  losses: (_, back, model) => K.losses(diagram, back(), model)
})
/* oxlint-disable typescript/consistent-type-assertions -- the bridge to a grammar goes with the last one */
const legacy = <M>(grammar: Grammar.Grammar<M>): Engine<M> => ({
  keyword: grammar.keyword,
  aliases: grammar.aliases,
  ignoreCase: grammar.ignoreCase,
  lines: (text, front) => {
    const { model, problems, spans } = Grammar.read(grammar)(text, { front })
    const fields = Predicate.isObject(model) ? Record.filter(model, Predicate.isNotUndefined) : {}
    return { model: fields, problems, spans }
  },
  setting: (m, path, v, report) => {
    const next = grammar.readFront?.(m as M, path, v, report)
    return Predicate.isObject(next) ? next : undefined
  },
  front: (m) => ({ layout: m["layout"], look: m["look"], ...grammar.writeFront?.(m as M) }),
  print: (m) => Grammar.print(grammar)(m as M).text,
  losses: (_, back, model) => {
    const read = back()
    return [
      ...Grammar.print(grammar)(model).problems,
      ...(Result.isFailure(read) && "problems" in read.failure.reason
        ? Array.map(
          Array.filter(read.failure.reason.problems, (p) => p.code === "syntax"),
          (p) =>
            Problem.make("unsupported", "", `Mermaid would not read this back: ${p.message}`, { severity: "error" })
        )
        : [])
    ]
  }
})
/* oxlint-enable typescript/consistent-type-assertions */

/** Pairs a diagram type with its form. */
export const make = <M, E>(diagram: Diagram.Diagram<M, E>, form: K.Form | Grammar.Grammar<M>): Codec<M> => {
  const engine: Engine<M> = "_read" in form ? legacy(form) : formed(diagram, form)
  const { front: frontOf, lines, losses, print, setting } = engine
  const core = (k: string) => CORE.includes(k) && Array.some(F.fieldsOf(diagram), (p) => p.name === k)

  /** Reads what a block says into the model: the core keys it keeps, what `setting` reads; the rest is lost. */
  const settle = (model: F.Fields, { name, span }: Block, said: F.Fields, report: F.Reading["report"]): F.Fields => {
    let out = model
    const front = name === "the front matter"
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
    const { directives, front, lines: rest, problems } = cut(text)
    const blocks = Array.map(
      [...Array.fromNullishOr(front), ...directives],
      (block) => [block, mapping(block)] as const
    )
    const given = Array.flatMap(
      blocks,
      ([block, m]) => Result.isSuccess(m) ? [block === front ? m.success : { config: m.success }] : []
    )
    const configs = Array.filter(Array.map(given, (g) => g["config"]), Predicate.isObject)
    const body = lines(Array.join(rest, "\n"), { ...given[0], config: Object.assign({}, ...configs) })
    let doc = body.model
    for (const [block, said] of blocks) {
      Result.match(said, {
        onFailure: (p) => void problems.push(p),
        onSuccess: (said) => {
          doc = settle(
            doc,
            block,
            block === front || Record.isEmptyRecord(said) ? said : { config: said },
            (p) => void problems.push(p)
          )
        }
      })
    }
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
        return Result.succeed({ type: diagram.name, model: checked.model, problems })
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
    return { text, problems: [...said, ...losses(text, () => read(text), model)] }
  }
  const issue = (message: string, code: string, input: unknown) =>
    new SchemaIssue.InvalidValue({ message, "diagram/code": code }, input)
  return {
    _tag: "MermaidCodec",
    keyword: engine.keyword,
    keywords: [engine.keyword, ...(engine.aliases ?? [])],
    ignoreCase: engine.ignoreCase === true,
    codec: Schema.String.pipe(Schema.decodeTo(Schema.toType(diagram.schema), {
      decode: SchemaGetter.transformEffect((text: string) =>
        Effect.fromResult(Result.mapBoth(read(text), {
          onSuccess: ({ model }) => model,
          onFailure: ({ reason }) =>
            isTooLarge(reason)
              ? issue(`${reason.actual} ${reason.limit}, past ${reason.max}`, "too-large", text)
              : issue(Array.join(Array.map(reason.problems, (p) => p.message), "; "), reason.problems[0].code, text)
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

/**
 * Reads any supported Mermaid text: its first word picks the first codec that has it as a keyword. The codecs are taken
 * as they are when `read` is given them.
 */
export const read = (
  // oxlint-disable-next-line typescript/no-explicit-any -- declared: one read takes every type's codec
  codecs: ReadonlyArray<Codec<any>>
) => {
  const held = [...codecs]
  return (
    text: string,
    options?: { readonly budget?: Budget }
  ): Result.Result<Read<unknown>, Problem.DiagramError> => {
    const long = tooLong(text, options?.budget)
    if (long) return long
    const { directives, first, front, lines, problems } = cut(text)
    const line = lines[first] ?? ""
    const word = /^[\w-]+/.exec(String.trim(line))?.[0] ?? ""
    const lower = String.toLowerCase(word)
    const picks = (c: Codec<unknown>) => (k: string) => k === word || (c.ignoreCase && String.toLowerCase(k) === lower)
    const reader = Array.findFirst(held, (c) => Array.some(c.keywords, picks(c)))
    if (Option.isSome(reader)) return reader.value.parseBody(text, options?.budget)
    // No reader takes the text, so what its front matter and directives say is read here.
    const [, failed] = Array.partition([...Array.fromNullishOr(front), ...directives], mapping)
    const at = Math.max(first, 0) + 1
    const none = prob("syntax", word === "" ? "the text names no diagram type" : `no reader here takes ${word}`, {
      line: at,
      column: 1,
      endLine: at,
      endColumn: line.length + 1
    })
    const [said = none, ...more] = first < 0 ? [...failed, ...Array.filter(problems, Problem.isError)] : []
    return failWith(new Problem.Unreadable({ problems: [said, ...more] }))
  }
}

/** Writes a model back to Mermaid, front matter included. */
export const write = <M>(codec: Codec<M>) => (model: M): Written => codec.printBody(model)
