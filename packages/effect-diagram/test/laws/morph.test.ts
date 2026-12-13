/** The morph laws (spec 03 §4): blends that never collapse, pop, cross or go illegible; springs and curves exact. */
import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"

describe("the morph laws", () => {
  it.effect("noCollapseLaw: a mark blended with itself turned keeps its area, a half turn too", () =>
    Effect.gen(function*() {
      const r = yield* Testing.MorphLaws.noCollapseLaw({ runs: 200 })
      expect(r, r.message).toEqual({ law: "noCollapse", ok: true })
    }))

  it.effect("unionContinuityLaw: every mark of the union fades with the weights", () =>
    Effect.gen(function*() {
      const r = yield* Testing.MorphLaws.unionContinuityLaw({ runs: 200 })
      expect(r, r.message).toEqual({ law: "unionContinuity", ok: true })
    }))

  it.effect("noBowTieLaw: star-shaped polygons morph through simple polygons", () =>
    Effect.gen(function*() {
      const r = yield* Testing.MorphLaws.noBowTieLaw({ runs: 100 })
      expect(r, r.message).toEqual({ law: "noBowTie", ok: true })
    }))

  it.effect("contrastNeverBelowLaw: a guarded text stands at 4.5 on its card all the way", () =>
    Effect.gen(function*() {
      const r = yield* Testing.MorphLaws.contrastNeverBelowLaw({ runs: 100 })
      expect(r, r.message).toEqual({ law: "contrastNeverBelow", ok: true })
    }))

  it.effect("stepSemigroupLaw: two steps are one step of their sum", () =>
    Effect.gen(function*() {
      const r = yield* Testing.MorphLaws.stepSemigroupLaw({ runs: 300 })
      expect(r, r.message).toEqual({ law: "stepSemigroup", ok: true })
    }))

  it.effect("retargetC1Law: a new target keeps the value and the velocity", () =>
    Effect.gen(function*() {
      const r = yield* Testing.MorphLaws.retargetC1Law({ runs: 300 })
      expect(r, r.message).toEqual({ law: "retargetC1", ok: true })
    }))

  it.effect("curveStartVelocityLaw: a sprung curve starts at its spring's velocity and lands on 1", () =>
    Effect.gen(function*() {
      const r = yield* Testing.MorphLaws.curveStartVelocityLaw({ runs: 300 })
      expect(r, r.message).toEqual({ law: "curveStartVelocity", ok: true })
    }))
})
