/**
 * The laws of a model's forms: a codec writes what it reads back (`roundTrip`), a diff's inverse undoes it
 * (`patchInverse`), and the Mermaid corpus reads, writes, reads back and draws (`corpus`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Text from "@effect-diagram/text/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { encode } from "../internal/testing/doc.ts"
import {
  type Broken,
  broken,
  check,
  explain,
  failed,
  given,
  passed,
  threw,
  undeclared
} from "../internal/testing/run.ts"
import { Pick255 } from "../internal/testing/schemas.ts"
import { isTooLarge } from "../internal/testing/tags.ts"
import { arbitrary, type LawOptions, type LawResult } from "./models.ts"
import { TestTextMetrics } from "./text.ts"

/**
 * Decode then encode is stable: a text the codec wrote reads back to a model that it writes as the same text.
 * @stability unstable
 */
export const roundTrip = <M>(
  codec: Schema.Codec<M, string>,
  models: Arbitrary.Arbitrary<M>,
  options?: LawOptions
): Effect.Effect<LawResult> => {
  const write = Schema.encodeUnknownResult(codec)
  const read = Schema.decodeResult(codec)
  return check("roundTrip", models, [], (model: M) => {
    const text = write(model)
    if (Result.isFailure(text)) return broken(model, `does not write: ${text.failure.message}`)
    const back = read(text.success)
    if (Result.isFailure(back)) return broken(text.success, `does not read back: ${back.failure.message}`)
    const again = write(back.success)
    if (Result.isSuccess(again) && again.success === text.success) return Effect.void
    const as = Result.isFailure(again) ? "nothing" : again.success
    return broken(text.success, `reads back to a model written as ${as}`)
  }, options)
}

/** Which part an edit takes: counted round the model's parts. */
const Pick = Pick255

const PickArbitrary = /*#__PURE__*/ Arbitrary.schema(Pick)

/**
 * Applying a diff then its inverse gives back the model: for a pair of models, and for a part of the first removed
 * and renamed (its edits' own patches applying). The models given, or the guide example, are each paired with the
 * next.
 */
export const patchInverse = <M, E>(diagram: Diagram.Diagram<M, E>, options?: LawOptions): Effect.Effect<LawResult> => {
  const apply = Patch.apply(diagram)
  const same = (a: M, b: M) => Patch.same(encode(diagram, a), encode(diagram, b))
  /** Why applying `patch` to `from` does not give `expect`, if it does not. */
  const step = (
    from: M,
    patch: Patch.Patch,
    expect: M,
    what: "diff" | "inverse",
    at: unknown
  ): Option.Option<Broken> => {
    const r = apply(from, patch)
    if (Result.isFailure(r)) return Option.some({ at, message: `the ${what} does not apply: ${explain(r.failure)}` })
    if (same(r.success, expect)) return Option.none()
    const gives = what === "diff" ? "the other model" : "back the model"
    return Option.some({ at, message: `applying the ${what} does not give ${gives}` })
  }
  const holds = ([before, next, pick]: readonly [M, M, number]) =>
    Effect.gen(function*() {
      const pairs: Array<readonly [M, M]> = [[before, next]]
      const parts = Part.select(diagram)(before, {})
      const part = parts[pick % Math.max(1, parts.length)]
      const edits = part === undefined
        ? []
        : [Patch.remove(diagram)(before, part), Patch.rename(diagram)(before, part, `renamed${pick}`)]
      for (const edit of edits) {
        const after = apply(before, edit)
        if (Result.isFailure(after)) {
          return yield* broken({ before, edit }, `an edit's own patch does not apply: ${explain(after.failure)}`)
        }
        pairs.push([before, after.success])
      }
      for (const [from, to] of pairs) {
        const patch = Patch.diff(diagram)(from, to)
        const at = { before: from, after: to, patch }
        const inverse = Patch.invert(diagram)(from, patch)
        if (Result.isFailure(inverse)) return yield* broken(at, `the inverse failed: ${explain(inverse.failure)}`)
        const bad = Option.orElse(
          step(from, patch, to, "diff", at),
          () => step(to, inverse.success, from, "inverse", { ...at, inverse: inverse.success })
        )
        if (Option.isSome(bad)) return yield* Effect.fail(bad.value)
      }
    })
  const first = given(diagram, options)
  const firsts = Array.map(first, (m, i) => [m, first[(i + 1) % first.length] ?? m, i] as const)
  const models = options?.models === undefined
    ? Arbitrary.all([arbitrary(diagram), arbitrary(diagram), PickArbitrary])
    : undefined
  return check("patchInverse", models, firsts, holds, options)
}

/** A read's problems, whether it read or not. */
const raised = (r: ReturnType<ReturnType<typeof Mermaid.read>>): ReadonlyArray<Problem.Problem> =>
  Result.isSuccess(r) ? r.success.problems : isTooLarge(r.failure.reason) ? [] : r.failure.reason.problems

/**
 * Reads each example through `Mermaid.read([codec])`, so a codec whose `keyword` is not Mermaid's fails, then
 * writes it, reads it back, and draws what it read. Every problem on the way has a built-in code or one of the type's
 * `codes`, at its row's severity (exempting only `unsupported` at `error` from a write refusal and `omitted` at `error`
 * from a drawing that threw).
 */
export const corpus = <M>(
  codec: Mermaid.Codec<M>,
  examples: ReadonlyArray<{ readonly name: string; readonly text: string }>
): Effect.Effect<LawResult & { readonly held: number; readonly total: number }> =>
  Effect.gen(function*() {
    const read = Mermaid.read([codec])
    const isModel = Schema.is(codec.diagram.schema)
    const unlisted = undeclared(codec.diagram)
    const readOne = (raw: string, back: boolean): { readonly model: M } | string => {
      const r = read(raw)
      const tail = back ? `\n${raw}` : ""
      const verb = back ? "read back" : "read"
      const bad = unlisted(raised(r))
      if (Option.isSome(bad)) return `${back ? "reads back" : "reads"} ${bad.value}${tail}`
      if (Result.isFailure(r)) return `does not ${verb}: ${explain(r.failure)}${tail}`
      return isModel(r.success.model) ? { model: r.success.model } : "reads to a model its type refuses"
    }
    const round = (text: string): { readonly model: M } | string => {
      const first = readOne(text, false)
      if (typeof first === "string") return first
      const written = Mermaid.write(codec)(first.model)
      const writing = unlisted(written.problems, true)
      const error = Array.findFirst(written.problems, Problem.isError)
      if (Option.isSome(writing)) return `writes ${writing.value}`
      if (Option.isSome(error)) return `does not write: ${error.value.message}`
      const again = readOne(written.text, true)
      if (typeof again === "string") return again
      return Patch.same(encode(codec.diagram, again.model), encode(codec.diagram, first.model))
        ? first
        : `reads back as another model:\n${written.text}`
    }
    /** Why a drawing of what the example read is no drawing, if it is not. */
    const drawn = ({ problems, scene }: Diagram.Drawn): Option.Option<string> => {
      const broke = Array.findFirst(problems, threw)
      if (Option.isSome(broke)) return Option.some(`draws with a throw: ${broke.value.message}`)
      const drawing = unlisted(problems)
      if (Option.isSome(drawing)) return Option.some(`draws ${drawing.value}`)
      return Number.isFinite(scene.width) ? Option.none() : Option.some("draws no scene with a finite size")
    }
    let held = 0
    let failure: LawResult | undefined
    for (const example of examples) {
      const r = round(example.text)
      const why = typeof r === "string"
        ? Option.some(r)
        : yield* Effect.map(Diagram.drawTotal(codec.diagram, r.model), drawn)
      if (Option.isSome(why)) failure ??= failed("corpus", example, why.value)
      else held++
    }
    return { ...(failure ?? passed("corpus")), held, total: examples.length }
  }).pipe(Effect.provideService(Text.TextMetrics, TestTextMetrics.make()))
