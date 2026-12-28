/**
 * Which of its answers a `vary` shows where its point turns back on itself, each case cut down to the slider (`slider.ts`) or to a blend of two scenes: the
 * smallest that shows it, its answer worked by hand. Each was a fault once:
 *
 * - FOLD_JUMPS at a switch (law 3, `small`; Parcel's LID_SHUTS): a vary a switch shows, solved from its start's
 *   numbers, keeps a minimum of its miss far from the pointer where another lies near, and shows it, till a move ends
 *   it and the solve shows the other (`varySolves.test.ts` FOLD_JUMPS). Fixed by m2-drag: a switch's first
 *   solve, half a px or more off the pointer, solves again from the numbers nearest it (solve.ts `nearestNumbers`).
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { KNOB, moveTo, pressAt, type Slider, slider } from "./slider.ts"

describe("FOLD_JUMPS: a vary shows its solve at once where a move ends the minimum of its miss it was in", () => {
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
  /** A vary of the value along the track, 0 to 200, guessed exactly. */
  const track = slider({
    spec: (state) =>
      Drag.vary<Slider>({
        params: [state.value],
        action: ([value = 0]) => ({ value }),
        guess: ([value = 0]) => trackAt(value),
        constraints: [([value = 0]) => -value, ([value = 0]) => value - 200]
      }),
    render: (state) => Effect.succeed(onTrack(state.value))
  })

  /**
   * Pressed on the knob at 50, (150, 50), and led straight down to (150, 120), where the miss has two minima: the
   * first leg's at 50, 70 px off, and the second's at 170, (200, 120), 50 px off. The solve keeps the one it is in, 50.
   * Led right along y = 120 in 1.5 px steps, it follows the first leg's, x − 100, 70 px off, to 99.5 at x = 199.5,
   * where the corner lies 70.002 px off: a minimum 0.002 px deep. At x = 201 the first leg has no point nearer than
   * its corner, 70.007 px off, and down the second leg the miss falls to 1 px at 170: the solve answers 170, shown at
   * once, and the knob the state shown draws jumps from (199.5, 50) to (200, 120), 70.00 px, as the pointer moves
   * 1.5 px. The knob moves a px a unit along the track and the solve a unit a px of the pointer along it, so law 5
   * lets the state shown move it twice that over the pointer's move, and half a px: 3.5 px.
   * Parcel's lids meet it off their reach. The right lid from standing (LID_JUMPS), blend's walk 33.8 px inside the
   * arc its grabbed point takes: at 87.75° the miss is 33.798 px, a minimum 0.013 px deep where the lid's box passes
   * from the free edge's corner to the hinge's at 89°; 1.49 px on it falls from there to 13.36 px at 150.5°, and the
   * solve shows 150.59°. The left lid placed off the middle and leaning (LID_SHUTS), handed to the vary by `whenFar`
   * 64.79 px from its grabbed point: its start, 0°, is a minimum held by the range's floor (64.793 px there, 64.814 at
   * 4°, the lid opening carrying the point right before up), the lid shown shut, the tape whole; 2.35 px on the miss
   * falls from 0° to 15.62 px at 160.25°, and the solve runs to the range's end, 160.43°. A `VarySolver` that cuts
   * LM's answer to 1.5 px of the grabbed point a solve, blend holds on Parcel's flaps; to 3 px, small does.
   * Paced, the numbers shown go from where they are toward the solve's, the knob at most twice the pointer's move along
   * its way a sample, 3 px for 1.5: on the first leg the knob moves 1.5 px a step, as the pointer; from x = 201 the
   * numbers shown go round the corner and down the second leg toward 170, 3 px of the knob's way a step, measured in
   * 32 straight pieces of it: the first, 99.5 to 101.70, cuts the corner, 1.77 px, so the step reaches 102.93, 2.97 px
   * straight from (199.5, 50), then 3.00 px a step. The solve goes on from 170, the minimum it is in.
   */
  it.effect(
    "on an L-shaped track, led 70 px off its first leg and along it in 1.5 px steps, the knob the state shown draws moves at most the 3.5 px law 5 allows a step: past the corner the numbers shown glide toward 170, 3 px of the track a step (m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const s = yield* Drag.start(track, { ...pressAt(50, { at: trackAt(50) }), scene: onTrack(50) })
        let seq = 0
        const shownAt = (x: number, y: number) =>
          Effect.map(moveTo(s, x, y, ++seq), (p) => trackAt(Option.getOrUndefined(p.shown)?.value ?? NaN))
        for (let y = 55; y < 120; y += 5) yield* shownAt(150, y)
        const knobs = [yield* shownAt(150, 120)]
        for (let k = 1; k <= 40; k++) knobs.push(yield* shownAt(150 + 1.5 * k, 120))
        const step = (a: Scene.Point, b: Scene.Point) => Math.hypot(b.x - a.x, b.y - a.y)
        const steps = Array.zipWith(Array.dropRight(knobs, 1), Array.drop(knobs, 1), step)
        const most = Array.reduce(steps, 0, (m, d) => Number.max(m, d))
        expect(most).toBeLessThanOrEqual(3.5)
      })
  )

  /**
   * Led as above to x = 201, the numbers shown are on their way round the corner, at 102.93, toward 170; there the
   * pointer stops, a sample every 16 ms at (201, 120). At rest the pointer pays by time, as it pays a landing's fade:
   * 64 px over 120 ms, 8.53 px a sample (glide.ts `step`), and law 2 lets the state shown move a mark that much. So the
   * numbers go on along the second leg 8.53 px of the knob's way a sample: 111.46, 119.99, 128.53, 137.06, 145.59,
   * 154.13, 162.66, and at the eighth sample 170, the knob at (200, 120), a px from the pointer. Paced by the pointer's
   * travel alone, twice none at rest, they stay at 102.93 till the pointer moves: stopped past a fold, the vary shows
   * numbers its solve has left, the knob 67.07 px off the pointer, and dropped there it drops them (m2-drag, M2).
   */
  it.effect(
    "stopped past the corner, the numbers shown go on to 170 by time, 8.53 px of the knob's way a 16 ms sample: they do not stay where the pointer stopped them (m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const s = yield* Drag.start(track, { ...pressAt(50, { at: trackAt(50) }), scene: onTrack(50) })
        let seq = 0
        const shownAt = (x: number, y: number) =>
          Effect.map(moveTo(s, x, y, ++seq), (p) => Number.round(Option.getOrUndefined(p.shown)?.value ?? NaN, 2))
        for (let y = 55; y <= 120; y += 5) yield* shownAt(150, y)
        for (let k = 1; k < 34; k++) yield* shownAt(150 + 1.5 * k, 120)
        const shown = [yield* shownAt(201, 120)]
        for (let k = 1; k <= 8; k++) shown.push(yield* shownAt(201, 120))
        expect(shown).toEqual([102.93, 111.46, 119.99, 128.53, 137.06, 145.59, 154.13, 162.66, 170])
      })
  )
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
