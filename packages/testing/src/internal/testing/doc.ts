/**
 * The plain document helpers of the testing group: a model encoded through its Schema, a document whose references
 * the checker's own fixes connect, and every string of one made well-formed UTF-16. No Effect.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Data from "@effect-diagram/doc/Data"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/** A JSON object, as an encoded model and its parts are. */
export type Rec = { readonly [key: string]: unknown }

/** Whether a value is a JSON object (not an array, not null). */
export const isRec: (u: unknown) => u is Rec = Predicate.isObject

/** A record as it is, else an empty one. */
export const rec = (u: unknown): Rec => (isRec(u) ? u : {})

/** A model encoded through its Schema; the model itself when it does not encode. */
export const encode = <M, E>(diagram: Diagram.Diagram<M, E>, model: unknown): unknown =>
  Result.getOrElse(Schema.encodeUnknownResult(diagram.schema)(model), () => model)

/**
 * Applies the first error's fix until none is left: a duplicate is renamed, a reference retargets to the nearest id
 * however many edits away (a random name is rarely within a fix's reach, and removals would leave few references).
 * A fix lands on a document that does not check yet, so it goes through `Patch.applyUnchecked` (`Patch.applyUnknown`
 * checks the result and gives back no document).
 */
export const connect = <M, E>(diagram: Diagram.Diagram<M, E>, doc: unknown): unknown => {
  const applyTo = Patch.applyUnchecked(diagram)
  let at = doc
  for (let round = 0; round < 100; round++) {
    const fix = Array.findFirst(
      Data.problems(diagram.schema, at, { reach: Infinity }).problems,
      (p) => Problem.isError(p) && p.fix !== undefined
    )
    if (Option.isNone(fix) || fix.value.fix === undefined) break
    const next = applyTo(at, fix.value.fix)
    if (Result.isFailure(next)) break
    at = next.success
  }
  return at
}

/** A lone surrogate: a high one with no low one after it, or a low one with no high one before it. */
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

const well = (s: string): string => String.replace(s, LONE, "?")

/** Every string in an encoded model, keys too, as well-formed UTF-16: a lone surrogate becomes `?`. */
export const wellFormed = (u: unknown): unknown =>
  typeof u === "string"
    ? well(u)
    : Array.isArray(u)
    ? Array.map(u, wellFormed)
    : isRec(u)
    ? Record.fromEntries(Array.map(Record.toEntries(u), ([k, v]) => [well(k), wellFormed(v)] as const))
    : u
