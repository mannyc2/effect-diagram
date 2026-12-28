/**
 * How a signal reads at every time: outside its range as its `Extrapolate` says, through a combinator as what that is
 * built over, at a whole frame, and at a time that is none. The line goes from 10 to 30 over 400 ms, 5 every 100 ms;
 * carried on it is 5 at −100 ms and 35 at 500.
 */
import * as Signal from "@effect-diagram/motion/Signal"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import { pipe } from "effect/Function"

const line = Signal.number(10, 30, { duration: 400 })
const at = <A>(signal: Signal.Signal<A>, ...times: ReadonlyArray<number>) => Array.map(times, (t) => signal.sample(t))

describe("outside its range a signal", () => {
  // At 100 ms before the start and 100 past the end: `wrap` reads 300 and 100 ms into it.
  const modes: ReadonlyArray<readonly [Signal.Extrapolate, before: number, after: number]> = [
    ["clamp", 10, 30],
    ["extend", 5, 35],
    ["wrap", 25, 15],
    ["identity", -100, 500]
  ]
  for (const [mode, before, after] of modes) {
    it(`reads as ${mode} says, on the side it is said of alone`, () => {
      const left = Signal.extrapolate(line, { left: mode })
      const right = Signal.extrapolate(line, { right: mode })
      expect(at(left, -100, 100, 500)).toEqual([before, 15, 30])
      expect(at(right, -100, 100, 500)).toEqual([10, 15, after])
      // Said of the other side after, it keeps what was said of the first.
      expect(at(Signal.extrapolate(left, { right: "extend" }), -100, 500)).toEqual([before, 35])
      expect(at(Signal.extrapolate(right, { left: "extend" }), -100, 500)).toEqual([5, after])
    })
  }

  it("holds its edge as identity unless it is of numbers", () => {
    const point = Signal.point({ x: 1, y: 2 }, { x: 3, y: 4 }, { duration: 400 })
    const own = Signal.extrapolate(point, { left: "identity", right: "identity" })
    expect(at(own, -100, 500)).toEqual([{ x: 1, y: 2 }, { x: 3, y: 4 }])
  })

  it("wraps to its start each time a pass is over, however many are", () => {
    const round = Signal.extrapolate(line, { left: "wrap", right: "wrap" })
    // Its end is in its range; a whole pass on, and a whole pass before its start, it is at its start again.
    expect(at(round, 400, 800, 900, 1300, -400, -900)).toEqual([30, 10, 15, 15, 10, 25])
  })
})

describe("a combinator", () => {
  const pairs = Signal.zipWith(line, Signal.number(100, 0, { duration: 200 }), (a, b) => `${a} ${b}`)
  const both = <A>(s: Signal.Signal<A>) => Signal.extrapolate(s, { left: "extend", right: "extend" })
  // Its length; then, as it is and carried on both ways, the times read and what they give.
  const cases: ReadonlyArray<
    readonly [
      name: string,
      Signal.Signal<unknown>,
      length: number,
      times: ReadonlyArray<number>,
      held: ReadonlyArray<unknown>,
      carried: ReadonlyArray<unknown>
    ]
  > = [
    ["mapped", Signal.map(line, (n) => n * 10), 400, [-100, 100, 500], [100, 150, 300], [50, 150, 350]],
    // The other is over at 200 ms, half a unit a ms down: carried on, at −50 after 300.
    ["zipped", pairs, 400, [-100, 100, 500], ["10 100", "15 50", "30 0"], ["5 150", "15 50", "35 -150"]],
    ["100 ms later", Signal.delay(line, 100), 500, [-100, 50, 200, 600], [10, 10, 15, 30], [0, 10, 15, 35]],
    ["100 ms earlier", Signal.delay(line, -100), 300, [-100, 0, 100, 400], [10, 15, 20, 30], [10, 15, 20, 35]],
    ["twice as long", Signal.stretch(line, 2), 800, [-200, 200, 1000], [10, 15, 30], [5, 15, 35]],
    ["half as long", Signal.stretch(line, 0.5), 200, [-50, 50, 250], [10, 15, 30], [5, 15, 35]],
    ["backward", Signal.reverse(line), 400, [-100, 100, 500], [30, 25, 10], [35, 25, 5]],
    // From 100 to 300 ms: 15 to 25, held there though the line goes on.
    ["cut from 100 to 300 ms", Signal.slice(line, 100, 300), 200, [-50, 50, 250, 400], [15, 17.5, 25, 25], [
      12.5,
      17.5,
      27.5,
      35
    ]],
    ["cut from before its start", Signal.slice(line, -100, 200), 300, [0, 50, 200, 400], [10, 10, 15, 20], [
      10,
      10,
      15,
      25
    ]]
  ]
  for (const [name, signal, length, times, held, carried] of cases) {
    it(`${name} is as long as it says, and reads what it is built over, carried on too`, () => {
      expect(signal.durationMs).toBe(length)
      expect(at(signal, ...times)).toEqual(held)
      expect(at(both(signal), ...times)).toEqual(carried)
    })
  }

  it("has no length where it is cut or moved to nothing", () => {
    expect(Array.map([Signal.slice(line, 300, 100), Signal.delay(line, -900)], (s) => s.durationMs)).toEqual([0, 0])
  })

  it("keeps a signal as it is, stretched by what is no factor", () => {
    for (const factor of [0, -2, NaN, Infinity]) {
      const same = Signal.stretch(line, factor)
      expect([same.durationMs, ...at(same, 100)], `by ${factor}`).toEqual([400, 15])
    }
  })

  it("takes the signal first or last", () => {
    const other = Signal.constant(3, 100)
    const minus = (a: number, b: number) => a - b
    const read = <A>(s: Signal.Signal<A>) => [s.durationMs, ...at(s, 50, 150)]
    expect(read(pipe(line, Signal.zipWith(other, minus)))).toEqual(read(Signal.zipWith(line, other, minus)))
    expect(read(pipe(line, Signal.zip(other)))).toEqual([400, [12.5, 3], [17.5, 3]])
    expect(read(pipe(line, Signal.delay(100)))).toEqual([500, 10, 12.5])
    expect(read(pipe(line, Signal.stretch(2)))).toEqual([800, 11.25, 13.75])
    expect(read(pipe(line, Signal.slice(100, 300)))).toEqual([200, 17.5, 22.5])
    expect(read(pipe(line, Signal.extrapolate({ right: "extend" }), Signal.map((n) => -n)))).toEqual([
      400,
      -12.5,
      -17.5
    ])
    expect(pipe(line, Signal.atFrame(3, 20))).toBe(17.5)
  })
})

describe("a loop", () => {
  it("plays a whole number of times, each from the start, and holds its end after the last", () => {
    // 2.7 times is twice: 800 ms, the second pass from 400 on.
    const twice = Signal.loop(line, 2.7)
    expect(twice.durationMs).toBe(800)
    expect(at(twice, -100, 100, 400, 500, 800, 900)).toEqual([10, 15, 10, 15, 30, 30])
  })

  it("plays forever with no count, `infinite` or one that has no end", () => {
    for (const endless of [Signal.loop(line), Signal.loop(line, "infinite"), pipe(line, Signal.loop(Infinity))]) {
      expect([endless.durationMs, Duration.isFinite(endless.duration)]).toEqual([Infinity, false])
      expect(at(endless, 100, 4100)).toEqual([15, 15])
    }
  })

  it("takes no time when it plays no times, or fewer", () => {
    expect(Array.map([0, -3], (count) => Signal.loop(line, count).durationMs)).toEqual([0, 0])
  })
})

describe("a signal's times", () => {
  it("are durations by at, ms by sample and whole frames by atFrame", () => {
    expect([line.at("100 millis"), line.at(Duration.seconds(0.3)), line.at(-100)]).toEqual([15, 25, 10])
    // A frame at 100 a second is 10 ms: half a unit each, and a part of a frame goes to the nearest.
    expect(Array.map([2, 2.4, 2.6], (frame) => Signal.atFrame(line, frame, 100))).toEqual([11, 11, 11.5])
  })

  it("read the start where they are no number", () => {
    expect(at(Signal.extrapolate(line, { left: "extend", right: "wrap" }), NaN)).toEqual([10])
  })

  const refused: ReadonlyArray<readonly [name: string, read: () => unknown, message: string]> = [
    ["a length below 0", () => Signal.number(0, 1, { duration: -1 }), "InvalidDuration: not a clip duration: -1"],
    ["a length with no end", () => Signal.constant(0, Infinity), "InvalidDuration: not a clip duration: Infinity"],
    ["a delay that is no time", () => Signal.delay(line, NaN), "InvalidDuration: not a offset duration: NaN"],
    ["a time that has no end", () => line.at(Infinity), "InvalidDuration: not a offset duration: Infinity"],
    ["a rate of nothing", () => Signal.atFrame(line, 1, 0), "InvalidFps: 0/1"],
    ["a rate over nothing", () => Signal.atFrame(line, 1, [30, 0]), "InvalidFps: 30/0"]
  ]
  for (const [name, read, message] of refused) {
    it(`refuse ${name}`, () => {
      expect(read).toThrow(Signal.SignalError)
      expect(read).toThrow(message)
    })
  }
})

describe("a signal as a value", () => {
  it("is told from what only has its fields, and says what it is", () => {
    const named = Signal.extrapolate(line, { right: "wrap" })
    expect(Array.map([named, { ...named }, undefined, 5], Signal.isSignal)).toEqual([true, false, false, false])
    expect(named.toJSON()).toEqual({ _id: "Signal", durationMs: 400, left: "clamp", right: "wrap" })
    expect(JSON.parse(named.toString())).toEqual(named.toJSON())
  })
})
