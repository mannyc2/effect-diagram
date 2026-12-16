/**
 * Bugs in a vary's solve behind `it.fails` elsewhere (`examples/parcel/test/feel-laws.ts`, `../laws/drag-feel.ts`,
 * `../DragTesting.test.ts`), each found there and cut down to the slider (`slider.ts`): the smallest drag that shows
 * it, its answer worked by hand from the law it breaks. Each is `it.fails` till its fix lands; then it passes here, and
 * the `KNOWN` entries that name it go. Beside the rest (`./diagnosed.test.ts`).
 *
 * - EDGE_STUCK (law 4, `follow`; Parcel's BOX_FOLLOW): a vary whose guess holds its numbers within its constraints, as
 *   Parcel's holds each in the kit's range (`Posing.ts` `varied`), solved to their edge. The solvers read each
 *   number's slope a step on from the numbers (services.ts `jacobian`, COBYLA's simplex), past the edge, where the
 *   guess draws the part as at the edge: no slope, and the solve stayed there when the pointer came back. Parcel's
 *   box squashed to its 1.3 stayed so, its front 16.19 px from the pointer where 1.16 draws it 0.84 px off; drawn
 *   under the pointer, before PAST_REACH, the front hid it. Fixed by m2-drag: a slope is read a step back where the
 *   step on leaves the constraints (services.ts `inward`).
 * - REST_CYCLE (law 4, `follow`, at rest past the anchors; the free layout's): a vary whose render rounds its numbers,
 *   as the free layout's router pins a node to a tenth of a px. A landed render corrects the guess by where it draws
 *   the grabbed point, and each sample at rest solves again under it: numbers a rounding off, a render asked for them,
 *   whose landing corrects the guess again, at every sample, where drag-semantics §7 asks for none. Fixed in M5
 *   (m5-drag-parked): a landing that moves the guess's offset less than a render's rounding, a tenth of a px, corrects
 *   nothing (land.ts `ROUNDING`).
 * - FOLD_JUMPS at a switch (law 3, `small`; Parcel's LID_SHUTS): a vary a switch shows, solved from its start's
 *   numbers, keeps a minimum of its miss far from the pointer where another lies near, and shows it, till a move ends
 *   it and the solve shows the other (`./diagnosed-rigs.test.ts` FOLD_JUMPS). Fixed by m2-drag: a switch's first
 *   solve, half a px or more off the pointer, solves again from the numbers nearest it (solve.ts `nearestNumbers`).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import type * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { boxOf, continuous, KNOB, knobAt, moveTo, pressAt, sceneAt, type Slider, slider } from "./slider.ts"

describe("EDGE_STUCK: a vary solved to its constraints' edge follows the pointer back", () => {
  /** The slider's vary of its value, kept on the track (0 to 300), its guess holding the value there too. */
  const held = (from: Slider): Drag.Spec<Slider> =>
    Drag.vary<Slider>({
      params: [from.value],
      action: ([value = 0]) => ({ value }),
      guess: ([value = 0]) => knobAt(Number.clamp(value, { minimum: 0, maximum: 300 })),
      constraints: [([value = 0]) => -value, ([value = 0]) => value - 300]
    })
  /** Pressed on the knob at 250, walked to 350 and back, 4 px a sample, settling at each: the value, the knob's box. */
  const walked = (solver: Layer.Layer<Drag.VarySolver>) =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: (state) => held(state) }), pressAt(250))
      let p = yield* s.latest
      for (let k = 1; k <= 25; k++) p = yield* moveTo(s, 250 + 4 * k, 50, k)
      for (let k = 26; k <= 50; k++) p = yield* moveTo(s, 450 - 4 * k, 50, k)
      const value = Option.getOrUndefined(Option.map(p.shown, (v) => Number.round(v.value, 2)))
      const knob = boxOf(p, KNOB)
      return { value, knob: knob === undefined ? undefined : Number.round(knob.x, 2) }
    }).pipe(Effect.provide(solver))

  /**
   * Past 300 the constraint `value - 300` stops the solve at the track's end, to its tolerance: 300 and a millionth at
   * most (dragTypes.ts `tolerance`). The knob is drawn there, its box from 295 (PAST_REACH), and stays while the
   * pointer comes back to 300. Read back from the edge where the step on leaves the constraints, as the engine reads a
   * guess-less vary's slope (memory.ts `reading`), the value's slope is 1 there, and the solve follows the pointer
   * back: value 250, the knob's box from 245, under the pointer. Back on the track, at 298, Levenberg-Marquardt read it
   * a step on, 0.3 (a thousandth of the value), at 300.3, where the guess draws the knob at 300 as at the edge: the
   * slope was 0, and so was the step, so the value stayed at 300 and the knob's box at 295 while the pointer went on to
   * 250. COBYLA read it the same way, its step as far on as the pointer was from the knob.
   */
  it.effect(
    "the slider walked past the track's end to 350 and back to 250 shows value 250, its knob under the pointer, with either solver: the slope read back from the edge (services.ts inward; m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const lm = yield* walked(Drag.layerLevenbergMarquardt)
        const cobyla = yield* walked(Drag.layerCobyla)
        expect({ lm, cobyla }).toEqual({ lm: { value: 250, knob: 245 }, cobyla: { value: 250, knob: 245 } })
      })
  )
})

describe("REST_CYCLE: a vary at rest asks for no render, however its render rounds the numbers it draws", () => {
  /** A value to tenths, as the free layout's router pins a node to a tenth of a px. */
  const tenths = (value: number): number => Number.round(value, 1)
  /** The values the slider's continuous drag asks renders of while the pointer rests at 55.04, drawn to tenths. */
  const askedAtRest = Effect.gen(function*() {
    const asked: Array<number> = []
    const target = slider({
      spec: (state) => continuous(state),
      render: (state) =>
        Effect.sync(() => {
          asked.push(state.value)
          return sceneAt(tenths(state.value))
        })
    })
    const s = yield* Drag.start(target, pressAt(50))
    yield* moveTo(s, 55, 50, 1)
    yield* moveTo(s, 55.04, 50, 2)
    const moved = asked.length
    for (let k = 3; k <= 12; k++) yield* moveTo(s, 55.04, 50, k)
    return Array.map(asked.slice(moved), (value) => Number.round(value, 2))
  })

  /**
   * Pressed on the knob at 50, the pointer moves to 55 and then 0.04 px on, the drag settling at each; then it rests at
   * 55.04 ten samples. The vary's guess puts the knob at its value, and a landed render corrects the guess by where it
   * draws the knob (land.ts `calibrate`: the offset, the render's less the guess's), which here is the value to tenths.
   * 55's render draws it at 55: no correction. 55.04's draws it at 55.0: -0.04, so the first sample at rest solves
   * 55.08, whose render draws it at 55.1: +0.02; then 55.02 (-0.02), 55.06 (+0.04), 55 (0), 55.04 (-0.04), and round
   * again, each 0.02 px or more from the numbers the vary has, past `sameNumbers`' ten-thousandth: a render asked at
   * each of the ten samples at rest, 55.08, 55.02, 55.06, 55, 55.04 twice over, where drag-semantics §7 asks for none.
   * The free layout's pin cycled so at rest past its reach (`../laws/drag-feel.ts`), each landing fading in, so
   * `follow` found its preview off the render of the state shown. A correction under a tenth of a px is within the
   * render's rounding, and corrects nothing (land.ts `ROUNDING`): 55.04's landing leaves the guess as 55's left it, so
   * the samples at rest solve 55.04 again, and nothing new is asked (REST_CYCLE: m2-drag, M2; M5).
   */
  it.effect("ten samples at rest ask for no render, the knob drawn to tenths (REST_CYCLE: m2-drag, M2)", () =>
    Effect.map(askedAtRest, (asked) => expect(asked).toEqual([])))

  /** The values the slider's continuous drag asks renders of, the pointer moving a px a sample from 55.04 to 60.04. */
  const askedMoving = Effect.gen(function*() {
    const asked: Array<number> = []
    const target = slider({
      spec: (state) => continuous(state),
      render: (state) =>
        Effect.sync(() => {
          asked.push(state.value)
          return sceneAt(tenths(state.value))
        })
    })
    const s = yield* Drag.start(target, pressAt(50))
    for (let k = 0; k <= 5; k++) yield* moveTo(s, 55.04 + k, 50, k + 1)
    return Array.map(asked, (value) => Number.round(value, 2))
  })

  /**
   * Pressed on the knob at 50 and moved to 55.04, then a px a sample to 60.04, each landing before the next. The start's
   * numbers, 50, are asked first, to calibrate the guess (drawn at 50.0: no correction). Drawn to tenths, each landing
   * corrects the guess by its rounding (land.ts `calibrate`), and the next solve answers it: 55.04 drawn at 55.0
   * (-0.04), so 56.04 solves 56.08, drawn at 56.1 (+0.02); 57.04 solves 57.02 (-0.02), 58.04 solves 58.06 (+0.04),
   * 59.04 solves 59 (0), 60.04 solves 60.04: asked 50, 55.04, 56.08, 57.02, 58.06, 59, 60.04, the knob drawn against
   * the pointer by the rounding of the render before. A landing's correction smaller than its render's rounding is
   * none: each solve answers the pointer, 55.04, 56.04, 57.04, 58.04, 59.04, 60.04 (REST_CYCLE in motion: m2-drag, M2).
   */
  it.effect("moving a px a sample, the values asked are the pointer's, the knob drawn to tenths (REST_CYCLE: m2-drag)", () =>
    Effect.map(askedMoving, (asked) => expect(asked).toEqual([50, 55.04, 56.04, 57.04, 58.04, 59.04, 60.04])))
})

describe("FOLD_JUMPS at a switch: a vary a switch shows starts from the numbers nearest the pointer", () => {
  /** The knob's centre on an L-shaped track: from (100, 50) right to the corner (200, 50) at 100, then down. */
  const trackAt = (t: number): Scene.Point => (t <= 100 ? { x: 100 + t, y: 50 } : { x: 200, y: t - 50 })
  /** The slider on the track: the knob a 10 × 10 box centred on `trackAt(value)`. */
  const onTrack = (value: number): Scene.Scene => {
    const at = trackAt(value)
    return {
      ...Scene.empty(300, 200),
      marks: [{ _tag: "Rect", id: KNOB, role: "node", part: KNOB, x: at.x - 5, y: at.y - 5, width: 10, height: 10 }]
    }
  }
  /** The start, held within 50 px of its knob; past that, a vary of the value along the track, 0 to 200. */
  const handed = slider({
    spec: (state) =>
      Drag.whenFar(
        Drag.closest([Drag.state<Slider>(state, { guess: trackAt(state.value) })]),
        Drag.vary<Slider>({
          params: [state.value],
          action: ([value = 0]) => ({ value }),
          guess: ([value = 0]) => trackAt(value),
          constraints: [([value = 0]) => -value, ([value = 0]) => value - 200]
        }),
        { gapIn: 40, gapOut: 50 }
      ),
    render: (state) => Effect.succeed(onTrack(state.value))
  })

  /**
   * Pressed on the knob at 50, (150, 50), and led in 5 px steps, 4 right and 3 down: the start holds the pointer to
   * (190, 80), 50 px from its knob, and at (194, 83) hands it to the vary, whose numbers are the start's, 50. There its
   * miss has two minima: the first leg's at 94, (194, 50), 33 px off, and the second's at 133, (200, 83), 6 px off.
   * Solved from 50, the solve slides along the first leg to 94, the corner between it and the second, and shows it.
   * The numbers a step of the track (8, a vary's default) from 50 puts nearest the pointer are 130, (200, 80), 6.71 px
   * off; solved from there, it shows 133. LID_SHUTS: the left lid handed to its vary shut, the start's numbers, a
   * minimum held by its range's floor 64.79 px from the pointer, where 160.25° lies 15.62 px off.
   */
  it.effect(
    "handed to the vary 55 px from the start's knob, it shows 133, its knob 6 px from the pointer on the second leg, not 94, 33 px off on the first: solved from the numbers nearest the pointer (m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const s = yield* Drag.start(handed, { ...pressAt(50, { at: trackAt(50) }), scene: onTrack(50) })
        for (let k = 1; k <= 10; k++) yield* moveTo(s, 150 + 4 * k, 50 + 3 * k, k)
        const p = yield* moveTo(s, 194, 83, 11)
        expect(Option.map(p.shown, (v) => Number.round(v.value, 2))).toEqual(Option.some(133))
      })
  )

  /**
   * The L, with no constraints of its own, its values below 0 refused by the check (`apply`), as a slice's below
   * its Schema's floor are, and drawn on a third leg, from (150, 50) straight down: value -t at (150, 50 + t). Pressed
   * on the knob at 50, (150, 50), and moved at once to (150, 120): the solve from 50 stays in its minimum, 70 px off, so
   * the switch's first solve scans for the numbers nearest the pointer, 8 at a step each way (solve.ts
   * `nearestNumbers`). Down, 50 less 15 steps is -70, drawn on the pointer, but the check refuses it; up, 50 and 15
   * steps is 170, (200, 120), 50 px off. Scanning only what the check keeps, the solve goes on from 170, stays there,
   * and shows it at once, 20 px nearer than 50. Scanning the refused -70 too, its solve was refused as it is kept to
   * the check (`kept`), and the vary showed 50 still, 70 px off, missing the nearer minimum that the check keeps.
   */
  it.effect("a switch's first solve scans only numbers the check keeps: it shows 170, not 50 where -70 is refused (M5)", () =>
    Effect.gen(function*() {
      const legAt = (t: number): Scene.Point => (t < 0 ? { x: 150, y: 50 - t } : trackAt(t))
      const legs = slider({
        spec: (state) =>
          Drag.vary<Slider>({
            params: [state.value],
            action: ([value = 0]) => ({ value }),
            guess: ([value = 0]) => legAt(value)
          }),
        render: (state) => {
          const at = legAt(state.value)
          return Effect.succeed({
            ...Scene.empty(300, 200),
            marks: [{
              _tag: "Rect",
              id: KNOB,
              role: "node",
              part: KNOB,
              x: at.x - 5,
              y: at.y - 5,
              width: 10,
              height: 10
            }]
          })
        },
        apply: (_, action) => (action.value < 0 ? Option.none() : Option.some(action))
      })
      const s = yield* Drag.start(legs, { ...pressAt(50, { at: trackAt(50) }), scene: onTrack(50) })
      const p = yield* moveTo(s, 150, 120, 1)
      expect(Option.map(p.shown, (v) => Number.round(v.value, 2))).toEqual(Option.some(170))
    }))
})
