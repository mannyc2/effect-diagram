/** `Signal`'s constructors and combinators (spec 03 §3.4). Every expected number is worked by hand. */
import * as Signal from "@effect-diagram/motion/Signal"
import { describe, expect, it } from "@effect/vitest"
import * as Duration from "effect/Duration"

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

describe("Signal's constructors and combinators (spec 03 §3.4)", () => {
  const line = Signal.number(0, 100, { duration: 100 })

  it("reads a time as a Duration, as ms, and as a whole frame at an exact rate", () => {
    expect(line.durationMs).toBe(100)
    expect(Duration.toMillis(line.duration)).toBe(100)
    expect(line.at("50 millis")).toBe(50)
    expect(line.sample(50)).toBe(50)
    // Frame 3 at 60 a second is 50 ms. At 29.97 (30000 / 1001), frame 2 is 2 × 1001 / 30 = 66.7333 ms.
    expect(Signal.atFrame(line, 3, 60)).toBe(50)
    expect(Signal.atFrame(line, 2, [30000, 1001])).toBeCloseTo(66.7333, 4)
  })

  it("holds a constant, ramps colours, and waves", () => {
    expect([Signal.constant(7, 100).sample(50), Signal.constant(7, 100).durationMs]).toEqual([7, 100])
    expect(Signal.constant(7).durationMs).toBe(0)
    // Black to white: #636363 halfway (OKLab), each end held outside.
    const ramp = Signal.colorRamp([{ at: 0, color: "#000000" }, { at: 1, color: "#ffffff" }], 1000)
    expect([ramp.sample(-10), ramp.sample(500), ramp.sample(2000)]).toEqual(["#000000", "#636363", "#ffffff"])
    // A sine of 2 every 1000 ms: its top a quarter in, its bottom three quarters in; a quarter's phase starts on top.
    const wave = Signal.wave({ period: 1000, amplitude: 2 })
    expect([wave.durationMs, wave.sample(250), wave.sample(750)]).toEqual([1000, 2, -2])
    expect(wave.sample(500)).toBeCloseTo(0, 12)
    expect(Signal.wave({ period: 1000, amplitude: 2, phase: 0.25 }).sample(0)).toBe(2)
  })

  it("zips two signals for as long as the longer, the shorter held at its end", () => {
    const slow = Signal.number(0, 100, { duration: 200 })
    const both = Signal.zip(line, slow)
    expect(both.durationMs).toBe(200)
    expect(both.sample(50)).toEqual([50, 25])
    expect(both.sample(150)).toEqual([100, 75])
    expect(Signal.zipWith(line, slow, (a, b) => a + b).sample(50)).toBe(75)
  })

  it("delays, stretches and slices", () => {
    const late = Signal.delay(line, 30)
    const long = Signal.stretch(line, 2)
    const part = Signal.slice(line, 20, 60)
    expect([late.durationMs, late.sample(80)]).toEqual([130, 50])
    expect([long.durationMs, long.sample(100)]).toEqual([200, 50])
    // From 20 to 60 ms of the line, starting at 0: 30 at 10 ms, and its ends held outside.
    expect([part.durationMs, part.sample(10), part.sample(-5), part.sample(100)]).toEqual([40, 30, 20, 60])
  })

  it("computes a signal from others lazily; a read of itself at the time it is read at is a cycle", () => {
    // A recurrence reads itself at another time: 1 at 0, one more every 50 ms.
    const steps: Signal.Signal<number> = Signal.computed(100, (ms) => (ms <= 0 ? 1 : steps.sample(ms - 50) + 1))
    expect(steps.sample(100)).toBe(3)
    const self: Signal.Signal<number> = Signal.computed(100, (ms) => self.sample(ms))
    expect(() => self.sample(10)).toThrow(Signal.SignalError)
    expect(() => self.sample(10)).toThrow(expect.objectContaining({ reason: "Cycle" }))
  })
})
