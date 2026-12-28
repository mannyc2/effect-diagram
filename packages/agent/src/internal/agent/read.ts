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
import * as Equal from "effect/Equal"
import { memoize } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { Refs } from "./agentTypes.ts"
import type { Input, RefId, Reply } from "./agentTypes.ts"

/** A problem with the request as a whole (`at` the root). */
export const said = (code: Problem.Code, message: string, severity: Problem.Severity = "error"): Problem.Problem =>
  Problem.make(code, "", message, { severity })
/** A text past the source budget, as the failure every reader gives it. */
export const tooLong = (actual: number, max: number): Problem.DiagramError =>
  new Problem.DiagramError({ reason: new Problem.TooLarge({ limit: "source", max, actual }) })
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

/** Each problem once: two that say the same thing at the same place are one, whatever fix they offer. */
export const dedupeProblems: (list: ReadonlyArray<Problem.Problem>) => ReadonlyArray<Problem.Problem> =
  /*#__PURE__*/ Array.dedupeWith((a, b) =>
    a.at === b.at && a.code === b.code && a.severity === b.severity && a.message === b.message
  )

/** Whether two problems with one message are one mistake. A name that is none lists other ids at each part: its own go. */
const isSame = (a: Problem.Problem, b: Problem.Problem): boolean =>
  a.code === b.code && a.severity === b.severity &&
  (a.code === "dangling-ref" || Equal.equals(a.expected, b.expected))

/**
 * One problem for a mistake made at each of these places: at the first, the others in `related`, with every fix. The
 * last place is mended first: a part with no id is named after those like it before it, which a mend may rename.
 */
const merged = ([first, ...others]: Array.NonEmptyReadonlyArray<Problem.Problem>): Problem.Problem => {
  if (others.length === 0) return first
  const fix = Problem.fixes(Array.reverse([first, ...others]))
  return {
    ...first,
    message: `${first.message}; the same at ${others.length} more ${others.length === 1 ? "place" : "places"}`,
    related: Array.map(others, (p) => p.at),
    ...(fix.length === 0 ? {} : { fix })
  }
}

/**
 * Problems as a model reads them, a mistake made at many places told once: fifty nodes with one shape that is none gave
 * fifty times the 54 shapes there are. A problem that says its own places (a `span`, `related`) stays as it is.
 */
export const once = (problems: ReadonlyArray<Problem.Problem>): ReadonlyArray<Problem.Problem> => {
  const all: Array<Array.NonEmptyArray<Problem.Problem>> = []
  /** The mistake last told with each message, and the places it has, so that no place is looked for in a list. */
  const byMessage = new Map<string, { readonly same: Array.NonEmptyArray<Problem.Problem>; readonly at: Set<string> }>()
  for (const problem of problems) {
    const isOwn = problem.span !== undefined || problem.related !== undefined
    const last = isOwn ? undefined : byMessage.get(problem.message)
    if (last !== undefined && isSame(last.same[0], problem)) {
      if (last.at.has(problem.at)) continue
      last.at.add(problem.at)
      last.same.push(problem)
      continue
    }
    const same: Array.NonEmptyArray<Problem.Problem> = [problem]
    all.push(same)
    if (!isOwn) byMessage.set(problem.message, { same, at: new Set([problem.at]) })
  }
  return Array.map(all, merged)
}

const hasProblems = /*#__PURE__*/ Schema.is(
  /*#__PURE__*/ Schema.Struct({ problems: /*#__PURE__*/ Schema.Array(Problem.Problem) })
)

/** An answer as a model reads it: what was `found` in its request before its own problems, each mistake once. */
export const told = <A>(answer: A, found: ReadonlyArray<Problem.Problem> = []): A =>
  hasProblems(answer) ? { ...answer, problems: once([...found, ...answer.problems]) } : answer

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

/**
 * A request's diagram, its model in the JSON form as every reader gives it; it fails with the problems that kept it
 * from being read.
 * @stability unstable
 */
export const read: (input: Input) => Effect.Effect<Read, Problem.DiagramError, Refs> = /*#__PURE__*/ Effect.fnUntraced(
  function*(input: Input) {
    const served = yield* Diagram.Types
    const budget = yield* Kernel.Budget
    const named = (name: string) =>
      Effect.mapError(Effect.fromOption(Diagram.byName(served, name)), () => {
        const names = Array.join(Array.map(served, (t) => Diagram.typeOf(t).name), ", ")
        return Problem.invalid([said("unsupported", `no type here is named ${name}; served: ${names}`)])
      })
    if (typeof input !== "string") {
      const given = "ref" in input ? yield* (yield* Refs).get(input.ref) : input
      if (given === undefined) {
        const gone = "no recent diagram has that ref: send the diagram itself"
        return yield* Problem.invalid([said("dangling-ref", gone)])
      }
      return { diagram: yield* named(given.type), model: given.model, problems: [], budget }
    }
    const { maxSource } = Kernel.limits(budget)
    if (input.length > maxSource) return yield* tooLong(input.length, maxSource)
    const asLines = linesRead(served, input, maxSource)
    if (Option.isSome(asLines) && Result.isSuccess(asLines.value.read)) {
      return { diagram: asLines.value.diagram, model: asLines.value.read.success, problems: [], budget }
    }
    const codecs = Array.filter(served, Diagram.isCodec)
    const mermaid = Mermaid.read(codecs)(input, { budget })
    if (Result.isSuccess(mermaid)) {
      const { model, problems, type } = mermaid.success
      const diagram = yield* named(type)
      return { diagram, model: encoded(diagram, model), problems, budget }
    }
    if (Option.isNone(asLines) || Result.isSuccess(asLines.value.read)) return yield* mermaid.failure
    // Both refused: a Mermaid reader that takes the first word says what the author needs, the line form after it.
    const lines = asLines.value.read.failure
    const word = asLines.value.diagram.name
    return yield* Array.some(codecs, (c) => c.keyword === word)
      ? Problem.invalid([...mermaid.failure.problems, ...lines.problems])
      : lines
  }
)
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

/** `guest` with each of its palette's tokens that `host` gives another colour renamed: both keep their colours. */
const recoloured = (host: Scene.Scene, guest: Scene.Scene, i: number): Scene.Scene => {
  const clash = Record.filter(
    guest.palette,
    (own, token) =>
      Option.exists(Record.get(host.palette, token), (their) => their.light !== own.light || their.dark !== own.dark)
  )
  if (Record.isEmptyReadonlyRecord(clash)) return guest
  const named = (token: string) => (Record.has(clash, token) ? `s${i}-${token}` : token)
  const paint = (p: Scene.Paint): Scene.Paint => ({
    ...p,
    ...(p.fill !== undefined && { fill: named(p.fill) }),
    ...(p.stroke !== undefined && { stroke: named(p.stroke) })
  })
  return {
    ...guest,
    palette: Record.mapKeys(guest.palette, named),
    marks: Array.map(guest.marks, (m) => (m.paint === undefined ? m : { ...m, paint: paint(m.paint) }))
  }
}

/** Drawings side by side, 24 px apart, as one scene, each a group of its own (`Scene.place`). */
export const sheet = (scenes: ReadonlyArray<Scene.Scene>): Scene.Scene => {
  const [first] = scenes
  if (first === undefined || scenes.length === 1) return first ?? Scene.empty(0, 0)
  const width = Number.sumAll(Array.map(scenes, (s) => s.width + 24)) - 24
  const height = Number.ReducerMax.combineAll(Array.map(scenes, (s) => s.height))
  const host: Scene.Scene = { ...Scene.empty(width, height), title: first.title, description: first.description }
  let x = 0
  return Array.reduce(scenes, host, (host, scene, i) => {
    const placed = Scene.place(host, recoloured(host, scene, i), { id: `${i}`, transform: [1, 0, 0, 1, x, 0] })
    x += scene.width + 24
    return placed
  })
}
