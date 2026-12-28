/** A transition's length, checked as `Units.millisUnsafe` checks a clip's: what is no length throws. */
import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"

describe("Transition.between", () => {
  it("asked to last -1 ms or NaN ms throws, where it took its default length", () => {
    const from = Scene.empty(10, 10)
    const to = Scene.empty(20, 10)
    expect(() => Transition.between(from, to, { duration: -1 })).toThrow("not a clip duration: -1")
    expect(() => Transition.between(from, to, { duration: Number.NaN })).toThrow("not a clip duration: NaN")
    // A length of 0 is a clip: the transition is at its end from the start.
    expect(Transition.between(from, to, { duration: 0 }).at(0).width).toBe(20)
  })
})
