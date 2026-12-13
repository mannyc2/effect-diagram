/** The conventions' laws (spec 01 §3): brands and guards, dual parity, durations, the look around a draw. */
import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"
import { example, Toy } from "../toy.ts"

describe("the conventions' laws", () => {
  it("typeIdGuardLaw: brands survive the library's transforms, and no guard takes a stray key", () => {
    const r = Testing.EffectLaws.typeIdGuardLaw()
    expect(r, r.message).toEqual({ law: "typeIdGuard", ok: true })
  })

  it("durationValidationLaw: times parse once and are checked for what they are for", () => {
    const r = Testing.EffectLaws.durationValidationLaw()
    expect(r, r.message).toEqual({ law: "durationValidation", ok: true })
  })

  it.effect("pipeableAndDualParityLaw: duals agree with their subject first or piped", () =>
    Effect.gen(function*() {
      const r = yield* Testing.EffectLaws.pipeableAndDualParityLaw(Toy, example)
      expect(r, r.message).toEqual({ law: "pipeableAndDualParity", ok: true })
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("lookOverrideCompositionLaw: overrides compose, and an explicit look wins", () =>
    Effect.gen(function*() {
      const r = yield* Testing.ContextLaws.lookOverrideCompositionLaw(Toy, example)
      expect(r, r.message).toEqual({ law: "lookOverrideComposition", ok: true })
    }).pipe(Effect.provide(Testing.fixedText())))
})
