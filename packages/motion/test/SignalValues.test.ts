/**
 * What `Signal`'s constructors give: at their ends, between them, and where there is little to go on (no length, no
 * stops, one frame). Each number is worked by hand, most from a line from 10 to 30 over 400 ms: 5 more every 100 ms.
 */
import * as Curve from "@effect-diagram/morph/Curve"
import * as Signal from "@effect-diagram/motion/Signal"
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

const at = <A>(signal: Signal.Signal<A>, ...times: ReadonlyArray<number>) => Array.map(times, (t) => signal.sample(t))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const square = Curve.custom((x) => x * x)
const cube = Curve.custom((x) => x * x * x)

describe("a number, a point and a pose", () => {
  it("go evenly from the first to the second", () => {
    expect(at(Signal.number(10, 30, { duration: 400 }), 0, 100, 200, 400)).toEqual([10, 15, 20, 30])
    expect(at(Signal.point({ x: 10, y: 100 }, { x: 30, y: 40 }, { duration: 400 }), 0, 100, 400)).toEqual([
      { x: 10, y: 100 },
      { x: 15, y: 85 },
      { x: 30, y: 40 }
    ])
  })

  it("blend each number either pose gives, one the other leaves out from where it holds still", () => {
    const pose = Signal.pose({ x: 10, scale: 2 }, { x: 30, rotate: 40 }, { duration: 400 })
    expect(pose.sample(100)).toMatchObject({ x: 15, rotate: 10, scale: 1.75 })
  })

  it("are at their end at once with no length, and at their start only before it, carried on", () => {
    const jump = Signal.number(10, 30, { duration: 0 })
    expect(at(jump, -1, 0, 1)).toEqual([30, 30, 30])
    expect(at(Signal.extrapolate(jump, { left: "extend" }), -1, 0)).toEqual([10, 30])
  })
})

describe("a colour", () => {
  it("goes through OKLab, or round OKLCH's hues when asked", () => {
    // Red and blue lie far apart in hue: the straight way between them and the way round are two colours.
    const mix = (space: "oklab" | "oklch") => Option.getOrThrow(Color.mix("#ff0000", "#0000ff", 0.25, { space }))
    const read = (space?: "oklab" | "oklch") => Signal.color("#ff0000", "#0000ff", { duration: 400, space }).sample(100)
    expect([read(), read("oklab"), read("oklch")]).toEqual([mix("oklab"), mix("oklab"), mix("oklch")])
    expect(mix("oklab")).not.toBe(mix("oklch"))
  })

  it("goes no further than either end, however its curve runs", () => {
    const past = (over: number) =>
      Signal.color("#102030", "#405060", { duration: 400, curve: Curve.custom(() => over) })
    expect([past(-0.5).sample(200), past(1.5).sample(200)]).toEqual(["#102030", "#405060"])
  })

  it("changes over halfway when the two can't be blended", () => {
    expect(at(Signal.color("accent", "surface", { duration: 400 }), 0, 199, 200, 400)).toEqual(
      ["accent", "accent", "surface", "surface"]
    )
  })
})

describe("a colour ramp", () => {
  const black = "#000000"
  const white = "#ffffff"

  it("holds the first stop before it and the last after, whatever order they are given in", () => {
    // Black to white is #636363 halfway in OKLab.
    const ramp = Signal.colorRamp([{ at: 0.75, color: white }, { at: 0.25, color: black }], 400)
    expect(ramp.durationMs).toBe(400)
    expect(at(ramp, 0, 50, 100, 200, 300, 350, 400)).toEqual([black, black, black, "#636363", white, white, white])
  })

  it("jumps where two stops share a place", () => {
    const stops = [{ at: 0, color: black }, { at: 0.5, color: black }, { at: 0.5, color: white }, {
      at: 1,
      color: white
    }]
    expect(at(Signal.colorRamp(stops, 400), 100, 200, 201, 300)).toEqual([black, black, white, white])
  })

  it("is one colour with one stop, and transparent with none", () => {
    expect(at(Signal.colorRamp([{ at: 0.5, color: "#123456" }], 400), 0, 200, 400)).toEqual(
      ["#123456", "#123456", "#123456"]
    )
    expect(at(Signal.colorRamp([], 400), 0, 400)).toEqual(["transparent", "transparent"])
  })
})

describe("keyframes", () => {
  const frames = (
    list: ReadonlyArray<{ readonly at: number; readonly value: number; readonly curve?: Signal.CurveInput }>
  ) => Signal.keyframes(list, { duration: 400, interpolate: lerp })

  it("hold the first before it and the last after, whatever order they are given in", () => {
    // From 10 at 100 ms to 40 at 300: 15 more every 100 ms.
    const two = frames([{ at: 0.75, value: 40 }, { at: 0.25, value: 10 }])
    expect(two.durationMs).toBe(400)
    expect(at(two, 0, 100, 200, 300, 400)).toEqual([10, 10, 25, 40, 40])
  })

  it("are each reached along their own curve", () => {
    // Halfway in time along the square is a quarter of the way from 10 to 50, along the cube an eighth from 50 to 90.
    const three = frames([{ at: 0, value: 10, curve: cube }, { at: 0.5, value: 50, curve: square }, {
      at: 1,
      value: 90,
      curve: cube
    }])
    expect(at(three, 100, 200, 300)).toEqual([20, 50, 55])
  })

  it("jump where two share a place", () => {
    const jump = frames([{ at: 0, value: 0 }, { at: 0.5, value: 10 }, { at: 0.5, value: 40 }, { at: 1, value: 60 }])
    expect(at(jump, 100, 200, 300)).toEqual([5, 10, 50])
  })

  it("can't be read when there are none", () => {
    expect(() => frames([]).sample(0)).toThrow(Signal.SignalError)
  })
})

describe("a wave", () => {
  it("is a sine of 1 for one period unless told", () => {
    const wave = Signal.wave({ period: 400 })
    expect(wave.durationMs).toBe(400)
    expect(at(wave, 0, 100, 300)).toEqual([0, 1, -1])
  })

  it("goes on for its duration, from its phase, as high as its amplitude", () => {
    const wave = Signal.wave({ period: 400, amplitude: 3, phase: 0.5, duration: 1000 })
    expect(wave.durationMs).toBe(1000)
    // Half a period in, it goes down first: at its lowest after 100 ms, its highest after 300, and lowest again at 900.
    expect(at(wave, 100, 300, 900)).toEqual([-3, 3, -3])
  })

  it("with no period stands where its phase has it", () => {
    expect(at(Signal.wave({ period: 0, amplitude: 3, phase: 0.25, duration: 100 }), 0, 50)).toEqual([3, 3])
  })
})

describe("a point along an outline", () => {
  // 30 px to the right, then 10 down: 40 in all.
  const corner = Scene.polyline([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 10 }])
  const near = (n: number) => expect.closeTo(n, 9)

  it("moves at even speed, with the way it heads", () => {
    const along = Signal.along(corner, { duration: 400 })
    expect(along.sample(100)).toEqual({
      point: { x: near(10), y: near(0) },
      tangent: { x: near(1), y: near(0) },
      angle: 0
    })
    expect(along.sample(350)).toEqual({
      point: { x: near(30), y: near(5) },
      tangent: { x: near(0), y: near(1) },
      angle: near(90)
    })
  })

  it("goes from one share of the length to another, backward too", () => {
    const x = (from: number, to: number, ms: number) =>
      Signal.along(corner, { duration: 400, from, to }).sample(ms).point.x
    // From 10 px along to 30: 20 px in 400 ms.
    expect([x(0.25, 0.75, 0), x(0.25, 0.75, 100), x(0.25, 0.75, 400)]).toEqual([near(10), near(15), near(30)])
    // From 30 px along back to 10.
    expect([x(0.75, 0.25, 0), x(0.75, 0.25, 100), x(0.75, 0.25, 400)]).toEqual([near(30), near(25), near(10)])
  })
})

describe("a computed signal", () => {
  it("reads nothing until it is read", () => {
    const seen: Array<number> = []
    const signal = Signal.computed(400, (ms) => {
      seen.push(ms)
      return ms * 2
    })
    expect(seen).toEqual([])
    expect([signal.durationMs, signal.sample(150)]).toEqual([400, 300])
    expect(seen).toEqual([150])
  })

  it("says at what time it read itself, and can be read again once it has said so", () => {
    let asks = true
    const self: Signal.Signal<number> = Signal.computed(400, (ms) => (asks ? self.sample(ms) : ms))
    expect(() => self.sample(150)).toThrow("Cycle: read again at 150 ms while reading it")
    asks = false
    expect(self.sample(150)).toBe(150)
  })
})
