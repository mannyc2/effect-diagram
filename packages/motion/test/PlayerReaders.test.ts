/**
 * Who reads a player: what one gets that comes late or falls behind, what each is left with when the player's scope
 * closes in the middle, the reduced form where less motion is asked for, and the player as a value.
 */
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Player from "@effect-diagram/motion/Player"
import * as Preferences from "@effect-diagram/motion/Preferences"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import { pipe } from "effect/Function"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"
import { uneven } from "./boxes.ts"
import { across, right, second, watched } from "./watched.ts"

describe("a player whose scope closes in the middle", () => {
  it.effect("stops: its streams end, who waits for its end goes on, and it takes no more ticks", () =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      const clock = { ticks: 0, readers: 0 }
      const counted = FrameClock.paced(10)
      const ticks = Stream.unwrap(Effect.sync(() => {
        clock.readers++
        return counted.ticks.pipe(
          Stream.tap(() => Effect.sync(() => clock.ticks++)),
          Stream.ensuring(Effect.sync(() => clock.readers--))
        )
      }))
      const player = yield* Motion.player(second, { autoplay: false }).pipe(
        Scope.provide(scope),
        Effect.provideService(FrameClock.FrameClock, { ...counted, ticks })
      )
      const frames = yield* Effect.forkScoped(Stream.runCollect(player.frames))
      const events = yield* Effect.forkScoped(Stream.runCollect(player.events))
      const settled = yield* Effect.forkScoped(player.awaitSettled)
      yield* Effect.yieldNow
      yield* player.play
      yield* TestClock.adjust(300)
      expect(clock.readers).toBe(1)
      yield* Scope.close(scope, Exit.void)
      expect(Array.map(yield* Fiber.join(frames), across)).toEqual([0, 10, 20, 30])
      expect(Array.map(yield* Fiber.join(events), (e) => e._tag)).toEqual(["Started", "Started"])
      yield* Fiber.join(settled)
      const before = clock.ticks
      yield* TestClock.adjust(5000)
      expect(clock).toEqual({ ticks: before, readers: 0 })
      expect(yield* SubscriptionRef.get(player.state)).toMatchObject({ status: "playing", timeMs: 300 })
    }))
})

describe("who reads a player", () => {
  it.effect("late has the last frame first, then each as it is drawn", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched()
      yield* over(300, player.play)
      const late = yield* Effect.forkScoped(Stream.runCollect(Stream.take(player.frames, 3)))
      yield* over(200)
      expect(Array.map(yield* Fiber.join(late), across)).toEqual([30, 40, 50])
    }))

  it.effect("and falls behind loses the oldest frames past 64, never the last", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched(
        pipe(Motion.empty, Motion.add(Motion.show(uneven)), Motion.add(right(1000, 10_000)))
      )
      const seen: Array<number> = []
      const go = yield* Deferred.make<void>()
      const reader = Stream.runForEach(player.frames, (s) => {
        seen.push(across(s))
        return Deferred.await(go)
      })
      yield* Effect.forkScoped(reader)
      yield* Effect.yieldNow
      yield* over(10_000, player.play)
      yield* Deferred.succeed(go, undefined)
      yield* over(0)
      // A hundred frames were drawn, 10 px apart, while it stood at the first.
      expect(seen).toEqual([0, ...Array.makeBy(64, (i) => 370 + 10 * i)])
    }))
})

describe("where less motion is asked for a player", () => {
  it.effect("draws the reduced form from the next frame on, and tells the same", () =>
    Effect.gen(function*() {
      const layer = Layer.merge(Preferences.layerStatic(true), FrameClock.layerFixed(10))
      yield* Effect.gen(function*() {
        const { reducedMotion } = yield* Preferences.Preferences
        const player = yield* Motion.player(second, { autoplay: false })
        const last = Effect.map(Stream.runHead(player.frames), Option.map(across))
        // `a` is at its end at once.
        expect(yield* last).toEqual(Option.some(100))
        yield* player.play
        yield* TestClock.adjust(200)
        expect(yield* last).toEqual(Option.some(100))
        yield* SubscriptionRef.set(reducedMotion, false)
        yield* TestClock.adjust(100)
        expect(yield* last).toEqual(Option.some(30))
        expect(yield* SubscriptionRef.get(player.state)).toMatchObject({ timeMs: 300, durationMs: 1000 })
      }).pipe(Effect.provide(layer))
    }))
})

describe("a player as a value", () => {
  it.effect("is told from anything else, and written as how it stands", () =>
    Effect.gen(function*() {
      const { player } = yield* watched()
      expect([Player.isPlayer(player), Player.isPlayer(second), Player.isPlayer(null)]).toEqual([true, false, false])
      const state = { status: "idle", timeMs: 0, durationMs: 1000, rate: 1 }
      expect(player.toJSON()).toEqual({ _id: "Player", state })
    }))
})
