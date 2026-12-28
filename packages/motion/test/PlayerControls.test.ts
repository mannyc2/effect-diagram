/**
 * A player told what to do: played, paused, sought, sped up, turned round, added to and cut into, and what it draws and
 * tells each time. `a` is 10 px further right with each frame of 100 ms, and 100 px by the end (`watched.ts`).
 */
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Viewport from "@effect-diagram/scene/Viewport"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { uneven } from "./boxes.ts"
import { across, right, second, watched } from "./watched.ts"

describe("a player", () => {
  it.effect("waits where it is told to, its first frame drawn, and plays from there when it is played", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      expect(Option.map(yield* Stream.runHead(player.frames), across)).toEqual(Option.some(0))
      expect(yield* over(500)).toEqual({ drawn: [], told: [], now: ["idle", 0, 1000, 1] })
      expect(yield* over(300, player.play)).toEqual({
        drawn: [10, 20, 30],
        told: ["0:show 0", "2:animate 0"],
        now: ["playing", 300, 1000, 1]
      })
    }))

  it.effect("plays from its start as soon as it is made, unless told to wait", () =>
    Effect.gen(function*() {
      const { over } = yield* watched(second, {})
      expect((yield* over(200)).now).toEqual(["playing", 200, 1000, 1])
    }))

  it.effect("tells each clip and label at its own time, in order, though one frame passes several", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(300, player.play)
      expect((yield* over(100)).told).toEqual(["mark 400"])
      expect((yield* over(100)).told).toEqual(["1:hold 450"])
      const slow = yield* Motion.player(second, { autoplay: false }).pipe(Effect.provide(FrameClock.layerFixed(1)))
      const told = yield* Effect.forkScoped(Stream.runCollect(Stream.take(slow.events, 5)))
      yield* Effect.yieldNow
      yield* slow.play
      yield* TestClock.adjust(1000)
      expect(Array.map(yield* Fiber.join(told), (e) => e.timeMs)).toEqual([0, 0, 400, 450, 1000])
    }))

  it.effect("tells its end once, draws it, and draws no more", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(800, player.play)
      // Its last frame is its end, though the clock goes on past it.
      expect(yield* over(700)).toEqual({ drawn: [90, 100], told: ["Settled 1000"], now: ["settled", 1000, 1000, 1] })
      expect(yield* over(700, player.play)).toEqual({ drawn: [], told: [], now: ["settled", 1000, 1000, 1] })
    }))

  it.effect("stands still while it is paused, and goes on from there", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(200, player.play)
      expect(yield* over(1000, player.pause)).toEqual({ drawn: [], told: [], now: ["paused", 200, 1000, 1] })
      expect((yield* over(200, player.play)).now).toEqual(["playing", 400, 1000, 1])
      // A pause is of what plays: one that waits goes on waiting.
      const waiting = yield* watched()
      expect((yield* waiting.over(0, waiting.player.pause)).now).toEqual(["idle", 0, 1000, 1])
    }))

  it.effect("says that it is settled to who waits for it, once it is", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      const settled = yield* Deferred.make<void>()
      yield* Effect.forkScoped(Effect.andThen(player.awaitSettled, Deferred.succeed(settled, undefined)))
      yield* over(900, player.play)
      expect(yield* Deferred.isDone(settled)).toBe(false)
      yield* over(100)
      expect(yield* Deferred.isDone(settled)).toBe(true)
      // At once when it is there already.
      yield* player.awaitSettled
    }))
})

describe("a player sought", () => {
  it.effect("draws that time and stays as it was: waiting, paused or playing on from there", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      expect(yield* over(500, player.seek(700))).toEqual({ drawn: [70], told: [], now: ["idle", 700, 1000, 1] })
      expect(yield* over(200, Effect.andThen(player.play, player.seek("0.2 seconds")))).toMatchObject({
        drawn: [20, 30, 40],
        now: ["playing", 400, 1000, 1]
      })
      yield* over(0, player.pause)
      expect(yield* over(200, player.seek(100))).toEqual({ drawn: [10], told: [], now: ["paused", 100, 1000, 1] })
    }))

  it.effect("stands at its start or its end for a time outside them", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      expect(yield* over(0, player.seek(-50))).toMatchObject({ drawn: [0], now: ["idle", 0, 1000, 1] })
      expect(yield* over(0, player.seek(5000))).toMatchObject({ drawn: [100], now: ["idle", 1000, 1000, 1] })
    }))

  it.effect("does not tell what it passed over, and tells what starts right there, or again after a seek back", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      expect((yield* over(100, Effect.andThen(player.seek(400), player.play))).told).toEqual(["mark 400", "1:hold 450"])
      expect((yield* over(100, player.seek(401))).told).toEqual(["1:hold 450"])
      expect((yield* over(100, player.seek(0))).told).toEqual(["0:show 0", "2:animate 0"])
    }))

  it.effect("back from its end waits there to be played", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(1000, player.play)
      expect((yield* over(300, player.seek(800))).now).toEqual(["paused", 800, 1000, 1])
      expect((yield* over(300, player.play)).now).toEqual(["settled", 1000, 1000, 1])
      expect((yield* over(300, player.seek(1000))).now).toEqual(["settled", 1000, 1000, 1])
    }))
})

describe("a player's rate", () => {
  it.effect("is how much faster than the clock it plays, from the last frame on", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(200, player.play)
      expect(yield* over(200, player.setRate(2))).toMatchObject({ drawn: [40, 60], now: ["playing", 600, 1000, 2] })
      expect(yield* over(200, player.setRate(0.5))).toMatchObject({ drawn: [65, 70], now: ["playing", 700, 1000, 0.5] })
    }))

  it.effect("below nothing plays it back to its start, where it settles", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(300, player.play)
      expect(yield* over(1000, player.setRate(-1))).toEqual({
        drawn: [20, 10, 0],
        told: ["Settled 0"],
        now: ["settled", 0, 1000, -1]
      })
      // Turned round again it plays on.
      expect(yield* over(200, Effect.andThen(player.setRate(1), player.play))).toMatchObject({ drawn: [10, 20] })
    }))

  it.effect("stays what it was for a number that is none", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* player.setRate(3)
      for (const rate of [NaN, Infinity, -Infinity]) {
        expect((yield* over(0, player.setRate(rate))).now, `${rate}`).toEqual(["idle", 0, 1000, 3])
      }
    }))
})

describe("a player added to", () => {
  it.effect("goes on into what is added after what it has, without a stop", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(900, player.play)
      const more = yield* over(300, player.append(right(300, 500)))
      // The second clip replaces the first's move, from 100 px to 300 in half a second.
      expect(more).toEqual({ drawn: [100, 140, 180], told: ["3:animate 1000"], now: ["playing", 1200, 1500, 1] })
    }))

  it.effect("loses no time when that is done between two frames", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(250, player.play)
      expect((yield* over(50, player.append(Motion.hold(500)))).now).toEqual(["playing", 300, 1500, 1])
    }))

  it.effect("plays on from its end by itself, and waits or stays paused where it did", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(1500, player.play)
      expect((yield* over(200, player.append(Motion.hold(300)))).now).toEqual(["playing", 1200, 1300, 1])
      const waiting = yield* watched()
      expect((yield* waiting.over(200, waiting.player.append(Motion.hold(300)))).now).toEqual(["idle", 0, 1300, 1])
      yield* waiting.over(200, waiting.player.play)
      yield* waiting.over(0, waiting.player.pause)
      expect((yield* waiting.over(200, waiting.player.append(Motion.hold(300)))).now).toEqual(["paused", 200, 1600, 1])
    }))

  it.effect("stays at its end for what takes no time, and does not tell that end again", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(1000, player.play)
      const { now, told } = yield* over(300, player.append(Motion.hold(0)))
      expect([now, told]).toEqual([["settled", 1000, 1000, 1], []])
    }))

  it.effect("plays a timeline by its own presets and words", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched(Motion.show(uneven))
      const own = Motion.timeline([
        { _tag: "Hold", duration: 100, start: { _tag: "Cue", word: "now" } },
        { _tag: "Reveal", targets: ["a"], duration: 1000, preset: "far", start: { _tag: "At", time: 0 } }
      ], {
        narration: [{ word: "now", time: 200 }],
        presets: { far: { _tag: "Pose", from: { x: 1000 }, easing: "linear" } }
      })
      yield* over(100, player.play)
      const { drawn, told } = yield* over(200, player.append(own))
      expect(drawn).toEqual([900, 800])
      // A timeline added is a group of its own.
      expect(told).toEqual(["1:timeline 0", "3:reveal 0", "2:hold 200"])
    }))
})

describe("a player cut into", () => {
  it.effect("shows the same picture and plays the new clip from there, told where it cut", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(300, player.play)
      yield* over(0, player.pause)
      const cut = yield* over(400, player.interrupt(right(80, 200)))
      // From 30 px: half way to 80, there, and settled. A paused player plays again.
      expect(cut).toEqual({
        drawn: [30, 55, 80],
        told: ["Interrupted 300", "0:show 0", "1:animate 0", "Settled 200"],
        now: ["settled", 200, 200, 1]
      })
    }))

  it.effect("keeps its viewport and its pace, but for one that plays back", () =>
    Effect.gen(function*() {
      const wide = Viewport.make({ width: 800, height: 400 })
      const { over, player } = yield* watched(second, { autoplay: false, viewport: wide })
      yield* player.setRate(2)
      yield* over(100, player.play)
      expect((yield* over(100, player.interrupt(Motion.hold(1000)))).now).toEqual(["playing", 200, 1000, 2])
      expect(yield* Stream.runHead(player.frames)).toMatchObject({ value: { width: 800, height: 400 } })
      yield* player.setRate(-2)
      expect((yield* over(100, player.interrupt(Motion.hold(1000)))).now).toEqual(["playing", 100, 1000, 1])
    }))
})
