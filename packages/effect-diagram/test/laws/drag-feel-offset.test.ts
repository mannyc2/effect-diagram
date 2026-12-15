/**
 * Where the feel laws find a state when the press holds the grab off the pointer (drag-semantics §7): a line pressed
 * along it holds its nearer end the press's offset from the pointer, and the engine reads the grabbed point there, the
 * pointer less that offset, as `Drag.targetOf` answers. A listed state's anchor is where the pointer finds it, its
 * grabbed point and the offset, and a preview's grabbed point is read where the pointer holds it. On a wire drawn as
 * m2-drag's slider draws its knob (`../drag/slider.ts`), on the real engine, seed 1, as the gate runs (T1): the suite
 * presses the wire at 0.28 of its box (its grip for case 0's first part), 5.65 px right of its from-end.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { makeEngine } from "../../../drag/src/internal/drag/engine.ts"
import type { Driver } from "../../../drag/src/internal/drag/feel/driver.ts"
import { feelWith } from "../../../drag/src/internal/drag/feel/suite.ts"
import type { Law } from "../../../drag/src/internal/drag/feel/types.ts"
import { defaultKernel } from "../../../drag/src/internal/drag/kernel.ts"
import { keyOf, type Slider } from "../drag/slider.ts"

/** The real engine, as the suite drives it. */
const real: Driver = {
  start: makeEngine(defaultKernel),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  feel: Drag.Feel
}

/** The wire's part key: a line, grabbed by its ends. */
const WIRE = "wire"

/** The wire at `value`: a line keyed `wire` from (value - 10, 50) to (value + 10, 50), on a 300 × 100 track. */
const wireAt = (value: number): Scene.Scene => ({
  ...Scene.empty(300, 100),
  marks: [{
    _tag: "Path",
    id: WIRE,
    part: WIRE,
    role: "edge",
    outline: Scene.polyline([{ x: value - 10, y: 50 }, { x: value + 10, y: 50 }])
  }]
})

/**
 * The wire as a drag's target, grabbed by its ends: `spec` by the end pressed (-10 for the from-end, 10 for the
 * to-end, from the wire's middle), the nearer `at` with the wire at `value`.
 */
const wire = (spec: (end: number) => Drag.Spec<Slider>): Drag.Target<Slider> => ({
  ...Drag.target<Slider>({
    render: (state) => wireAt(state.value),
    specAt: (state, _scene, _part, at) => spec(at.x <= state.value ? -10 : 10),
    keyOf
  }),
  hasEnds: (part) => part === WIRE
})

/** The wire at 40 and at 60 blended, each guessed where the end pressed is drawn there. */
const blended = wire((end) =>
  Drag.between(Array.map([40, 60], (value) => Drag.state<Slider>({ value }, { guess: { x: value + end, y: 50 } })))
)

/** The wire's value dragged, a `vary` whose end pressed is guessed where it is drawn, kept on the track (10 to 290). */
const varied = wire((end) =>
  Drag.vary<Slider>({
    params: [40],
    action: ([value = 0]) => ({ value }),
    guess: ([value = 0]) => ({ x: value + end, y: 50 }),
    constraints: [([value = 0]) => 10 - value, ([value = 0]) => value - 290]
  })
)

/** The wire at 40, its only case. */
const cases = [{ state: { value: 40 }, scene: wireAt(40) }]

/** `law` alone on the wire on `driver`, at zoom 0.5, 1 and 2. */
const lawOn = (driver: Driver, law: Law, target: Drag.Target<Slider>) =>
  Effect.map(feelWith(driver)(target, cases, { laws: [law] }), ([r]) => r)

describe("the anchors where the pointer finds each state, the press holding the grab off it", () => {
  /**
   * Pressed 5.65 px right of its from-end, the wire holds that end 5.65 px left of the pointer, so the pointer finds
   * the wire at 60 at (55.65, 50), where it holds the end at (50, 50), the wire at 60's own. Walked to the end itself,
   * it held it at (44.35, 50): the wire blended 0.72 of the way to 60, drawn 5.65 px off its render, 2.824 screen px
   * at zoom 0.5.
   */
  it.effect("betweenExactAtVertices holds on the wire blended, having checked something", () =>
    Effect.map(lawOn(real, "betweenExactAtVertices", blended), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * The vary holds the from-end 5.65 px left of the pointer wherever it goes, where the pointer holds it. Read at the
   * pointer, at zoom 0.5 it was 2.82 px off, past the 1.77 px the pointer was, two 1.47 px steps from the press (the
   * first within its 2 px tremor radius), from the end of the wire at 48, the value nudged up (`Drag.reach`), at
   * (19, 25).
   */
  it.effect("follow holds on the wire's vary, having checked something", () =>
    Effect.map(lawOn(real, "follow", varied), (result) => {
      expect(result?.message).toBeUndefined()
      expect(result?.checked).toBeGreaterThan(0)
    }))
})
