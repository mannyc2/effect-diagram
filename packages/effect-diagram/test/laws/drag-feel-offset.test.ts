/**
 * Where the feel laws find a state when the press holds the grab off the pointer (drag-semantics §7): a line grabbed by
 * its nearer end (it has no body a press moves, `hasBody`), pressed along it, holds that end the press's offset from
 * the pointer, and the engine reads the grabbed point there, the pointer less that offset, as `Drag.targetOf` answers.
 * A listed state's anchor is where the pointer finds it, its grabbed point and the offset, and a preview's grabbed
 * point is read where the pointer holds it. On a wire drawn as m2-drag's slider draws its knob (`../drag/slider.ts`),
 * on the real engine, seed 1, as the gate runs (T1): the suite presses the wire at 0.28 of its box (its grip for case
 * 0's first part), 5.65 px right of its from-end.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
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

/** The `base` driver whose previews draw the wire `dx` scene px right of where the engine draws it. */
const shifted = (dx: number, base: Driver = real): Driver => ({
  ...base,
  start: (target, options) =>
    Effect.map(base.start(target, options), (session) => {
      const plant = <A>(p: Drag.Preview<A>): Drag.Preview<A> => ({
        ...p,
        scene: {
          ...p.scene,
          marks: Array.map(p.scene.marks, (m) => (m.id === WIRE ? { ...m, transform: [1, 0, 0, 1, dx, 0] } : m))
        }
      })
      return { ...session, latest: Effect.map(session.latest, plant), previews: Stream.map(session.previews, plant) }
    })
})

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

  /** The wire drawn 1 px right of where the engine draws it: at zoom 0.5, 0.5 px off each state's render. */
  it.effect("betweenExactAtVertices rejects the wire drawn 1 px off", () =>
    Effect.map(lawOn(shifted(1), "betweenExactAtVertices", blended), (result) => {
      expect(result?.ok).toBe(false)
      expect(result?.message).toBe(
        "betweenExactAtVertices fails on case 0, part wire, zoom 0.5, seed 1: at a listed state's anchor, mark wire " +
          "is 0.500 px off its render"
      )
    }))

  /**
   * The vary holds the from-end 5.65 px left of the pointer wherever it goes, where the pointer holds it. Read at the
   * pointer, at zoom 0.5 it was 2.82 px off, past the 1.77 px the pointer was, two 1.47 px steps from the press (the
   * first within its 2 px tremor radius), from the end of the wire at 48, the value nudged up (`Drag.reach`), at
   * (19, 25). Its walk holds. At rest 40 screen px past where the pointer finds the wire at 32, at (-26.18, 25) on the
   * screen, (-52.35, 50) in the scene, the value stops at the track's start, 10, whose render draws the from-end at 0,
   * and the engine draws it under the pointer less the press's offset, at -58.00: 58 scene px, 29.00 screen px off
   * (PAST_REACH: view.ts placedOf, m2-drag's round 6 item 2). Once the engine draws it at 0, `follow` holds here.
   */
  it.effect("follow on the wire's vary fails past its reach alone, its end drawn under the pointer (PAST_REACH)", () =>
    Effect.map(lawOn(real, "follow", varied), (result) => {
      expect(result?.message).toBe(
        "follow fails on case 0, part wire, zoom 0.5, seed 1: at rest past the anchors, mark wire is 29.00 px from " +
          "where the state shown draws it"
      )
      expect(result?.checked).toBeGreaterThan(0)
    }))

  /**
   * The wire drawn 4 px right of where the engine draws it: at zoom 0.5 its end is 2 px from where the pointer holds
   * it, two steps from the press 1.07 px from where the pointer finds the wire at 48, (21.82, 25).
   */
  it.effect("follow rejects the wire drawn 4 px off", () =>
    Effect.map(lawOn(shifted(4), "follow", varied), (result) => {
      expect(result?.ok).toBe(false)
      expect(result?.message).toBe(
        "follow fails on case 0, part wire, zoom 0.5, seed 1: the grabbed point is 2.00 px from the pointer, 1.07 px " +
          "from a listed state"
      )
    }))
})
