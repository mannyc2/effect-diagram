/**
 * Slow renders under steady movement (spec 04 §3.1's cost model), on the slider (`slider.ts`) over stops 10 px apart:
 * every render takes 40 ms of the TestClock and the pointer moves on every 16 ms frame, so the state the drag wants
 * drawn keeps changing under the render running. The actor cuts a render off for a newer one only early (under half
 * done, with a frame left to run), and only where the newer one, at the cost renders take, lands within 100 ms of the
 * last landing: so a render lands at least every 100 ms however the pointer moves. It draws the state shown first and,
 * that drawn, the stop nearest the pointer not yet drawn, so a render is often of the stop the pointer comes to next.
 *
 * At 10 px a frame the state shown changes every frame: from the first landing (at 40 ms) each render of the state
 * under the pointer is cut off 8 or 16 ms in, till the one started at 96 ms, whose successor would land past 140; it
 * lands at 136, and so on every 96 ms. Cutting off whenever a render has landed in the last 100 ms instead (p4's rule)
 * keeps cutting till 140 and lands at 168, 128 ms on. At 7 px a frame the state changes on most frames, not all.
 *
 * Each early-cut condition binds at its own cost. At 24 ms a render, 10 px a frame: the pointer reaches 40 at 64 ms,
 * the render of 30 past half done then; that lands at 72, and the render of 40 begun then is 8 ms in when the pointer
 * reaches 50, at 80: under half done but 16 ms (under a frame) from done, so it lands, at 96. At 60 ms a render over
 * stops 20 px apart, where the state changes every other frame: the render of 40, begun at 60 ms on the first landing
 * as the stop nearest the pointer (at 30), is 36 ms in when the pointer reaches 60, at 96: past half done with 24 ms
 * to run, so it lands, at 120.
 *
 * Each check runs on the actor and on engines broken in `interrupts`: one that always gives way
 * starves (once the pointer moves, nothing lands); one that gives way under half done however little is left cuts the
 * render of 40 off 8 ms in, and one that gives way with a frame left however far along cuts it off 36 ms in.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { vi } from "vitest"
import type { Starter } from "./p4.ts"
import { start } from "./plant.ts"
import type { Rules } from "./rules.ts"
import { pressAt, sample, sceneAt, slider, stampOf, stops } from "./slider.ts"

vi.mock(
  "../../../drag/src/internal/drag/pace.ts",
  async (real) => (await import("./rules.ts")).broken(await real<object>())
)

/** A frame (ms), and the longest a drag goes without a render landing. */
const FRAME = 1000 / 60
const PROGRESS = 100

const real: Starter = (target, options) => Drag.start(target, options)
const mutant = (rules: Rules): Starter => start(rules)

/** A render as it went: the state it drew, when it started, and when it ended, landed or cut off (never, while it runs). */
interface Run {
  readonly value: number
  readonly start: number
  end: number
  landed: boolean
}

/** What a render costs (the TestClock's ms), and how far apart the stops are (px). */
interface Pace {
  readonly cost?: number
  readonly every?: number
}

/**
 * A steady drag from 0, the pointer `px` further each 16 ms frame for 25 frames (400 ms): every render as it stood when
 * the pointer stopped (copies, so that the drag's end, cutting off the render it finds running, is not counted).
 */
const steadily = (start: Starter, px: number, { cost = 40, every = 10 }: Pace = {}) =>
  Effect.scoped(Effect.gen(function*() {
    const runs: Array<Run> = []
    const target = slider({
      spec: () => stops(Array.map(Array.range(0, 99), (i) => every * i)),
      render: (state) =>
        Effect.gen(function*() {
          const run: Run = { value: state.value, start: yield* Clock.currentTimeMillis, end: Infinity, landed: false }
          runs.push(run)
          yield* Effect.onInterrupt(Effect.sleep(cost), () =>
            Effect.map(Clock.currentTimeMillis, (now) => {
              run.end = now
            }))
          run.end = yield* Clock.currentTimeMillis
          run.landed = true
          return sceneAt(state.value)
        })
    })
    const began = yield* Clock.currentTimeMillis
    const s = yield* start(target, pressAt(0))
    for (let frame = 1; frame <= 25; frame++) {
      yield* TestClock.adjust(16)
      yield* s.move(sample(px * frame, frame))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= frame))
    }
    return { runs: Array.map(runs, (run) => ({ ...run })), cost, began, stopped: yield* Clock.currentTimeMillis }
  }))

/** The longest the drag went without a render landing while the pointer moved, ms. */
const longestWait = (drag: { readonly runs: ReadonlyArray<Run>; readonly began: number; readonly stopped: number }) => {
  const landings = Array.map(Array.filter(drag.runs, (r) => r.landed && r.end <= drag.stopped), (r) => r.end)
  const times = [drag.began, ...landings, drag.stopped]
  return Array.reduce(Array.zip(times, Array.drop(times, 1)), 0, (most, [a, b]) => Math.max(most, b - a))
}

/** Each render cut off: the state it drew, and how far in (ms). */
const cutOff = (drag: { readonly runs: ReadonlyArray<Run> }) =>
  Array.map(Array.filter(drag.runs, (r) => !r.landed && r.end !== Infinity), (r) => ({
    value: r.value,
    after: r.end - r.start
  }))

/** Of those, the ones cut off late: past half done, or with under a frame left to run. */
const cutOffLate = (drag: { readonly runs: ReadonlyArray<Run>; readonly cost: number }) =>
  Array.filter(cutOff(drag), ({ after }) => after >= drag.cost / 2 || drag.cost - after < FRAME)

describe("Drag session: slow renders", () => {
  it.effect("lands a render at least every 100 ms under steady movement", () =>
    Effect.gen(function*() {
      expect(longestWait(yield* steadily(real, 10))).toBeLessThanOrEqual(PROGRESS)
      expect(longestWait(yield* steadily(real, 7))).toBeLessThanOrEqual(PROGRESS)
      // Giving way to every newer render, the drag lands its first at 40 ms and nothing more till the pointer stops.
      expect(longestWait(yield* steadily(mutant({ interrupts: () => true }), 10))).toBe(360)
    }))

  it.effect("cuts a render off only under half done with a frame left to run", () =>
    Effect.gen(function*() {
      const paces = [[10, {}], [7, {}], [10, { cost: 24 }], [10, { cost: 60, every: 20 }]] as const
      for (const [px, pace] of paces) {
        const drag = yield* steadily(real, px, pace)
        expect([cutOff(drag).length > 0, cutOffLate(drag)]).toEqual([true, []])
      }
      const lastFrame = mutant({
        interrupts: (elapsed, cost, sinceLanding) => elapsed < cost / 2 && sinceLanding + cost <= PROGRESS
      })
      expect(cutOffLate(yield* steadily(lastFrame, 10, { cost: 24 }))).toContainEqual({ value: 40, after: 8 })
      const pastHalf = mutant({
        interrupts: (elapsed, cost, sinceLanding) => cost - elapsed >= FRAME && sinceLanding + cost <= PROGRESS
      })
      expect(cutOffLate(yield* steadily(pastHalf, 10, { cost: 60, every: 20 }))).toContainEqual({
        value: 40,
        after: 36
      })
    }))
})

describe("Drag session: renders let go", () => {
  it.effect("goes on past a render it cannot interrupt, and never shows it landing late", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const ended = yield* Deferred.make<void>()
      const drawn: Array<number> = []
      const late = sceneAt(10)
      const target = slider({
        spec: () => stops(),
        // The first render, the stop at 150's, waits at the gate and cannot be interrupted; every other lands at once.
        render: (state) =>
          Effect.suspend(() => {
            drawn.push(state.value)
            return drawn.length > 1 ? Effect.succeed(sceneAt(state.value)) : Effect.uninterruptible(
              Effect.as(Effect.ensuring(Deferred.await(gate), Deferred.succeed(ended, undefined)), late)
            )
          })
      })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(140, 1))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 1))
      expect(drawn).toEqual([150])
      // The edit starts epoch 1: the render of epoch 0 is let go while it runs on, and epoch 1's all land beside it.
      yield* s.rebase({ value: 50 }, sceneAt(50))
      yield* s.awaitSettled
      expect(drawn).toEqual([150, 150, 250])
      const before = yield* s.latest
      expect(stampOf(before)).toMatchObject({ epoch: 1, matchId: "value=150" })
      yield* Deferred.succeed(gate, undefined)
      yield* Deferred.await(ended)
      // The actor takes the late landing, of an epoch that is over, and shows nothing for it: the same preview stands.
      yield* Effect.repeat(Effect.yieldNow, { times: 20 })
      expect(yield* s.latest).toBe(before)
      yield* s.move(sample(141, 2))
      yield* s.awaitSettled
      const after = yield* s.latest
      expect(stampOf(after)).toMatchObject({ pointerSeq: 2, epoch: 1, matchId: "value=150" })
      expect([before.scene, after.scene]).not.toContain(late)
      expect(after.drawn).toBe(before.drawn)
    }))

  it.effect("discards a render that landed before an edit the actor takes first", () =>
    Effect.gen(function*() {
      const gates = [yield* Deferred.make<void>(), yield* Deferred.make<void>()] as const
      const count = { renders: 0, previews: 0 }
      const target = slider({
        spec: () =>
          Drag.during(stops(), (scene) => {
            count.previews++
            return scene
          }),
        render: (state) =>
          Effect.suspend(() =>
            Effect.as(Deferred.await(count.renders++ === 0 ? gates[0] : gates[1]), sceneAt(state.value))
          )
      })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(140, 1))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 1))
      const before = count.previews
      // The render lands as the edit is sent: both wait on the actor, which takes the edit, then the older epoch's landing.
      yield* Deferred.succeed(gates[0], undefined)
      yield* s.rebase({ value: 50 }, sceneAt(50))
      yield* Effect.repeat(Effect.yieldNow, { times: 20 })
      // The edit shows one preview, and the landing it left behind none; epoch 1's own render still waits.
      expect([count.renders, count.previews - before]).toEqual([2, 1])
      yield* Deferred.succeed(gates[1], undefined)
      yield* s.awaitSettled
      expect(stampOf(yield* s.latest)).toMatchObject({ epoch: 1, matchId: "value=150" })
    }))

  it.effect("yields between synchronous background renders once a slice elapses", () =>
    Effect.gen(function*() {
      const base = yield* Clock.Clock
      let monotonicNs = 0n
      // Synthetic monotonic clock: each synchronous render spends 2.5 ms without yielding inside itself.
      const steppingClock: Clock.Clock = {
        currentTimeMillisUnsafe: () => base.currentTimeMillisUnsafe(),
        currentTimeMillis: base.currentTimeMillis,
        currentTimeNanosUnsafe: () => base.currentTimeNanosUnsafe(),
        currentTimeNanos: base.currentTimeNanos,
        monotonicTimeNanosUnsafe: () => monotonicNs,
        monotonicTimeNanos: Effect.sync(() => monotonicNs),
        sleep: (duration) => base.sleep(duration)
      }
      let renders = 0
      let peerTurns = 0
      const target = slider({
        spec: () => stops(Array.map(Array.range(1, 20), (i) => i * 10)),
        render: (state) =>
          Effect.sync(() => {
            renders++
            monotonicNs += 2_500_000n
            return sceneAt(state.value)
          })
      })
      yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* Drag.start(target, pressAt(0))
        // Competing fiber increments on every scheduler turn while background renders run.
        const peer = yield* Effect.forkScoped(Effect.forever(Effect.andThen(
          Effect.sync(() => {
            peerTurns++
          }),
          Effect.yieldNow
        )))
        yield* s.awaitSettled
        yield* Effect.sync(() => peer.interruptUnsafe())
      })).pipe(Effect.provideService(Clock.Clock, steppingClock))
      expect(renders).toBe(20)
      // Without the actor slice yield, all 20 synchronous renders run in one turn (peerTurns <= 1).
      expect(peerTurns).toBeGreaterThanOrEqual(5)
    }))
})
