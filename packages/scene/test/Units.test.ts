/**
 * `Units.millisUnsafe` (specs/01-effect-conventions.md §2.2; FINISH M6, Phase 0): the door a plain function parses a
 * time through checks every input for its kind, a number as a string. It let a number through unchecked, so
 * `{ duration: -1 }` and `{ duration: NaN }` reached the kernels where `"-1 millis"` threw.
 *
 * By hand: a clip is finite and at least 0, an offset is finite, a loop is at least 0 and may last `Infinity`; the
 * message is `not a <kind> duration: <input>`. Lengths at a zoom and frames at a rate are worked by hand too.
 */
import * as Units from "@effect-diagram/scene/Units"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Option from "effect/Option"
import * as Result from "effect/Result"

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
})

/** 29.97 and 23.976 frames a second, as the ratios they are. */
const NTSC = [30000, 1001] as const
const FILM = [24000, 1001] as const

describe("a length", () => {
  it("is as many times longer on the screen as the zoom, and as many times shorter back in the world", () => {
    expect(Units.value(Units.toScreen(Units.WorldPx.set(10), 4))).toBe(40)
    expect(Units.value(Units.toWorld(Units.ScreenPx.set(10), 4))).toBe(2.5)
  })
})

describe("Units.fpsRatio", () => {
  const rates: ReadonlyArray<readonly [name: string, fps: Units.Fps, readonly [number, number] | undefined]> = [
    ["a whole number over 1", 30, [30, 1]],
    ["the slowest whole number", 1, [1, 1]],
    ["less than one frame a second", 0.5, [0.5, 1]],
    ["a ratio as it is", NTSC, [30000, 1001]],
    ["a ratio of parts of 1", [1, 1], [1, 1]],
    ["none for no frames", 0, undefined],
    ["none for frames under 0", -30, undefined],
    ["none for what is no number", NaN, undefined],
    ["none for a rate without end", Infinity, undefined],
    ["none for a ratio of no frames", [0, 1001], undefined],
    ["none for a ratio over no seconds", [30, 0], undefined],
    ["none for a ratio over no number", [30, NaN], undefined],
    ["none for a ratio over seconds without end", [30, Infinity], undefined]
  ]
  for (const [name, fps, ratio] of rates) {
    it(`gives ${name}`, () => {
      expect(Units.fpsRatio(fps)).toEqual(Option.fromUndefinedOr(ratio))
    })
  }
})

describe("a frame's time", () => {
  it("is its share of a second", () => {
    expect(Units.frameTime(0, 30)).toBe(0)
    expect(Units.frameTime(3, 30)).toBe(100)
    expect(Units.value(Units.ticksToMs(Units.Tick.set(3), 30))).toBe(100)
  })

  it("is that of the nearest whole frame", () => {
    expect(Units.frameTime(2.6, 10)).toBe(300)
    expect(Units.frameTime(3.4, 10)).toBe(300)
  })

  it("does not drift at 29.97 frames a second: 30000 frames are 1001 seconds", () => {
    expect(Units.frameTime(30, NTSC)).toBe(1001)
    expect(Units.frameTime(30000, NTSC)).toBe(1_001_000)
  })
})

describe("Units.frameCount", () => {
  const lengths: ReadonlyArray<readonly [name: string, ms: number, fps: Units.Fps, frames: number]> = [
    ["the first and the last, when the end is a frame's time", 1000, 30, 31],
    ["one more past the last frame's time, which shows the end", 1001, 30, 32],
    ["two for less than a frame", 0.5, 30, 2],
    ["by the ratio of its rate", 1001, NTSC, 31],
    ["one for no time", 0, 30, 1],
    ["one for a time under 0", -1000, 30, 1],
    ["one for what is no number", NaN, 30, 1],
    ["one for a time without end", Infinity, 30, 1]
  ]
  for (const [name, ms, fps, frames] of lengths) {
    it(`counts ${name}`, () => {
      expect(Units.frameCount(ms, fps)).toBe(frames)
    })
  }

  it("ends on frame n for a length that is frame n's time, at every rate", () => {
    for (const fps of [NTSC, FILM, 7, 60, 144]) {
      for (const n of Array.range(1, 600)) {
        expect(Units.frameCount(Units.frameTime(n, fps), fps), `frame ${n} at ${JSON.stringify(fps)}`).toBe(n + 1)
      }
    }
  })
})

describe("Units.millis", () => {
  it("gives a time of its kind, a clip's unless told", () => {
    expect(Units.millis("0.48 seconds")).toEqual(Result.succeed(480))
    expect(Units.millis(Duration.minutes(-1), "offset")).toEqual(Result.succeed(-60_000))
    expect(Units.millis(Duration.infinity, "loop")).toEqual(Result.succeed(Infinity))
  })

  it("fails with the kind and the input of a time that is not of its kind", () => {
    const failed = Units.millis("-1 millis")
    expect(failed).toEqual(Result.fail(new Units.InvalidDuration({ kind: "clip", input: "-1 millis" })))
    expect(Units.millis(Duration.infinity)).toEqual(
      Result.fail(new Units.InvalidDuration({ kind: "clip", input: Duration.infinity }))
    )
    expect(Units.millis(Duration.infinity, "offset")).toEqual(
      Result.fail(new Units.InvalidDuration({ kind: "offset", input: Duration.infinity }))
    )
  })
})
