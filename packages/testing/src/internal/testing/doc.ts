/**
 * The plain document helpers of the testing group: a model encoded through its Schema, a document whose references
 * the checker's own fixes connect, and every string of one made well-formed UTF-16. No Effect.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Data from "@effect-diagram/doc/Data"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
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

/** A Schema's encoder, made once for each Schema. */
const encoderOf = /*#__PURE__*/ memoize((schema: Schema.Codec<unknown, unknown>) => Schema.encodeUnknownResult(schema))

/** A model encoded through its Schema, or why it does not encode. */
export const encodeResult = <M, E>(diagram: Diagram.Diagram<M, E>, model: unknown) => encoderOf(diagram.schema)(model)

/** A model encoded through its Schema; the model itself when it does not encode. */
export const encode = <M, E>(diagram: Diagram.Diagram<M, E>, model: unknown): unknown =>
  Result.getOrElse(encodeResult(diagram, model), () => model)

/** An error with a fix, and the fix. */
type Fixable = Problem.Problem & { readonly fix: Patch.Patch }

const fixable = (p: Problem.Problem): p is Fixable => Problem.isError(p) && p.fix !== undefined

/** The part a problem is at: its pointer's collection and token (`/nodes/a/label` is at `/nodes/a`). */
const partAt = (at: string): string => Array.join(Array.take(String.split(at, "/"), 3), "/")

/** The checker's fixes that land as one: duplicates renamed, or references retargeted. */
const together: ReadonlySet<string> = /*#__PURE__*/ new Set(["duplicate-id", "dangling-ref"])

/**
 * The fixes one round applies: the first error's, and with it each next fix of the same kind, while each is one
 * `replace` on a part no fix of the round touches. Those are the fixes one at a time would make in turn: a rename
 * takes the free name the ones before it left (the checker counts them), and a retarget names an id no other
 * retarget changes. A second fix on one part waits a round, as its choice reads the first (an edge's other end).
 */
const roundOf = (fixes: ReadonlyArray<Fixable>): Array<Fixable> => {
  const [head, ...rest] = fixes
  if (head === undefined) return []
  const single = (f: Fixable) => f.fix.length === 1 && f.fix[0]?.op === "replace"
  if (!together.has(head.code) || !single(head)) return [head]
  const parts = new Set([partAt(head.at)])
  const out = [head]
  for (const f of rest) {
    if (f.code !== head.code || !single(f)) break
    const part = partAt(f.at)
    if (parts.has(part)) continue
    parts.add(part)
    out.push(f)
  }
  return out
}

/**
 * Applies the errors' fixes until none is left: a duplicate is renamed, a reference retargets to the nearest id
 * however many edits away (a random name is rarely within a fix's reach, and removals would leave few references).
 * Each round applies the first error's fix, with the fixes of its kind that land as one (`roundOf`), so a document
 * with many references is connected in a few checks, not one for each; a round that does not apply as one applies
 * its first fix alone. A fix lands on a document that does not check yet, so it goes through `Patch.applyUnchecked`
 * (`Patch.applyUnknown` checks the result and gives back no document).
 */
export const connect = <M, E>(diagram: Diagram.Diagram<M, E>, doc: unknown): unknown => {
  const applyTo = Patch.applyUnchecked(diagram)
  let at = doc
  for (let round = 0; round < 100; round++) {
    const fixes = roundOf(Array.filter(Data.problems(diagram.schema, at, { reach: Infinity }).problems, fixable))
    const [head] = fixes
    if (head === undefined) break
    const whole = fixes.length > 1 ? applyTo(at, Array.flatMap(fixes, (f) => f.fix)) : undefined
    const next = whole !== undefined && Result.isSuccess(whole) ? whole : applyTo(at, head.fix)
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
