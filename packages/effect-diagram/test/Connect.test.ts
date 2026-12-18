/**
 * The testing group's `connect` (how `Testing.arbitrary` turns a Schema's random draw into a model whose references
 * resolve) applies a round's fixes of one kind together, and connects every document as one fix at a time did: the
 * same document, for every built-in type, from raw Schema draws whose names mostly name nothing.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Data from "effect-diagram/Data"
import type * as Diagram from "effect-diagram/Diagram"
import * as Patch from "effect-diagram/Patch"
import * as Problem from "effect-diagram/Problem"
import { all as builtins } from "effect-diagram/Types"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { connect, encode, wellFormed } from "../../testing/src/internal/testing/doc.ts"

/** `connect` as it was: the first error's fix, one a round, the document checked again after each. */
const oneAtATime = <M, E>(diagram: Diagram.Diagram<M, E>, doc: unknown): { readonly doc: unknown; rounds: number } => {
  const applyTo = Patch.applyUnchecked(diagram)
  let at = doc
  let rounds = 0
  for (; rounds < 100; rounds++) {
    const fix = Array.findFirst(
      Data.problems(diagram.schema, at, { reach: Infinity }).problems,
      (p) => Problem.isError(p) && p.fix !== undefined
    )
    if (Option.isNone(fix) || fix.value.fix === undefined) break
    const next = applyTo(at, fix.value.fix)
    if (Result.isFailure(next)) break
    at = next.success
  }
  return { doc: at, rounds }
}

describe("connect", () => {
  it.effect("connects every type's raw draws as one fix at a time did", () =>
    Effect.gen(function*() {
      let fixes = 0
      for (const { diagram } of builtins) {
        const raw = yield* Arbitrary.sampleEffect(Arbitrary.schema(diagram.schema), { count: 12, seed: 1, size: 8 })
        for (const model of raw) {
          const doc = wellFormed(encode(diagram, model))
          const before = oneAtATime(diagram, doc)
          fixes += before.rounds
          expect(connect(diagram, doc), diagram.name).toStrictEqual(before.doc)
        }
      }
      // The draws needed fixing: a law of nothing would pass as well.
      expect(fixes).toBeGreaterThan(100)
    }))
})
