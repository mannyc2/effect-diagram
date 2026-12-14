/**
 * A patch that has applied, its paths as positions in the document as each operation found it: what the board records
 * of a landed change (`Landed`), which a patch made against an older version is moved past (`rebase.ts`) and a drag in
 * hand reads (`Conflict`). Plain JSON steps, on a model's encoding or on the look.
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Part from "@effect-diagram/doc/Part"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Array from "effect/Array"
import * as JsonPatch from "effect/JsonPatch"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import type { BoardDoc } from "./boardTypes.ts"

/**
 * Plain RFC 6902 operations on a JSON document, which has no parts to name by id (a look, or a patch already resolved
 * to positions): Effect's `JsonPatch`, which throws on a path it cannot follow.
 */
export const applyPlain = (doc: unknown, patch: Patch.Patch): Result.Result<Schema.Json, unknown> =>
  Result.try(() => JsonPatch.apply(patch, Patch.toJson(doc)))

/** A model as the document a patch's positions are read in: its Schema's encoding, else the model as it is. */
export const encoded = <M, E>(diagram: Diagram.Diagram<M, E>, model: M): unknown =>
  Result.getOrElse(Schema.encodeUnknownResult(diagram.schema)(model), () => model)

/** A pointer's tokens; none when it is no strict RFC 6901 pointer. */
const tokensOf = (pointer: string): Array<string> => Option.getOrElse(Part.tokens(pointer), (): Array<string> => [])

/** What a patch applies to: a document's model and look. */
export type On<M> = Pick<BoardDoc<M>, "model" | "look">

/**
 * A patch that has just applied to the target, its paths as positions, each against the document as its operation
 * finds it (a trailing `/-` as the length it appends at). A model patch's id-pointers resolve as `Patch.apply`
 * resolved them, a look's paths are positions already.
 */
export const positions = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  s: On<M>,
  target: "model" | "look",
  patch: Patch.Patch
): Patch.Patch => (target === "look" ? walked(s.look, patch) : modelPositions(diagram, s.model, patch))

/** A patch that has just applied to a model, its paths as positions (`positions`). */
export const modelPositions = <M, E>(diagram: Diagram.Diagram<M, E>, model: M, patch: Patch.Patch): Patch.Patch =>
  walked(encoded(diagram, model), Result.getOrElse(Patch.resolve(diagram)(model, patch), () => patch))

/** Positions resolved, walked op by op on the document each finds, a trailing `/-` as the length it appends at. */
const walked = (doc: unknown, resolved: Patch.Patch): Patch.Patch => {
  let at: unknown = doc
  return Array.map(resolved, (op) => {
    const toks = tokensOf(op.path)
    const last = toks.length - 1
    const appends = op.op === "add" && toks[last] === "-"
    const parent = appends ? Part.valueAt(at, toks.slice(0, -1)) : undefined
    if (Array.isArray(parent)) toks[last] = String(parent.length)
    const r = applyPlain(at, [op])
    if (Result.isSuccess(r)) at = r.success
    return Array.isArray(parent) ? { ...op, path: Part.pointer(toks) } : op
  })
}
