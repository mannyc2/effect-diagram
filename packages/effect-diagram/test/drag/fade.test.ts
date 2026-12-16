/**
 * A render that lands while the pointer rests fades in (spec 04 §4.1 law 2, `still`: no mark jumps at rest; `admitPx`
 * capped at a third of a fade a frame, and under the jitter admission by time over `admitMs`). On the slider
 * (`slider.ts`) pressed at 50 and moved onto the stop at 150, whose render is held back: till it lands the start's scene
 * stands in, the knob's box at 45 (drag-semantics 5). When it lands, the scene on screen does not jump: the render is
 * admitted by the rest, a whole fade over 120 ms (`admitMs`), so the knob's box slides from 45 to 145, 100 px in
 * 120 ms of rest: 13⅓ px each 16 ms. By the samples' time where the clock stands still (a sample at rest every
 * 16 ms, as m2-feel's laws drive a drag), and by the `Clock` where no sample comes (a tick a 16 ms frame, the pointer
 * at rest since well before the render landed).
 *
 * A render whose landing moves no mark half a screen px from the scene on screen (a mark's box as drawn, its opacity a
 * whole fade the scene's diagonal; one it adds or drops faded in or out), and changes nothing else one sees (its paint,
 * words and path points: `seen.test.ts`), is shown at once, unfaded: there is nothing to see fade. On the slider
 * between a stop just past 150 and one at 250, pressed on the knob at 150 (its box's left at 145) and moved 3 screen px
 * down, out of the tremor radius, so the stop is matched (a few px off; 250 a hundred), its render held back till
 * then: the stop at 150.3 moves the knob 0.3 px, shown at once; the one at 150.6 moves it 0.6 px, faded in from 145 by
 * the rest; and at zoom 2 the same 0.3 scene px is 0.6 screen px, faded in too.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Camera from "effect-diagram/Camera"
import * as Drag from "effect-diagram/Drag"
import type * as Scene from "effect-diagram/Scene"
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

describe("BOX_BLEND: a render landing on a walk under the jitter fades in by the walk's travel (open, M5)", () => {
  /**
   * The knob's box from the landing on, the pointer walking right 1.5 px a sample, 16 ms apart, under the 2 px jitter:
   * to 145.5, then 147, 148.5 and 150 before 150's render lands, and on 151.5 to 162 after.
   */
  const walked = Effect.gen(function*() {
    const gate = yield* Deferred.make<void>()
    const s = yield* Drag.start(heldBack(gate), pressAt(50))
    for (const [seq, x] of [[1, 145.5], [2, 147], [3, 148.5], [4, 150]] as const) {
      yield* s.move(sample(x, seq))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
    }
    yield* Deferred.succeed(gate, undefined)
    yield* s.awaitSettled
    const slid = [knobOf(yield* s.latest)]
    for (let seq = 5; seq <= 12; seq++) {
      yield* s.move(sample(150 + 1.5 * (seq - 4), seq))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
      slid.push(knobOf(yield* s.latest))
    }
    return slid
  })

  /**
   * The fade pays what the pointer pays: at rest 64 px over 120 ms, 8.53 a 16 ms sample (the knob 13.33 px of its
   * 100, `SLIDE`); on a move its travel. Each sample of the walk lies 1.5 px from the one before, 4.5 px from the one
   * three before, past the 4 px two samples of tremor span: a walk, every sample paid its 1.5 px, 1.5 / 64 of the fade,
   * the knob 2.34375 px a sample from 45: 47.34375, 49.6875, ... 63.75 after eight. Read against where the pointer
   * last moved past the jitter, every other sample is tremor (3 px from it, then 1.5), paid by time: the knob 2.34 px,
   * then 13.33, a sample. Pinned: paying a walk its travel (glide.ts `walks`) slows the fade on Parcel's face past
   * what `follow` allows (the mouth 1.96 px from the pointer, 1.45 px from a listed state), so how a walk under the
   * jitter pays is the user's call (M5's m5-drag-parked).
   */
  it.effect.fails("each sample pays its 1.5 px of travel, not the time a tremor sample pays", () =>
    Effect.map(walked, (slid) => expect(slid).toEqual(Array.makeBy(9, (k) => Number.round(45 + 2.34375 * k, 6)))))
})

describe("Drag session: a render landing that moves a mark farther than a whole fade", () => {
  /**
   * Spec 04 law 2 bounds a mark at rest by the diagonal of the scene the drag was pressed on (316.23 px, the slider's
   * 300 × 100) per `admitMs`, a whole fade; a landing whose marks would move farther fades in for longer, as the law's
   * "at least" allows, so none outruns it. Pressed at 50 and moved onto the stop at 150, whose render is held back and
   * draws the knob two diagonals off, its box from 45 to 677.455532 on a scene grown to 1000 × 100: the fade takes
   * 240 ms, 632.455532 px, a fifteenth of it each 16 ms of rest (316.23 px per 120 ms), not 120 ms at twice that.
   */
  it.effect("fades it in over as many whole fades as it moves the press's diagonals, each mark within the pace", () =>
    Effect.gen(function*() {
      const far: Scene.Scene = { ...sceneAt(682.455532), width: 1000 }
      const gate = yield* Deferred.make<void>()
      const target = slider({
        spec: () => stops(),
        render: (state) =>
          state.value === 150 ? Effect.as(Deferred.await(gate), far) : Effect.succeed(sceneAt(state.value))
      })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(150, 1))
      yield* Deferred.succeed(gate, undefined)
      yield* s.awaitSettled
      const slid = [knobOf(yield* s.latest)]
      for (let seq = 2; seq <= 17; seq++) {
        yield* s.move(sample(150, seq))
        yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
        slid.push(knobOf(yield* s.latest))
      }
      expect(slid).toEqual([
        ...Array.map(Array.range(0, 14), (k) => Number.round(45 + (632.455532 * k) / 15, 6)),
        677.455532,
        677.455532
      ])
    }))
})

describe("Drag session: a render landing that moves no mark half a screen px", () => {
  /**
   * The knob's box when the stop at `stop` lands, and once the pointer has rested past `admitMs` (eight samples, 128
   * ms): pressed on the knob at 150 at `zoom`, moved 3 screen px down, its render held back till then.
   */
  const landing = (stop: number, zoom = 1) =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const target = slider({
        spec: () => stops([stop, 250]),
        render: (state) => Effect.as(state.value === stop ? Deferred.await(gate) : Effect.void, sceneAt(state.value))
      })
      const at = { x: 150 * zoom, y: 50 * zoom }
      const s = yield* Drag.start(target, { ...pressAt(150, { at }), camera: Camera.make({ zoom }) })
      const below = (seq: number) =>
        Effect.andThen(
          s.move(sample(at.x, seq, at.y + 3)),
          Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
        )
      yield* below(1)
      yield* Deferred.succeed(gate, undefined)
      yield* s.awaitSettled
      const landed = knobOf(yield* s.latest)
      for (let seq = 2; seq <= 9; seq++) yield* below(seq)
      return [landed, knobOf(yield* s.latest)]
    })

  it.effect("shows it at once, unfaded, and fades in one that moves a mark further", () =>
    Effect.gen(function*() {
      expect(yield* landing(150.3)).toEqual([145.3, 145.3])
      expect(yield* landing(150.6)).toEqual([145, 145.6])
      expect(yield* landing(150.3, 2)).toEqual([145, 145.3])
    }))
})
