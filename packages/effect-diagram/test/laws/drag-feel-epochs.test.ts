/**
 * `blend`'s state shown after a switch, drawn from the switch (spec 04 §4.1 item 5): each epoch's states are drawn by
 * the target from that epoch's own start, as the engine draws them, and a state shown that cannot be drawn so is
 * counted, not skipped. On m2-drag's slider (`../drag/slider.ts`) pressed at 50, whose drag is the nearest of 50 and a
 * switch to 150 that follows the value from there (`../drag/back.test.ts`), with an `apply` that keeps the knob on its
 * track (0 to 300, to a px, as a solve kept there comes back only as near as it converges) and takes a value past 150
 * only from 150 on: past the switch the state shown is the switch's to draw, never the press's. Two engines planted at
 * the session, each showing the switch's state as it does not stand for it: stepped 20 a step past 150, and moved off
 * the track; each rejected at zoom 0.5, where the real engine holds. At zoom 1 and 2 `blend` finds the real engine's
 * own state shown jumping at the switch (`SWITCH_SHOWN`), now fixed. Seed 1, as the gate runs (T1).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import { defaultKernel } from "../../../drag/src/internal/drag/kernel.ts"
import { continuous, knobAt, sceneAt, type Slider, slider } from "../drag/slider.ts"

/** From 50, the nearest of 50 and the switch to 150, which follows the value from there. */
const switching = slider({
  spec: () =>
    Drag.closest<Slider, Slider>([
      Drag.state({ value: 50 }, { guess: knobAt(50) }),
      Drag.switchToStateAndFollow({ value: 150 }, (state) => continuous(state))
    ]),
  apply: (state, action) =>
    Number.between(action.value, { minimum: -1, maximum: 301 }) && (state.value >= 150 || action.value <= 150)
      ? Option.some(action)
      : Option.none()
})

/** The slider at 50. */
const cases = [{ state: { value: 50 }, scene: sceneAt(50) }]

/** The real engine, as the suite drives it. */
const real: Driver = {
  start: makeEngine(defaultKernel),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  feel: Drag.Feel
}

/** The real engine whose previews past the press's epoch show `value` for the value the engine shows. */
const showing = (value: (shown: number) => number): Driver => ({
  ...real,
  start: (target, options) =>
    Effect.map(real.start(target, options), (session) => {
      // The suite is generic over the state; this plant shows the slider's (a test's casts, not the suite's).
      const plant = <A>(p: Drag.Preview<A>): Drag.Preview<A> =>
        p.epoch === 0
          ? p
          : { ...p, shown: Option.map(p.shown, (s) => ({ value: value((s as unknown as Slider).value) }) as A) }
      return { ...session, latest: Effect.map(session.latest, plant), previews: Stream.map(session.previews, plant) }
    })
})

/** `blend` alone at `zoomLevels`. */
const blendOn = (driver: Driver, zoomLevels: ReadonlyArray<number>) =>
  Effect.map(feelWith(driver)(switching, cases, { laws: ["blend"], zoomLevels }), ([r]) => r)

/**
 * What `blend` found on the real engine at zoom 1 and 2, the first frame after the switch: the first preview of the
 * vary it follows showed its numbers solved with the knob's centre under the pointer (104.68), not the point grabbed,
 * while its settled scene drew them with the grab kept (106.86), so the state shown jumped 3.67 px as the pointer moved
 * 1.5 px at zoom 1, and 5.85 px at zoom 2. The press grabbed the knob 2.18 px left of its centre, which the vary's
 * guess (`knobAt`) names; the vary took the grabbed point's offset from its guess as nought till its first render
 * landed (memory.ts `varyOf`, land.ts `calibrate`), and after a switch it is solved at once, before that render lands.
 * Taken where its start draws the grabbed point, the offset is 2.18 px left from the first solve, which keeps the grab
 * under the pointer: the knob's centre 2.18 px right of it, 106.86 as settled (m2-drag, M2).
 */
const SWITCH_SHOWN = "after the switch, the first preview of the vary it follows shows its numbers solved with the " +
  "knob's centre under the pointer, not the point grabbed (memory.ts varyOf)"

describe("blend after a switch, each epoch drawn from its own start", () => {
  it.effect("holds on the real engine at zoom 0.5, having checked something", () =>
    Effect.map(blendOn(real, [0.5]), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  it.effect(`holds on the real engine at zoom 1 and 2, where it found that ${SWITCH_SHOWN}`, () =>
    Effect.map(blendOn(real, [1, 2]), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  it.effect("rejects a state shown stepped 20 a step past the switch, which only the switch's state draws", () =>
    Effect.map(
      blendOn(showing((v) => (v <= 150 ? v : 150 + Math.round((v - 150) / 20) * 20)), [0.5, 1, 2]),
      (result) => {
        expect(result?.ok).toBe(false)
        expect(result?.message).toMatch(
          /^blend fails on case 0, part knob, zoom 0\.5, seed 1: the state shown jumped: mark knob moved \d+\.\d\d px as the pointer moved \d+\.\d\d px$/
        )
      }
    ))

  it.effect("rejects a state shown off the track past the switch, counted where no start draws it", () =>
    Effect.map(blendOn(showing((v) => v + 400), [0.5, 1, 2]), (result) => {
      expect(result?.ok).toBe(false)
      expect(result?.message).toMatch(
        /^blend fails on case 0, part knob, zoom 0\.5, seed 1: \d+ of \d+ frames show a state that cannot be drawn from its epoch's start \(epoch 1: the target refuses it there\)$/
      )
    }))
})
