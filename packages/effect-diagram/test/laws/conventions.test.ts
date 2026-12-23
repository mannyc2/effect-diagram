/** The conventions' laws (spec 01 §3): brands and guards, dual parity, durations, the look around a draw. */
import { describe, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"
import { example, Toy } from "../toy.ts"

describe("the conventions' laws", () => {
  it.effect("typeIdGuardLaw: brands survive the library's transforms, and no guard takes a stray key", () =>
    Testing.EffectLaws.typeIdGuardLaw)

  it.effect("durationValidationLaw: times parse once and are checked for what they are for", () =>
    Testing.EffectLaws.durationValidationLaw)

  it.effect("pipeableAndDualParityLaw: duals agree with their subject first or piped", () =>
    Testing.EffectLaws.pipeableAndDualParityLaw(Toy, example).pipe(Effect.provide(Testing.fixedText())))

  it.effect("lookOverrideCompositionLaw: overrides compose, and an explicit look wins", () =>
    Testing.ContextLaws.lookOverrideCompositionLaw(Toy, example).pipe(Effect.provide(Testing.fixedText())))
})
