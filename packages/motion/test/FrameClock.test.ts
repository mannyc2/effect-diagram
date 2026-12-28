/**
 * The clock frames come on, and what a reader asked of motion. A frame is due at its number over the rate, in whole ms
 * from when the clock is first read: at 60 a second 17, 33, 50 and at 30,000 / 1,001 a second 33, 67, 100. Each time here
 * is told from when its test began.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Preferences from "@effect-diagram/motion/Preferences"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"

/** The first `n` ticks of a clock, each with the time it came at, to a reader that takes so long over each. */
const ticksOf = ({ ticks }: FrameClock.FrameClockService, n: number, takes: (tick: number) => number = () => 0) =>
  Effect.gen(function*() {
    const came: Array<readonly [due: number, at: number]> = []
    const reader = yield* Effect.forkChild(
      Stream.runForEach(Stream.take(ticks, n), (due) =>
        Effect.gen(function*() {
          came.push([due, yield* Clock.currentTimeMillis])
          yield* Effect.sleep(takes(came.length))
        })),
      { startImmediately: true }
    )
    yield* TestClock.adjust(20_000)
    yield* Fiber.join(reader)
    return came
  })

const isFrame = Data.taggedEnum<Observe.Event>().$is("MotionFrame")

const onTime = (times: ReadonlyArray<number>) => Array.map(times, (t) => [t, t] as const)

describe("a paced clock", () => {
  it.effect("ticks when each frame is due, the first at once", () =>
    Effect.gen(function*() {
      expect(yield* ticksOf(FrameClock.paced(60), 7)).toEqual(onTime([0, 17, 33, 50, 67, 83, 100]))
    }))

  it.effect("ticks at a rate of two whole numbers, and is never out by more than half a ms however long", () =>
    Effect.gen(function*() {
      const came = yield* ticksOf(FrameClock.paced([30_000, 1001]), 301)
      expect(Array.take(came, 5)).toEqual(onTime([0, 33, 67, 100, 133]))
      // Three hundred frames of 1,001 / 30 ms.
      expect(came[300]).toEqual([10_010, 10_010])
    }))

  it.effect("begins when it is read, each time it is", () =>
    Effect.gen(function*() {
      const clock = FrameClock.paced(10)
      yield* TestClock.adjust(1234)
      expect(yield* ticksOf(clock, 3)).toEqual(onTime([1234, 1334, 1434]))
      expect((yield* ticksOf(clock, 1))[0]).toEqual([21_234, 21_234])
    }))

  it.effect("leaves out the frames that went by while its reader was busy, and no frame that is due just then", () =>
    Effect.gen(function*() {
      const clock = FrameClock.paced(10)
      expect(yield* ticksOf(clock, 4, () => 100)).toEqual(onTime([0, 100, 200, 300]))
      const began = yield* Clock.currentTimeMillis
      // 250 ms over the second: 200 and 300 are gone.
      const late = yield* ticksOf(clock, 4, (tick) => tick === 2 ? 250 : 0)
      expect(late).toEqual(onTime(Array.map([0, 100, 400, 500], (t) => began + t)))
    }))

  it("says its rate", () => {
    expect([FrameClock.paced(24).fps, FrameClock.paced([30_000, 1001]).fps]).toEqual([24, [30_000, 1001]])
  })
})

describe("the clock in effect", () => {
  it.effect("ticks 60 times a second unless a layer says otherwise", () =>
    Effect.gen(function*() {
      const usual = yield* FrameClock.FrameClock
      const film = yield* Effect.provide(FrameClock.FrameClock, FrameClock.layerFixed(25))
      expect([usual.fps, film.fps]).toEqual([60, 25])
      expect(yield* ticksOf(usual, 3)).toEqual(onTime([0, 17, 33]))
      const began = yield* Clock.currentTimeMillis
      expect(yield* ticksOf(film, 3)).toEqual(onTime([began, began + 40, began + 80]))
    }))
})

describe("a clock that says no rate", () => {
  it.effect("has a player take each of its frames for a 60th of a second", () =>
    Effect.gen(function*() {
      const recorder = yield* Observe.make({ mask: Observe.ALL, capacity: 100 })
      // The first is due three frames in, two of them gone; 17 ms on is the next, and 33 ms more the one after the next.
      const ticks = Stream.mapEffect(
        Stream.fromIterable([[50, 50], [17, 67], [33, 100]] as const),
        ([wait, at]) => Effect.as(Effect.sleep(wait), at)
      )
      yield* Effect.scoped(Effect.andThen(Motion.player(Motion.hold(1000)), TestClock.adjust(110))).pipe(
        Effect.provideService(FrameClock.FrameClock, { ticks }),
        Observe.withSink(recorder)
      )
      const frames = Array.filter(Array.map(recorder.snapshot(), ({ event }) => event), isFrame)
      expect(Array.map(frames, (f) => [f.dtMs, f.dropped])).toEqual([[50, 2], [17, 0], [33, 1]])
      expect(Array.map(frames, (f) => Number.round(f.budgetMs, 3))).toEqual([16.667, 16.667, 16.667])
    }))
})

describe("a reader's preferences", () => {
  it.effect("are as given until they are set, each layer's its own", () =>
    Effect.gen(function*() {
      const { reducedMotion } = yield* Preferences.Preferences
      const other = yield* Effect.provide(Preferences.Preferences, Preferences.layerStatic(false))
      expect([yield* SubscriptionRef.get(reducedMotion), yield* SubscriptionRef.get(other.reducedMotion)]).toEqual([
        true,
        false
      ])
      yield* SubscriptionRef.set(other.reducedMotion, true)
      yield* SubscriptionRef.set(reducedMotion, false)
      expect([yield* SubscriptionRef.get(reducedMotion), yield* SubscriptionRef.get(other.reducedMotion)]).toEqual([
        false,
        true
      ])
    }).pipe(Effect.provide(Preferences.layerStatic(true))))
})
