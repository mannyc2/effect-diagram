/**
 * Parcel and its mitten are diagram types like any other: each passes every law the library holds its own types to
 * (`Testing.laws`: the line form's round trip, drawing that never fails, a fit at every width, patches undone, the
 * look's contrast, honest layout, a still redraw, groups that compose, paint that moves nothing, the camera and the
 * reduced form), over its guide example and the random states its Schema draws. Parcel's own drags keep the feel laws
 * (`./feel-laws.ts`, a test file for each group of parts).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Mitten from "../src/Mitten.ts"
import * as Parcel from "../src/Parcel.ts"

/** The laws that failed, each with why. */
const failed = (results: ReadonlyArray<Testing.LawResult>): ReadonlyArray<string> =>
  Array.map(Array.filter(results, (result) => !result.ok), (result) => `${result.law}: ${result.message ?? ""}`)

describe("the library's laws", () => {
  it.effect("hold for Parcel", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Parcel.Parcel)
      expect(results).toHaveLength(11)
      expect(failed(results)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("hold for its mitten", () =>
    Effect.gen(function*() {
      const results = yield* Testing.laws(Mitten.Mitten)
      expect(results).toHaveLength(11)
      expect(failed(results)).toEqual([])
    }).pipe(Effect.provide(Testing.fixedText())))
})
