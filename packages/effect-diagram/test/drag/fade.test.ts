/**
 * A render that lands while the pointer rests fades in (spec 04 §4.1 law 2, `still`: no mark jumps at rest; `admitPx`
 * capped at a third of a fade a frame, and under the jitter admission by time over `admitMs`). On the slider
 * (`slider.ts`) pressed at 50 and moved onto the stop at 150, whose render is held back: till it lands the start's scene
 * stands in, the knob's box at 45 (drag-semantics 5). When it lands, the scene on screen does not jump: the render is
 * admitted by the rest, a whole fade over 120 ms (`admitMs`), so the knob's box slides from 45 to 145, 100 px in
 * 120 ms of rest: 13⅓ px each 16 ms. By the samples' time where the clock stands still (a sample at rest every
 * 16 ms, as m2-feel's laws drive a drag), and by the `Clock` where no sample comes (a tick a 16 ms frame, the pointer
 * at rest since well before the render landed).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import { defaultKernel } from "../../../drag/src/internal/drag/kernel.ts"
import type { Starter } from "./p4.ts"
import { KNOB, pressAt, sample, sceneAt, type Slider, slider, stops } from "./slider.ts"

/** The slider between 50, 150 and 250 whose render of 150 waits on `gate`. */
const heldBack = (gate: Deferred.Deferred<void>) =>
  slider({
    spec: () => stops(),
    render: (state) =>
      state.value === 150 ? Effect.as(Deferred.await(gate), sceneAt(150)) : Effect.succeed(sceneAt(state.value))
  })

/** The left edge of the knob's box on a preview, to a millionth of a px. */
const knobOf = (p: Drag.Preview<Slider>) =>
  Option.getOrUndefined(Option.map(
    Array.findFirst(p.scene.marks, (mark) => mark.part === KNOB),
    (mark) => (mark._tag === "Rect" ? Number.round(mark.x, 6) : undefined)
  ))

/** The knob's box as the render of 150 fades in: from 45, 100 px over 120 ms, a step each 16 ms. */
const SLIDE = [45, 58.333333, 71.666667, 85, 98.333333, 111.666667, 125, 138.333333, 145]

describe("Drag session: a render landing at rest fades in", () => {
  /** The knob's box from the landing on, the pointer resting on 150 a sample every 16 ms, the clock standing still. */
  const slidOn = (start: Starter) =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const s = yield* start(heldBack(gate), pressAt(50))
      yield* s.move(sample(150, 1))
      yield* Deferred.succeed(gate, undefined)
      yield* s.awaitSettled
      const slid = [knobOf(yield* s.latest)]
      for (let seq = 2; seq <= 9; seq++) {
        yield* s.move(sample(150, seq))
        yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
        slid.push(knobOf(yield* s.latest))
      }
      return slid
    })

  it.effect("by the samples' time, the clock standing still; shown whole at once, it jumps", () =>
    Effect.gen(function*() {
      expect(yield* slidOn((target, options) => Drag.start(target, options))).toEqual(SLIDE)
      // Broken: the render shown whole the moment it lands (the engine as first built), the box jumping 100 px at rest.
      const whole = makeEngine({ ...defaultKernel, fadeIn: false })
      expect(yield* slidOn(whole)).toEqual(Array.replicate(145, SLIDE.length))
    }))

  it.effect("by the Clock where no sample comes", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const s = yield* Drag.start(heldBack(gate), pressAt(50))
      yield* s.move(sample(150, 1))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 1))
      // The pointer rests 100 ms, its render still held back; then it lands, and the clock runs on a frame at a time.
      yield* TestClock.adjust(100)
      yield* Deferred.succeed(gate, undefined)
      yield* s.awaitSettled
      const slid = [knobOf(yield* s.latest)]
      for (let tick = 1; tick <= 8; tick++) {
        yield* TestClock.adjust(16)
        slid.push(knobOf(yield* s.latest))
      }
      expect(slid).toEqual(SLIDE)
    }))
})
