/**
 * Slow renders under steady movement (spec 04 §3.1's cost model), on the slider (`slider.ts`) with a stop every 10 px:
 * every render takes 40 ms of the TestClock and the pointer moves on every 16 ms frame, so the state the drag wants
 * drawn keeps changing under the render running. The actor cuts a render off for a newer one only early (under half
 * done, with a frame left to run), and only where the newer one, at the cost renders take, lands within 100 ms of the
 * last landing: so a render lands at least every 100 ms however the pointer moves.
 *
 * Two speeds. At 10 px a frame the state shown changes every frame: from the first landing (at 40 ms) each render of
 * the state under the pointer is cut off 8 or 16 ms in, till the one started at 96 ms, whose successor would land past
 * 140; it lands at 136, and so on every 96 ms. Cutting off whenever a render has landed in the last 100 ms instead
 * (p4's rule) keeps cutting till 140 and lands at 168, 128 ms on. At 7 px a frame the state changes on most frames,
 * and some render is 32 ms in when it does: past half done, so it lands.
 *
 * Each check runs on the actor and on an engine broken through the kernel's `interrupts` seam: one that always gives
 * way starves (once the pointer moves, nothing lands), and one that gives way past half done cuts renders off late.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import { defaultKernel, type Kernel } from "../../../drag/src/internal/drag/kernel.ts"
import type { Starter } from "./p4.ts"
import { pressAt, sample, sceneAt, slider, stops } from "./slider.ts"

/** What a render costs here (the TestClock's ms), a frame, and the longest a drag may go without a render landing. */
const COST = 40
const FRAME = 1000 / 60
const PROGRESS = 100

const real: Starter = (target, options) => Drag.start(target, options)
const mutant = (seam: Partial<Kernel>): Starter => makeEngine({ ...defaultKernel, ...seam })

/** A render as it went: when it started, and when it ended, landed or cut off (never, while it runs). */
interface Run {
  readonly start: number
  end: number
  landed: boolean
}

/**
 * A steady drag from 0, the pointer `px` further each 16 ms frame for 25 frames (400 ms): every render as it stood when
 * the pointer stopped (copies, so that the drag's end, cutting off the render it finds running, is not counted).
 */
const steadily = (start: Starter, px: number) =>
  Effect.scoped(Effect.gen(function*() {
    const runs: Array<Run> = []
    const target = slider({
      spec: () => stops(Array.map(Array.range(0, 99), (i) => 10 * i)),
      render: (state) =>
        Effect.gen(function*() {
          const run: Run = { start: yield* Clock.currentTimeMillis, end: Infinity, landed: false }
          runs.push(run)
          yield* Effect.onInterrupt(Effect.sleep(COST), () =>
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
    return { runs: Array.map(runs, (run) => ({ ...run })), began, stopped: yield* Clock.currentTimeMillis }
  }))

/** The longest the drag went without a render landing while the pointer moved, ms. */
const longestWait = (drag: { readonly runs: ReadonlyArray<Run>; readonly began: number; readonly stopped: number }) => {
  const landings = Array.map(Array.filter(drag.runs, (r) => r.landed && r.end <= drag.stopped), (r) => r.end)
  const times = [drag.began, ...landings, drag.stopped]
  return Array.reduce(Array.zip(times, Array.drop(times, 1)), 0, (most, [a, b]) => Math.max(most, b - a))
}

/** How far into each render cut off it was cut off, ms. */
const cutOffAt = (drag: { readonly runs: ReadonlyArray<Run> }) =>
  Array.map(Array.filter(drag.runs, (r) => !r.landed && r.end !== Infinity), (r) => r.end - r.start)

/** Cut off past half done, or with under a frame left to run. */
const late = (elapsed: number) => elapsed >= COST / 2 || COST - elapsed < FRAME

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
      for (const px of [10, 7]) {
        const cut = cutOffAt(yield* steadily(real, px))
        expect([cut.length > 0, Array.filter(cut, late)]).toEqual([true, []])
      }
      // Giving way past half done (while renders land in time), a render 32 ms into its 40 is cut off.
      const pastHalf = mutant({ interrupts: (_elapsed, cost, sinceLanding) => sinceLanding + cost <= PROGRESS })
      expect(Array.filter(cutOffAt(yield* steadily(pastHalf, 7)), late)).not.toEqual([])
    }))
})
