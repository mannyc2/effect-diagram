/**
 * M5's motion and morph faults: a signal carried on past its end (a curved one, a combinator) and a loop of a loop.
 * Every expected number is worked by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Signal from "effect-diagram/Signal"

describe("Signal carried on and looped (M5)", () => {
  const line = Signal.number(0, 100, { duration: 100 })
  const extend = <A>(s: Signal.Signal<A>) => Signal.extrapolate(s, { right: "extend" })

  it("carries a curved signal on along its end's slope, not held at its end", () => {
    // ease-in is cubic-bezier(0.42, 0, 1, 1): its last handle sits on its end, so its end's slope is the limit of
    // y′/x′ there, 1 / (1 − 0.42) = 1.7241. 100 ms past the end of a 100 ms run of 0 to 100: 100 + 100 × 1.7241.
    const eased = Signal.number(0, 100, { duration: 100, curve: "ease-in" })
    expect(extend(eased).sample(200)).toBeCloseTo(272.41, 1)
    expect(eased.sample(200)).toBe(100)
  })

  it("carries a combinator on as what it is built over carried on", () => {
    // The line at 150 ms carried on is 150: mapped ×2, 300 (a map held at its source's end read 200).
    expect(extend(Signal.map(line, (x) => x * 2)).sample(150)).toBe(300)
    // Reversed, 150 ms reads the line at 100 − 150 = −50 ms, carried on: −50.
    expect(Signal.extrapolate(Signal.reverse(line), { right: "extend" }).sample(150)).toBe(-50)
    // Left as they are, they read through their source, which holds its end.
    expect(Signal.map(line, (x) => x * 2).sample(150)).toBe(200)
  })

  it("loops an endless loop as itself, and a loop of a loop as one of the product", () => {
    // 250 ms into a 100 ms line looped is 50 ms in: 50 (`ms mod ∞` read the line at NaN, so 0).
    expect(Signal.loop(Signal.loop(line)).sample(250)).toBe(50)
    // Twice looped three times is six runs, 600 ms: 450 ms is 50 ms into the fifth; past 600 ms the end, 100.
    const six = Signal.loop(Signal.loop(line, 2), 3)
    expect([six.durationMs, six.sample(450), six.sample(700)]).toEqual([600, 50, 100])
  })
})
