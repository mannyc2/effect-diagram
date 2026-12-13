import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"

const { MotionLaws } = Testing

describe("the Motion laws", () => {
  for (
    const law of [
      MotionLaws.afterPreviousAssociative,
      MotionLaws.frameExactBoundaries,
      MotionLaws.noSilentOverlap,
      MotionLaws.extrapolationModes,
      MotionLaws.paintOnlySignalsPrepareOnce,
      MotionLaws.playerLifecycleAndZeroLeak,
      MotionLaws.cameraScopeAndFollow,
      MotionLaws.concurrentTargetClip,
      MotionLaws.specSchemaRoundTrip
    ]
  ) {
    it.effect(law.name, () =>
      Effect.gen(function*() {
        const r = yield* law({ runs: law === MotionLaws.playerLifecycleAndZeroLeak ? 10 : 60 })
        expect(r, `${r.law}: ${r.message} at ${Inspectable.toStringUnknown(r.counterexample)}`).toMatchObject({
          ok: true
        })
      }))
  }
})
