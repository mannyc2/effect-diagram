/** Layer 0's plain laws (spec 02 §4): the camera, colour blending and gamut, and the viewport's Schema. */
import { describe, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"

describe("the scene laws", () => {
  it.effect("zoomAnchorLaw: zoom keeps the point under the pointer to half a pixel", () =>
    Testing.SceneLaws.zoomAnchorLaw({ runs: 200 }))

  it.effect("projectUnprojectRoundTripLaw: unproject undoes project", () =>
    Testing.SceneLaws.projectUnprojectRoundTripLaw({ runs: 200 }))

  it.effect("flightLaw: a camera flies van Wijk and Nuij's closed form, a deep zoom too", () =>
    Testing.SceneLaws.flightLaw({ runs: 300 }))

  it.effect("mixContinuous: blends move as little as their weights", () =>
    Testing.SceneLaws.mixContinuous({ runs: 200 }))

  it.effect("mixOklabAgrees: two colours blend one way", () => Testing.SceneLaws.mixOklabAgrees({ runs: 200 }))

  it.effect("inGamut: every colour written shows in its gamut", () => Testing.SceneLaws.inGamut({ runs: 200 }))

  it.effect("viewportSchemaRoundTrip: a viewport survives JSON", () =>
    Testing.SceneLaws.viewportSchemaRoundTrip({ runs: 100 }))
})
