/**
 * The bug behind the docs character's SEEN_BY_BOX (`apps/docs/test/posing.test.ts`): a blend's step its members explain
 * by their outlines, faded in. Found on the rig and cut down to the slider (`slider.ts`): the smallest case that shows
 * it, its answer worked by hand from the law it breaks, beside the rest of the rig's (`./diagnosed-rigs.test.ts`). It
 * was `it.fails` till its fix landed; it passes here now, and the `KNOWN` entry that named it is gone.
 *
 * - SEEN_BY_BOX (law 4, `follow`; the docs face's SEEN_BY_BOX): a blend whose members' outlines move faster than their
 *   boxes, as the docs face's mouth does between moods. The engine read the members' moves off their boxes alone
 *   (view.ts `leverageOf`), so a landing their outlines explain faded in, and `follow` read the fade's first frame.
 *   Fixed by m2-drag: the members are read as glides reads the listed renders, by their outlines' points too.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import { boxOf, KNOB, knobAt, moveTo, pressAt, sceneAt, type Slider, slider } from "./slider.ts"

describe("SEEN_BY_BOX: a landing that a blend's members explain by their outlines' points is shown at once", () => {
  /** A straight run from (x0, y0) to (x1, y1): a cubic's three points after its start, its handles on the line. */
  const run = (x0: number, y0: number, x1: number, y1: number): ReadonlyArray<number> => [
    x0 + (x1 - x0) / 3,
    y0 + (y1 - y0) / 3,
    x0 + (2 * (x1 - x0)) / 3,
    y0 + (2 * (y1 - y0)) / 3,
    x1,
    y1
  ]
  /**
   * The slider at `value` with a wave below the track, each run straight: from (150, 80) to a bump at (160, 80 − h),
   * on to one at (180, 80 + h) and back to (190, 80), h = 15 cos(π (value − 100) / 10). Its bumps change sides from
   * 100 to 110, its box 30 px tall at both, and it lies flat at 105.
   */
  const waveAt = (value: number): Scene.Scene => {
    const scene = sceneAt(value)
    const h = 15 * Math.cos((Math.PI * (value - 100)) / 10)
    const points = [
      150,
      80,
      ...run(150, 80, 160, 80 - h),
      ...run(160, 80 - h, 180, 80 + h),
      ...run(180, 80 + h, 190, 80)
    ]
    const wave: Scene.Mark = {
      _tag: "Path",
      id: "wave",
      role: "edge",
      outline: { fillRule: "nonzero", contours: [{ closed: false, points }] }
    }
    return { ...scene, marks: [...scene.marks, wave] }
  }
  const stop = (value: number) => Drag.state<Slider>({ value }, { guess: knobAt(value) })
  const join = (_: Slider, weighted: ReadonlyArray<readonly [Slider, number]>): Slider => ({
    value: Array.reduce(weighted, 0, (v, [s, w]) => v + w * s.value)
  })
  const wave = slider({
    spec: () => Drag.between([stop(100), stop(110)], { join }),
    render: (state) => Effect.succeed(waveAt(state.value))
  })

  /**
   * The two stops' anchors are where they draw the knob, 100 and 110, 10 px apart. Between them the knob's box moves
   * 10 px, 1 px a px, and the wave's not at all: the most a mark's box moves a px is 1. The wave's bumps move 30 px,
   * 3 px a px, which `blend`'s glides reads too (feel/rate.ts: any point of an outline two listed renders draw alike),
   * and view.ts `leverageOf` reads off the stops drawn as glides does (seen.ts `rendersMove`). Pressed on the knob at
   * 100, it goes out to 110 and back four times, each step landed and shown at once (the knob's box 10 px, within
   * 2 × 1 × 10 + 0.5). The 80 px paid fade 110 in whole (a blend's new state fades in over 64 px paid, glide.ts). Then
   * 5 px on to 105, where the two weigh alike: the join's render there draws the knob 5 px on and the wave flat, its
   * box's edges 15 px in. That is past the 2 × 1 × 5 + 0.5 = 10.5 px that boxes explain, and within the
   * 2 × 3 × 5 + 0.5 = 30.5 that the outline's points do: it is shown at once, [105, 0]. Read by the stops' boxes
   * alone, the engine faded it in, and the settled preview was the fade's first frame, 100's: the knob 5 px from the
   * pointer and the wave 30 px tall, [100, 30].
   */
  it.effect(
    "the step from 100 to 105, which the stops' outlines explain and their boxes do not, is shown at once: the knob at 105 and the wave flat (view.ts leverageOf, seen.ts rendersMove; m2-drag, M2)",
    () =>
      Effect.gen(function*() {
        const s = yield* Drag.start(wave, { ...pressAt(100), scene: waveAt(100) })
        for (let seq = 1; seq <= 8; seq++) yield* moveTo(s, seq % 2 === 1 ? 110 : 100, 50, seq)
        const p = yield* moveTo(s, 105, 50, 9)
        const knob = boxOf(p, KNOB)
        const drawn = boxOf(p, "wave")
        expect([Number.round((knob?.x ?? NaN) + 5, 3), Number.round(drawn?.height ?? NaN, 3)]).toEqual([105, 0])
      })
  )
})
