/**
 * Maps blended by weight (`Morph.blendTransforms`): the way round they turn, the area they keep, and weights that are
 * none.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import * as Geometry from "@effect-diagram/scene/Geometry"
import { describe, expect, it } from "@effect/vitest"
import { approxMatrix, rotationMatrix, turnDeg } from "./fixtures.ts"

describe("Morph: blendTransforms()", () => {
  it("turns the shortest way round by default and averages raw angles under rotation: literal", () => {
    approxMatrix(Morph.blendTransforms([turnDeg(350), turnDeg(10)], [0.75, 0.25]), turnDeg(-5), 9)
    approxMatrix(Morph.blendTransforms([turnDeg(170), turnDeg(190)], [0.5, 0.5]), turnDeg(180), 9)
    approxMatrix(
      Morph.blendTransforms([turnDeg(170), turnDeg(190)], [0.5, 0.5], { rotation: "literal" }),
      turnDeg(0),
      9
    )
  })

  it("preserves area on a half-turn in polar form while matrix mode collapses linear entries to zero", () => {
    const halfPolar = Morph.blendTransforms([turnDeg(0), turnDeg(180)], [0.5, 0.5])
    approxMatrix(halfPolar, turnDeg(90), 9)
    expect(Geometry.det(halfPolar)).toBeCloseTo(1, 9)
    approxMatrix(Morph.blendTransforms([turnDeg(0), turnDeg(180)], [0.5, 0.5], { transform: "matrix" }), [
      0,
      0,
      0,
      0,
      0,
      0
    ], 9)
  })

  it("unwraps multi-way rotations about the chosen anchor index", () => {
    const turns = [turnDeg(170), turnDeg(-170), turnDeg(0)]
    const thirds = [1 / 3, 1 / 3, 1 / 3]
    approxMatrix(Morph.blendTransforms(turns, thirds), turnDeg(120), 9)
    approxMatrix(Morph.blendTransforms(turns, thirds, { anchor: 2 }), turnDeg(0), 9)
  })

  it("normalizes sub-unit weights, falls back to matrix average on reflections, and handles empty or zero weights", () => {
    const m0 = rotationMatrix(0, 10, 20)
    const m180 = rotationMatrix(Math.PI, 30, 60)
    approxMatrix(Morph.blendTransforms([m0, m180], [0.2, 0.2]), Morph.blendTransforms([m0, m180], [0.5, 0.5]), 9)
    approxMatrix(Morph.blendTransforms([Geometry.ID, [-1, 0, 0, 1, 0, 0]], [0.5, 0.5]), [0, 0, 0, 1, 0, 0], 9)
    expect(Morph.blendTransforms([m0, m180], [0, 0])).toEqual(m0)
    expect(Morph.blendTransforms([], [])).toEqual(Geometry.ID)
    expect(Morph.blendTransforms([m0, m180], [0, 1])).toEqual(m180)
  })
})
