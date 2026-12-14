/** Layer 0's plain laws (spec 02 §4): the camera, colour blending and gamut, and the viewport's Schema. */
import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Effect from "effect/Effect"

describe("the scene laws", () => {
  it.effect("zoomAnchorLaw: zoom keeps the point under the pointer to half a pixel", () =>
    Effect.gen(function*() {
      const r = yield* Testing.SceneLaws.zoomAnchorLaw({ runs: 200 })
      expect(r, r.message).toEqual({ law: "zoomAnchor", ok: true })
    }))

  it.effect("projectUnprojectRoundTripLaw: unproject undoes project", () =>
    Effect.gen(function*() {
      const r = yield* Testing.SceneLaws.projectUnprojectRoundTripLaw({ runs: 200 })
      expect(r, r.message).toEqual({ law: "projectUnprojectRoundTrip", ok: true })
    }))

  it.effect("flightLaw: a camera flies van Wijk and Nuij's closed form, a deep zoom too", () =>
    Effect.gen(function*() {
      const r = yield* Testing.SceneLaws.flightLaw({ runs: 300 })
      expect(r, r.message).toEqual({ law: "flight", ok: true })
    }))

  it.effect("mixContinuous: blends move as little as their weights", () =>
    Effect.gen(function*() {
      const r = yield* Testing.SceneLaws.mixContinuous({ runs: 200 })
      expect(r, r.message).toEqual({ law: "mixContinuous", ok: true })
    }))

  it.effect("mixOklabAgrees: two colours blend one way", () =>
    Effect.gen(function*() {
      const r = yield* Testing.SceneLaws.mixOklabAgrees({ runs: 200 })
      expect(r, r.message).toEqual({ law: "mixOklabAgrees", ok: true })
    }))

  it.effect("inGamut: every colour written shows in its gamut", () =>
    Effect.gen(function*() {
      const r = yield* Testing.SceneLaws.inGamut({ runs: 200 })
      expect(r, r.message).toEqual({ law: "inGamut", ok: true })
    }))

  it.effect("viewportSchemaRoundTrip: a viewport survives JSON", () =>
    Effect.gen(function*() {
      const r = yield* Testing.SceneLaws.viewportSchemaRoundTrip({ runs: 100 })
      expect(r, r.message).toEqual({ law: "viewportSchemaRoundTrip", ok: true })
    }))
})
