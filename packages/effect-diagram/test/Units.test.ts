/**
 * `Units.millisUnsafe` (specs/01-effect-conventions.md §2.2; FINISH M6, Phase 0): the door a plain function parses a
 * time through checks every input for its kind, a number as a string. It let a number through unchecked, so
 * `{ duration: -1 }` and `{ duration: NaN }` reached the kernels where `"-1 millis"` threw.
 *
 * By hand: a clip is finite and at least 0, an offset is finite, a loop is at least 0 and may last `Infinity`; the
 * message is `not a <kind> duration: <input>`.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Scene from "effect-diagram/Scene"
import * as Transition from "effect-diagram/Transition"
import * as Units from "effect-diagram/Units"
import * as Duration from "effect/Duration"

describe("Units.millisUnsafe", () => {
  it("gives the milliseconds of each way to write 480 ms, an offset under 0 and a loop without end", () => {
    expect([
      Units.millisUnsafe(480),
      Units.millisUnsafe("480 millis"),
      Units.millisUnsafe("0.48 seconds"),
      Units.millisUnsafe(Duration.millis(480))
    ]).toEqual([480, 480, 480, 480])
    expect([Units.millisUnsafe(0), Units.millisUnsafe(-150, "offset"), Units.millisUnsafe(Infinity, "loop")]).toEqual([
      0,
      -150,
      Infinity
    ])
  })

  it("throws InvalidDuration for a number that is not a time of its kind, as for a string that is not", () => {
    const cases: ReadonlyArray<readonly [Duration.Input, Units.DurationKind, string]> = [
      [-1, "clip", "not a clip duration: -1"],
      ["-1 millis", "clip", "not a clip duration: -1 millis"],
      [Number.NaN, "clip", "not a clip duration: NaN"],
      [Infinity, "clip", "not a clip duration: Infinity"],
      [Number.NaN, "offset", "not a offset duration: NaN"],
      [Infinity, "offset", "not a offset duration: Infinity"],
      [-1, "loop", "not a loop duration: -1"],
      [Number.NaN, "loop", "not a loop duration: NaN"]
    ]
    for (const [input, kind, message] of cases) {
      expect(() => Units.millisUnsafe(input, kind), message).toThrow(Units.InvalidDuration)
      expect(() => Units.millisUnsafe(input, kind), message).toThrow(message)
    }
  })

  it("so a transition asked to last -1 ms or NaN ms throws, where it took its default length", () => {
    const from = Scene.empty(10, 10)
    const to = Scene.empty(20, 10)
    expect(() => Transition.between(from, to, { duration: -1 })).toThrow("not a clip duration: -1")
    expect(() => Transition.between(from, to, { duration: Number.NaN })).toThrow("not a clip duration: NaN")
    // A length of 0 is a clip: the transition is at its end from the start.
    expect(Transition.between(from, to, { duration: 0 }).at(0).width).toBe(20)
  })
})
