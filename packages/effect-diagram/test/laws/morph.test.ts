/** The morph laws (spec 03 §4): blends that never collapse, pop, cross or go illegible; springs and curves exact. */
import { describe, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"

describe("the morph laws", () => {
  it.effect("noCollapseLaw: a mark blended with itself turned keeps its area, a half turn too", () =>
    Testing.MorphLaws.noCollapseLaw({ runs: 200 }))

  it.effect("unionContinuityLaw: every mark of the union fades with the weights", () =>
    Testing.MorphLaws.unionContinuityLaw({ runs: 200 }))

  it.effect("noBowTieLaw: star-shaped polygons morph through simple polygons", () =>
    Testing.MorphLaws.noBowTieLaw({ runs: 100 }))

  it.effect("contrastNeverBelowLaw: a guarded text stands at 4.5 on its card all the way", () =>
    Testing.MorphLaws.contrastNeverBelowLaw({ runs: 100 }))

  it.effect("stepSemigroupLaw: two steps are one step of their sum", () =>
    Testing.MorphLaws.stepSemigroupLaw({ runs: 300 }))

  it.effect("retargetC1Law: a new target keeps the value and the velocity", () =>
    Testing.MorphLaws.retargetC1Law({ runs: 300 }))

  it.effect("curveStartVelocityLaw: a sprung curve starts at its spring's velocity and lands on 1", () =>
    Testing.MorphLaws.curveStartVelocityLaw({ runs: 300 }))
})
