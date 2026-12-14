/**
 * A continuous drag back at the start lands nothing (spec 04 §4.1 law 13, `chainRoundTrip`): where the render of the
 * state a drop lands on is drawn within half a screen px of the start's scene, the drop is no edit, and the preview
 * chooses nothing either, though it still shows the state the pointer holds. A solver comes back only as near as it
 * converges, so out and back its numbers are the start's to some ten places, not exactly. The start is the current one:
 * after a switch, the switch's state, where a drop lands the switch alone.
 *
 * On the slider (`slider.ts`) dragged by its `vary`, the knob a 10 × 10 box centred on (value, 50), pressed on its
 * centre, so the value follows the pointer's x through the camera (`Camera.make({ zoom })` shows scene (x, y) at screen
 * (x · zoom, y · zoom)). Half a screen px is a box's edge moving half a px over the zoom: the knob 0.4 scene px from
 * the start is 0.4 screen px at zoom 1 (nothing lands), 0.8 at zoom 2 (the value lands), and 0.8 scene px is 0.4
 * screen px at zoom 0.5 (nothing). Only a render that has landed is read: a drop before the newest numbers are drawn
 * lands them, whatever an older render drew.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Camera from "effect-diagram/Camera"
import * as Drag from "effect-diagram/Drag"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { continuous, knobAt, pressAt, restAt, sample, sceneAt, type Slider, slider } from "./slider.ts"

/** The slider dragged by its value. */
const varied = slider({ spec: (state) => continuous(state) })

/** A value to six places. */
const valueOf = (s: Slider) => Number.round(s.value, 6)

/** Moves the pointer along `xs` (screen px, on the track's line) from the `seq`-th sample, each answered and drawn. */
const along = <S>(s: Drag.Session<S, Slider>, xs: ReadonlyArray<number>, seq: number, y = 50) =>
  Effect.forEach(xs, (x, i) => Effect.andThen(s.move(sample(x, seq + i, y)), s.awaitSettled), {
    concurrency: 1,
    discard: true
  })

describe("Drag session: a continuous drag back at the start", () => {
  it.effect("lands nothing out and back to the press, its preview choosing nothing while it shows the value", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(varied, pressAt(50))
      // Out to 150 and back to 50, 10 px a sample; then the pointer rests on 50.
      const out = Array.map(Array.range(6, 15), (k) => 10 * k)
      const back = Array.map(Array.range(1, 10), (k) => 150 - 10 * k)
      yield* along(s, [...out, ...back], 1)
      yield* restAt(s, 50, 21)
      const p = yield* s.latest
      expect({ continuous: p.continuous, choice: p.choice, shown: Option.map(p.shown, valueOf) }).toEqual({
        continuous: true,
        choice: Option.none(),
        shown: Option.some(50)
      })
      expect(yield* s.drop).toEqual(Option.none())
    }))

  it.effect("lands nothing within half a screen px of the start, the value further, at every zoom", () =>
    Effect.gen(function*() {
      /** Pressed on the knob at 50 at `zoom`, out 10 screen px and back to `to` on the track, then dropped. */
      const droppedAt = (zoom: number, to: number) =>
        Effect.gen(function*() {
          const at = { x: 50 * zoom, y: 50 * zoom }
          const s = yield* Drag.start(varied, { ...pressAt(50, { at }), camera: Camera.make({ zoom }) })
          yield* along(s, [at.x + 10, to * zoom], 1, at.y)
          return Option.map(yield* s.drop, valueOf)
        })
      expect([yield* droppedAt(1, 50.4), yield* droppedAt(2, 50.4), yield* droppedAt(0.5, 50.8)]).toEqual([
        Option.none(),
        Option.some(50.4),
        Option.none()
      ])
    }))

  it.effect("lands the newest numbers dropped before their render lands, an older render back at the start", () =>
    Effect.gen(function*() {
      // Only the start's value is ever drawn: the vary's first render, at the press's numbers, which reads its guess.
      const target = slider({
        spec: (state) => continuous(state),
        render: (state) => (state.value === 50 ? Effect.succeed(sceneAt(50)) : Effect.never)
      })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.awaitSettled
      yield* s.move(sample(150, 1))
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 1))
      expect(Option.map(yield* s.drop, valueOf)).toEqual(Option.some(150))
    }))

  it.effect("after a switch, lands the switch alone back at its state", () =>
    Effect.gen(function*() {
      // From 50 the switch to 150, then the value from there: out to 200 and back to 150, where the switch put it.
      const spec = Drag.closest<Slider, Slider>([
        Drag.state({ value: 50 }, { guess: knobAt(50) }),
        Drag.switchToStateAndFollow({ value: 150 }, (state) => continuous(state))
      ])
      const s = yield* Drag.start(slider({ spec: () => spec }), pressAt(50))
      yield* s.awaitSettled
      yield* along(s, [150], 1)
      expect((yield* s.latest).epoch).toBe(1)
      const out = Array.map(Array.range(1, 5), (k) => 150 + 10 * k)
      const back = Array.map(Array.range(1, 5), (k) => 200 - 10 * k)
      yield* along(s, [...out, ...back], 2)
      yield* restAt(s, 150, 12)
      expect(Option.map((yield* s.latest).choice, valueOf)).toEqual(Option.some(150))
      expect(yield* s.drop).toEqual(Option.some({ value: 150 }))
    }))
})
