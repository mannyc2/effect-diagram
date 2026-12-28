/**
 * A stage moves its hover with its camera as a board does (spec 04 §3.3, `../ui/wheelHover.test.ts`): once a wheel or
 * a pinch has panned or zoomed the stage under a still pointer, the stage's hover is the part now under the pointer's
 * last point, a wheel's point being the pointer's (`./hoverFollows.test.ts`). It stayed on the part the pointer last
 * moved over, as the board's did.
 *
 * Worked by hand on the slider's stage (`./kit.ts`: a 10 x 10 knob centred at (50, 50) on a 300 x 100 track), given
 * `wheelBehavior` "pan": its camera's point is the scene point at the view's (0, 0), at zoom 1 a view px is the scene's
 * own, a wheel with no key moves the point by its deltas over the zoom, and a pinch zooms about its point. The pointer
 * moves onto the knob's middle, (50, 50): `Hover`. A wheel 100 px across there pans the camera to (100, 0): (50, 50)
 * shows the scene's (150, 50), on the track, no part: `Idle`. 100 px back: `Hover` again. A pinch of 2 about (150, 50)
 * takes the camera to (75, 25), zoom 2: the pointer, still at (50, 50), now shows (100, 50), off the knob: `Idle`.
 *
 * Also run on a planted change, which it must reject: each wheel's and pinch's point lost, at the view's origin. Shown
 * failing on the stage before, and on mutants planted in `stage.ts` for the check (not kept): a camera change that
 * moves no hover; the hover read through the camera before it moved.
 */
import type * as Stage from "@effect-diagram/board/Stage"
import { describe, expect, it } from "@effect/vitest"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { move, rejects, rewriting, stageOf, wheel } from "../stage/kit.ts"

/** The inputs' guards. */
const { $is: isInput } = /*#__PURE__*/ Data.taggedEnum<Stage.Input>()
const isWheel = /*#__PURE__*/ isInput("Wheel")
const isPinch = /*#__PURE__*/ isInput("Pinch")

type Slider = { readonly value: number }

const KNOB = { _tag: "Hover", part: "knob" }
const IDLE = { _tag: "Idle" }

/** The pointer onto the knob, then the camera moved under it: the stage's interaction after each input. */
const follows = (stage: Stage.Stage<Slider>) =>
  Effect.gen(function*() {
    const shown = () => SubscriptionRef.get(stage.interaction)
    yield* stage.input(move(50, 0))
    expect(yield* shown()).toEqual(KNOB)
    yield* stage.input(wheel({ x: 50, y: 50 }, 0, 100))
    expect(yield* shown()).toEqual(IDLE)
    yield* stage.input(wheel({ x: 50, y: 50 }, 0, -100))
    expect(yield* shown()).toEqual(KNOB)
    yield* stage.input({ _tag: "Pinch", at: { x: 150, y: 50 }, scale: 2 })
    expect(yield* shown()).toEqual(IDLE)
    const c = yield* SubscriptionRef.get(stage.camera)
    expect([c.x, c.y, c.zoom]).toEqual([75, 25, 2])
  })

describe("Stage: a wheel or a pinch moves the hover with the camera", () => {
  it.effect("the hover is the part now under the input's point", () =>
    Effect.gen(function*() {
      yield* follows(yield* stageOf({ camera: { wheelBehavior: "pan" } }))
      // Mutant: each wheel's and pinch's point is lost, at the view's origin.
      const stage = yield* stageOf({ camera: { wheelBehavior: "pan" } })
      yield* rejects(
        follows(
          rewriting(stage, (i) => (isWheel(i) || isPinch(i) ? [{ ...i, at: { x: 0, y: 0 } }] : [i]))
        )
      )
    }))
})
