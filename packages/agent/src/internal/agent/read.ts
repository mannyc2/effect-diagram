/**
 * What every verb shares: a request's diagram read (a model with its type, Mermaid or line-form text, or a ref), the
 * problems said about it, the reply's diagram and ref, an edit's lines as a patch and its changes in words, and
 * drawings set side by side.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Data from "@effect-diagram/doc/Data"
import * as Kernel from "@effect-diagram/doc/Kernel"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { memoize } from "effect/Function"
import * as Match from "effect/Match"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { readJson, Refs } from "./agentTypes.ts"
import type { Input, RefId, Reply } from "./agentTypes.ts"

/** A problem with the request as a whole (`at` the root). */
export const said = (code: Problem.Code, message: string, severity: Problem.Severity = "error"): Problem.Problem =>
  Problem.make(code, "", message, { severity })
const tooLargeProblem = (actual: number, max: number, limit: string): Problem.Problem =>
  said("too-large", `${actual} ${limit}, past the budget of ${max}`)
/** A failure's reason as problems: those it found, or the budget it went past. */
const reasonProblems = /*#__PURE__*/ Match.typeTags<Problem.DiagramError["reason"], ReadonlyArray<Problem.Problem>>()({
  Invalid: (r) => r.problems,
  Unreadable: (r) => r.problems,
  TooLarge: (r) => [tooLargeProblem(r.actual, r.max, r.limit)]
})
export const problemsOf = (e: Problem.DiagramError): ReadonlyArray<Problem.Problem> => reasonProblems(e.reason)
type Codec = Diagram.Any["schema"]
const encoderOf = /*#__PURE__*/ memoize((schema: Codec) => Schema.encodeUnknownResult(schema))
/** A type's model decoder, made once for each Schema. */
export const decoderOf = /*#__PURE__*/ memoize((schema: Codec) => Schema.decodeUnknownResult(schema))
/** A model in its JSON form, as every reader gives it; the model itself where it does not encode. */
export const encoded = (d: Diagram.Any, model: unknown): unknown => {
  const r = encoderOf(d.schema)(model)
  return Result.isSuccess(r) ? r.success : model
}
/** A model in the line form; empty where it does not print. */
export const linesOf = (d: Diagram.Any, model: unknown): string => Data.printLines(d)(encoded(d, model))
export const replyField = (d: Diagram.Any, model: unknown, reply: Reply | undefined): { readonly diagram?: unknown } =>
  reply === "none" ? {} : { diagram: reply === "json" ? encoded(d, model) : linesOf(d, model) }
export const putRef = (d: Diagram.Any, model: unknown): Effect.Effect<RefId, never, Refs> =>
  Refs.use((r) => r.put({ type: d.name, model: encoded(d, model) }))

export const dedupeProblems = (list: ReadonlyArray<Problem.Problem>): ReadonlyArray<Problem.Problem> => {
  const seen = new Set<string>()
  const out: Array<Problem.Problem> = []
  for (const p of list) {
    const key = `${p.code}\0${p.severity}\0${p.at}\0${p.message}`
    if (!seen.has(key)) {
      seen.add(key)
      out.push(p)
    }
  }
  return out
}

/** A request's diagram, read: its type, its model in the JSON form, what reading it found, and the budget. */
export interface Read {
  readonly diagram: Diagram.Any
  readonly model: unknown
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly budget: Kernel.Limits
}

/** A text in the line form, where its first line names a type served: that type, and what reading the text gives. */
const linesRead = (served: ReadonlyArray<Diagram.Served>, text: string, maxSource: number) =>
  Option.map(
    Option.flatMap(Data.linesType(text), (name) => Diagram.byName(served, name)),
    (diagram) => ({ diagram, read: Data.parse(diagram, "lines", { maxSource })(text) })
  )

/** A diagram text's form: the line form, with the type it names, where a type served reads it so; else Mermaid. */
export type Classified = { readonly form: "lines"; readonly type: string } | { readonly form: "mermaid" }

/**
 * Which form a diagram's text is in (`Classified`), as `read` tells them apart: the line form where its first line
 * names a type served (`Diagram.Types`) and that type reads the text in it, else Mermaid.
 * @stability unstable
 */
export const classify: (text: string) => Effect.Effect<Classified> = /*#__PURE__*/ Effect.fnUntraced(
  function*(text: string) {
    const served = yield* Diagram.Types
    const budget = yield* Kernel.Budget
    return Option.match(linesRead(served, text, Kernel.limits(budget).maxSource), {
      onNone: (): Classified => ({ form: "mermaid" }),
      onSome: ({ diagram, read }): Classified =>
        Result.isSuccess(read) ? { form: "lines", type: diagram.name } : { form: "mermaid" }
    })
  }
)

/** A request's diagram (its JSON form, as every reader gives it), or the problems that kept it from being read. */
export const read: (input: Input) => Effect.Effect<Read | ReadonlyArray<Problem.Problem>, never, Refs> =
  /*#__PURE__*/ Effect.fnUntraced(function*(input: Input) {
    const served = yield* Diagram.Types
    const budget = yield* Kernel.Budget
    const named = (name: string) => Diagram.byName(served, name)
    const unknown = (name: string) =>
      said(
        "unsupported",
        `no type here is named ${name}; served: ${Array.join(Array.map(served, (t) => Diagram.typeOf(t).name), ", ")}`
      )
    if (typeof input !== "string") {
      const given = "ref" in input ? yield* (yield* Refs).get(input.ref) : input
      if (given === undefined) return [said("dangling-ref", "no recent diagram has that ref: send the diagram itself")]
      return Option.match(named(given.type), {
        onNone: () => [unknown(given.type)],
        onSome: (diagram): Read => ({ diagram, model: given.model, problems: [], budget })
      })
    }
    const { maxSource } = Kernel.limits(budget)
    if (input.length > maxSource) return [tooLargeProblem(input.length, maxSource, "source")]
    const asLines = linesRead(served, input, maxSource)
    if (Option.isSome(asLines) && Result.isSuccess(asLines.value.read)) {
      return { diagram: asLines.value.diagram, model: asLines.value.read.success, problems: [], budget }
    }
    const codecs = Array.filter(served, Diagram.isCodec)
    const mermaid = Mermaid.read(codecs)(input, { budget })
    if (Result.isSuccess(mermaid)) {
      const { model, problems, type } = mermaid.success
      return Option.match(named(type), {
        onNone: () => [unknown(type)],
        onSome: (diagram): Read => ({ diagram, model: encoded(diagram, model), problems, budget })
      })
    }
    if (Option.isNone(asLines) || Result.isSuccess(asLines.value.read)) return problemsOf(mermaid.failure)
    // Both refused: a Mermaid reader that takes the first word says what the author needs, the line form after it.
    const line = problemsOf(asLines.value.read.failure)
    const word = asLines.value.diagram.name
    return Array.some(codecs, (c) => c.keyword === word) ? [...problemsOf(mermaid.failure), ...line] : line
  })

export const isRead = (r: Read | ReadonlyArray<Problem.Problem>): r is Read => !Array.isArray(r)
/** How many parts each collection holds, in words. */
export const sizeOf = (d: Diagram.Any, model: unknown): string =>
  Array.join(Array.map(d.catalog.collections, (c) => `${Part.elementsOf(model, c.key).length} ${c.key}`), ", ")

/** The patch's changes in words: each operation's own description, else what it does to which part. */
export const changesOf = (d: Diagram.Any, patch: Patch.Patch): string => {
  const colls = d.collections
  const part = (op: Patch.Operation) => {
    const [coll = "", id = "", ...rest] = Option.getOrElse(Part.tokens(op.path), (): Array<string> => [])
    const key = id === "-" && "value" in op
      ? Option.match(Array.findFirst(colls, (k) => k.key === coll), {
        onNone: () => id,
        onSome: (c) => Part.keysOf([op.value], c)[0] ?? id
      })
      : id
    return Array.join([coll, key, ...rest], "/")
  }
  const done = (op: Patch.Operation) => (op.op === "add" ? "added" : op.op === "remove" ? "removed" : "changed")
  return patch.length === 0
    ? "no change"
    : Array.join(Array.map(patch, (op) => op.description ?? `${done(op)} ${part(op)}`), "; ")
}

const unquote = (tok: string): string => {
  if (!String.startsWith(tok, "\"")) return tok
  const r = readJson(tok)
  return Result.isSuccess(r) && typeof r.success === "string" ? r.success : tok
}

const removeOp = (colls: ReadonlyArray<Part.Keying>, line: string): Patch.Operation => {
  const [rawA = "", rawB = "", rawC = "", rawD = ""] = Data.lineTokens(String.trim(String.slice(line, 1)))
  const keyed = !String.startsWith(rawA, "\"") && rawB !== "->" && rawB !== ""
    ? Array.findFirst(colls, (k) => k.key === rawA)
    : Option.none()
  if (Option.isSome(keyed) && keyed.value.ends !== undefined && rawC === "->") {
    return { op: "remove", path: Part.pointer([keyed.value.key, `${unquote(rawB)}->${unquote(rawD)}`]) }
  }
  const coll = rawB === "->"
    ? Array.findFirst(colls, (k) => k.ends !== undefined)
    : Option.orElse(keyed, () => Array.findFirst(colls, (k) => !k.ends))
  const target = rawB === "->"
    ? `${unquote(rawA)}->${unquote(rawC)}`
    : Option.isSome(keyed)
    ? unquote(rawB)
    : unquote(rawA)
  return { op: "remove", path: Part.pointer([Option.match(coll, { onNone: () => "", onSome: (k) => k.key }), target]) }
}

/**
 * Why one edit line, read as the line form's second line under its type's header, does not read: the reader's words,
 * without `Data.parse`'s preamble or the number of the one line read.
 */
const whyNot = (e: Problem.DiagramError): string =>
  String.replace(
    Array.join(Array.map(problemsOf(e), (p) => p.message), "; "),
    /^the line form does not read: (?:line 2: )?/,
    ""
  )

/** Line-form edit lines as a patch against an evolving model: each line upserts by key, `-key` removes one. */
export const linesPatch = (
  d: Diagram.Any,
  model: unknown,
  text: string,
  maxSource: number
): Patch.Patch | Problem.Problem => {
  if (text.length > maxSource) return tooLargeProblem(text.length, maxSource, "source")
  const colls = d.collections
  const ops: Array<Patch.Operation> = []
  const applyTo = Patch.applyUnchecked(d)
  let current: unknown = model
  const push = (op: Patch.Operation) => {
    ops.push(op)
    const applied = applyTo(current, [op])
    if (Result.isSuccess(applied)) current = applied.success
  }
  for (const line of Array.map(String.split(text, /\r\n?|\n/), (l) => String.trim(l))) {
    if (line === "" || String.startsWith(line, "#")) continue
    if (String.startsWith(line, "-")) {
      push(removeOp(colls, line))
      continue
    }
    const r = Data.parse(d, "lines", { maxSource: maxSource + d.name.length + 1 })(`${d.name}\n${line}`)
    if (Result.isFailure(r)) return said("syntax", `${line}: ${whyNot(r.failure)}`)
    for (const c of colls) {
      for (const e of Part.elementsOf(r.success, c.key)) {
        if (Predicate.isObject(current) && !Record.has(current, c.key)) {
          push({ op: "add", path: Part.pointer([c.key]), value: [] })
        }
        const [key = "#"] = Part.keysOf([e], c)
        const known = !String.startsWith(key, "#") && Part.indexOf(colls, current, c.key, key) >= 0
        push({
          op: known ? "replace" : "add",
          path: Part.pointer([c.key, known ? key : "-"]),
          value: Patch.toJson(e)
        })
      }
    }
  }
  return ops
}

type PaletteToken = Scene.Scene["palette"][string]
const sameToken = (a: PaletteToken | undefined, b: PaletteToken): boolean =>
  a !== undefined && a.light === b.light && a.dark === b.dark

const remapPaint = (paint: Scene.Paint | undefined, rename: ReadonlyMap<string, string>): Scene.Paint | undefined => {
  if (paint === undefined || rename.size === 0) return paint
  const fill = paint.fill !== undefined ? rename.get(paint.fill) ?? paint.fill : undefined
  const stroke = paint.stroke !== undefined ? rename.get(paint.stroke) ?? paint.stroke : undefined
  return fill === paint.fill && stroke === paint.stroke ? paint : { ...paint, fill, stroke }
}

/** Drawings side by side, 24 px apart, as one scene; conflicting palette tokens are namespaced instead of overwritten. */
export const sheet = (scenes: ReadonlyArray<Scene.Scene>): Scene.Scene => {
  const [first] = scenes
  if (first === undefined || scenes.length === 1) return first ?? Scene.empty(0, 0)
  const marks: Array<Scene.Mark> = []
  const palette: Record<string, PaletteToken> = {}
  let x = 0
  Array.forEach(scenes, (s, i) => {
    const rename = new Map<string, string>()
    for (const [k, tok] of Record.toEntries(s.palette)) {
      const existing = Record.has(palette, k) ? palette[k] : undefined
      if (existing === undefined || sameToken(existing, tok)) {
        if (k === "__proto__") {
          Object.defineProperty(palette, k, { value: tok, writable: true, enumerable: true, configurable: true })
        } else palette[k] = tok
      } else {
        const alias = `s${i}-${k}`
        palette[alias] = tok
        rename.set(k, alias)
      }
    }
    for (const m of s.marks) {
      const [a, b, c, d, e, f] = m.transform ?? [1, 0, 0, 1, 0, 0]
      const paint = remapPaint(m.paint, rename)
      marks.push({
        ...m,
        id: `${i}-${m.id}`,
        transform: [a, b, c, d, e + x, f],
        ...(paint === undefined ? {} : { paint })
      })
    }
    x += s.width + 24
  })
  return {
    ...first,
    width: x - 24,
    height: Number.ReducerMax.combineAll(Array.map(scenes, (s) => s.height)),
    marks,
    palette
  }
}
