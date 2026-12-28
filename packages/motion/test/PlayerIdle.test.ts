/**
 * A player that is not playing does nothing: it takes no ticks of its frame clock, sets no state and draws no frame,
 * however long its scope stays open, and plays on as it should when it is played, sought or added to. Its state is told
 * only what changed. Counted on a TestClock over 600 frames, 10 seconds at 60 a second.
 */
import { describe, expect, it } from "@effect/vitest"
import * as FrameClock from "@effect-diagram/motion/FrameClock"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Player from "@effect-diagram/motion/Player"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"

const shown = Motion.show(Scene.empty(100, 50))
const TEN_SECONDS = 10_000

/** A player of `clip` on 60 frames a second, and a count of the ticks it takes, the states it tells and its frames. */
const watched = (clip: Motion.Clip | Motion.Timeline, options?: { readonly autoplay?: boolean }) =>
  Effect.gen(function*() {
    const seen = { ticks: 0, states: 0, frames: 0 }
    const counted = FrameClock.paced(60)
    const ticks = Stream.tap(counted.ticks, () => Effect.sync(() => seen.ticks++))
    const player = yield* Motion.player(clip, options).pipe(
      Effect.provideService(FrameClock.FrameClock, { ...counted, ticks })
    )
    const states = SubscriptionRef.changes(player.state)
    yield* Effect.forkScoped(Stream.runForEach(states, () => Effect.sync(() => seen.states++)))
    yield* Effect.forkScoped(Stream.runForEach(player.frames, () => Effect.sync(() => seen.frames++)))
    yield* Effect.yieldNow
    /** What is seen while `during` runs and the clock's `ms` go by. */
    const over = (ms: number, during: Effect.Effect<void> = Effect.void) =>
      Effect.gen(function*() {
        const before = { ...seen }
        yield* during
        yield* TestClock.adjust(ms)
        return {
          ticks: seen.ticks - before.ticks,
          states: seen.states - before.states,
          frames: seen.frames - before.frames
        }
      })
    return { player, over, statusOf: Effect.map(SubscriptionRef.get(player.state), (s) => s.status) }
  })

const NOTHING = { ticks: 0, states: 0, frames: 0 }

describe("a player that is not playing", () => {
  it.effect("takes no ticks, sets no state and draws nothing over 600 frames once paused, then plays on", () =>
    Effect.gen(function*() {
      const { over, player, statusOf } = yield* watched(Motion.seq([shown, Motion.hold(1000)]))
      yield* over(200)
      // The pause is told once; the tick it was waiting for finds it paused, and lets the clock go.
      expect(yield* over(100, player.pause)).toEqual({ ticks: 1, states: 1, frames: 0 })
      expect(yield* statusOf).toBe("paused")
      expect(yield* over(TEN_SECONDS)).toEqual(NOTHING)
      const { timeMs } = yield* SubscriptionRef.get(player.state)
      // Played on, it goes on from where it was, as long as the clock runs: the idle time is not played.
      expect((yield* over(100, player.play)).frames).toBeGreaterThanOrEqual(5)
      expect((yield* SubscriptionRef.get(player.state)).timeMs - timeMs).toBe(100)
    }))

  it.effect("takes no ticks, sets no state and draws nothing over 600 frames once settled, then plays what is added", () =>
    Effect.gen(function*() {
      const { over, player, statusOf } = yield* watched(Motion.seq([shown, Motion.hold(300)]))
      yield* over(300)
      expect(yield* statusOf).toBe("settled")
      expect(yield* over(TEN_SECONDS)).toEqual(NOTHING)
      yield* over(400, player.append(Motion.hold(400)))
      expect(yield* statusOf).toBe("settled")
      expect((yield* SubscriptionRef.get(player.state)).timeMs).toBe(700)
      expect(yield* over(TEN_SECONDS)).toEqual(NOTHING)
    }))

  it.effect("takes no ticks over 600 frames made with no autoplay, and draws a seek's frame alone", () =>
    Effect.gen(function*() {
      const { over, player, statusOf } = yield* watched(Motion.seq([shown, Motion.hold(1000)]), { autoplay: false })
      yield* over(100)
      expect(yield* over(TEN_SECONDS)).toEqual(NOTHING)
      expect(yield* over(TEN_SECONDS, player.seek(500))).toEqual({ ticks: 0, states: 1, frames: 1 })
      yield* over(500, player.play)
      expect(yield* statusOf).toBe("settled")
    }))

  it.effect("goes on with the clock it has when paused and played within a frame", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched(Motion.seq([shown, Motion.hold(1000)]))
      yield* over(105)
      yield* player.pause
      yield* player.play
      yield* over(200)
      const { status, timeMs } = yield* SubscriptionRef.get(player.state)
      // The last tick is the one of 300 ms; all but the pause itself, no time, is played.
      expect([status, timeMs]).toEqual(["playing", 295])
    }))
})

describe("a player at its end", () => {
  it.effect("plays back from there once its rate is turned round", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched(Motion.seq([shown, Motion.hold(300)]))
      const now = Effect.map(SubscriptionRef.get(player.state), (s) => [s.status, Math.round(s.timeMs)])
      yield* over(400)
      expect(yield* now).toEqual(["settled", 300])
      yield* player.setRate(-1)
      // Played from 400 ms on, the last tick within 505 is the one of 500: 100 of its 300 ms are played back.
      yield* over(105, player.play)
      expect(yield* now).toEqual(["playing", 200])
      yield* over(300)
      expect(yield* now).toEqual(["settled", 0])
    }))

  it.effect("is paused there by a seek back, and plays on from it", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched(Motion.seq([shown, Motion.hold(300)]))
      const now = Effect.map(SubscriptionRef.get(player.state), (s) => [s.status, s.timeMs])
      yield* over(300)
      yield* over(200, player.seek(100))
      expect(yield* now).toEqual(["paused", 100])
      yield* over(100, player.play)
      expect(yield* now).toEqual(["playing", 200])
    }))

  it.effect("tells the labels of a timeline it was given, one built a step at a time too", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched(Motion.seq([shown, Motion.hold(300)]))
      const told: Array<unknown> = []
      yield* Effect.forkScoped(Stream.runForEach(player.events, (event) => Effect.sync(() => told.push(event))))
      yield* Effect.yieldNow
      const more = Motion.empty.pipe(Motion.add(Motion.hold(20)), Motion.label("mid"), Motion.add(Motion.hold(30)))
      yield* over(400, player.append(more))
      // It starts where the 300 ms before it end, and its label is 20 on.
      expect(Array.filter(told, Predicate.isTagged("LabelReached"))).toEqual([
        { _tag: "LabelReached", label: "mid", timeMs: 320 }
      ])
    }))
})

describe("a timeline given to a player", () => {
  const dot: Scene.Mark = { _tag: "Rect", id: "dot", role: "node", x: 0, y: 0, width: 10, height: 10 }
  const shot = Scene.overlay(Scene.empty(100, 50), [dot])
  const base = Motion.seq([Motion.show(shot), Motion.hold(300)])
  /** The dot comes from 40 right of its place over 200 ms, on a word said 500 ms into it. */
  const more = Motion.timeline([{
    _tag: "Parallel",
    steps: [{ _tag: "Reveal", targets: ["dot"], duration: 200, preset: "aside", start: { _tag: "Cue", word: "go" } }]
  }], {
    narration: [{ word: "go", time: 500 }],
    presets: { aside: { _tag: "Pose", from: { x: 40 }, easing: "linear" } }
  })
  const seen = (player: Motion.Player) =>
    Effect.map(Stream.runHead(player.frames), (frame) => Scene.boundsOf(Option.getOrThrow(frame), ["dot"]).x)

  it.effect("plays by its own presets and by its own words, said from where it starts", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched(base)
      yield* player.append(more)
      // It starts at 300, so the word is at 800, and the dot is there at 1000.
      expect((yield* SubscriptionRef.get(player.state)).durationMs).toBe(1000)
      yield* over(900)
      expect(yield* seen(player)).toBeCloseTo(20, 6)
    }))

  it.effect("does so when it cuts in too", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched(base)
      yield* over(100)
      yield* player.interrupt(more)
      expect((yield* SubscriptionRef.get(player.state)).durationMs).toBe(700)
      yield* over(600)
      expect(yield* seen(player)).toBeCloseTo(20, 6)
    }))

  it.effect("finds its own presets before those registered, and those too, as the one a player starts with", () =>
    Effect.gen(function*() {
      const from = (x: number) => ({ _tag: "Pose", from: { x }, easing: "linear" }) as const
      const reveal = (preset: string): Motion.Step => ({ _tag: "Reveal", targets: ["dot"], duration: 200, preset })
      const at100 = (preset: string) =>
        Effect.gen(function*() {
          const first = Motion.timeline([Motion.show(shot).step, reveal(preset)], { presets: { aside: from(40) } })
          const { over, player } = yield* watched(first)
          yield* over(100)
          return yield* seen(player)
        }).pipe(Effect.provide(Motion.register({ aside: from(80), far: from(60) })))
      // Halfway from 40 to the right, by its own; and from 60, by the one registered.
      expect(yield* at100("aside")).toBeCloseTo(20, 6)
      expect(yield* at100("far")).toBeCloseTo(30, 6)
    }))

  it.effect("tells its named groups, one built a step at a time too", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched(base)
      const told: Array<unknown> = []
      yield* Effect.forkScoped(Stream.runForEach(player.events, (event) => Effect.sync(() => told.push(event))))
      yield* Effect.yieldNow
      const holds: ReadonlyArray<Motion.StepSpec> = [{ _tag: "Hold", duration: 20 }, { _tag: "Hold", duration: 30 }]
      const built = Motion.fromSpec({ steps: [{ _tag: "Sequence", name: "pair", steps: holds }] })
      yield* over(400, player.append(built))
      // The player's own two were told before anything listened.
      expect(Array.filter(told, Predicate.isTagged("Started"))).toEqual([
        { _tag: "Started", clipId: "2:timeline", timeMs: 300 },
        { _tag: "Started", clipId: "3:pair", timeMs: 300 },
        { _tag: "Started", clipId: "4:hold", timeMs: 300 },
        { _tag: "Started", clipId: "5:hold", timeMs: 320 }
      ])
    }))
})

describe("a player's state", () => {
  it.effect("is not told what it already says", () =>
    Effect.gen(function*() {
      const { over, player } = yield* watched(Motion.seq([shown, Motion.hold(1000)]), { autoplay: false })
      yield* over(100)
      const again = Effect.all([player.pause, player.setRate(1), player.setRate(NaN), player.seek(0)], {
        concurrency: 1,
        discard: true
      })
      // The seek draws its frame, as it always does; the state stands.
      expect(yield* over(0, again)).toEqual({ ticks: 0, states: 0, frames: 1 })
    }))

  it.effect("counts from when it is made, and stands still while its clock goes back", () =>
    Effect.gen(function*() {
      const player = yield* Motion.player(Motion.seq([shown, Motion.hold(1000)])).pipe(
        Effect.provideService(FrameClock.FrameClock, { ticks: Stream.make(100, 50, 200) })
      )
      yield* TestClock.adjust(TEN_SECONDS)
      // 100 ms to the first tick, none to the one before it, and 150 from there.
      expect((yield* SubscriptionRef.get(player.state)).timeMs).toBe(250)
    }))

  it.effect("stops reading a clock whose ticks end, rather than read them again", () =>
    Effect.gen(function*() {
      const reads = { count: 0 }
      const ended: FrameClock.FrameClockService = {
        ticks: Stream.unwrap(Effect.sync(() => {
          reads.count++
          return Stream.fromIterable([0, 10, 20])
        }))
      }
      const player = yield* Motion.player(Motion.seq([shown, Motion.hold(1000)])).pipe(
        Effect.provideService(FrameClock.FrameClock, ended)
      )
      yield* TestClock.adjust(TEN_SECONDS)
      expect(reads.count).toBe(1)
      expect((yield* SubscriptionRef.get(player.state)).timeMs).toBe(20)
    }))
})

describe("isPlayer", () => {
  it.effect("knows a player from what only has its fields or its key", () =>
    Effect.gen(function*() {
      const player = yield* Player.make()
      expect(Array.map([player, { ...player }, { [Player.TypeId]: "another" }, undefined], Player.isPlayer)).toEqual(
        [true, false, false, false]
      )
    }))
})
