import { describe, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"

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
    it.effect(law.name, () => law({ runs: law === MotionLaws.playerLifecycleAndZeroLeak ? 10 : 60 }))
  }
})
