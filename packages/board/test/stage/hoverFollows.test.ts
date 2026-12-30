/**
 * A stage's hover follows the mouse as a board's does (spec 04 §3.3, `../ui/hoverFollows.test.ts`, decided in M2): the
 * stage remembers the last point of a mouse or a pen, a pointer that moves with no press of its own, and a wheel's
 * point, which is the mouse's; every camera change re-hovers there. A touch, which moves only pressed, never hovers.
 * Round 6 had a pinch hover the part under its point and a zoom key hover nothing new.
 *
 * Worked by hand on the slider's stage (`./kit.ts`: a 10 x 10 knob centred at (50, 50) on a 300 x 100 track), given
 * `wheelBehavior` "pan": the camera's point is the scene point at the view's (0, 0), so a view point v shows the
 * scene's point + v / zoom; a pinch zooms about its point, a key about the room's middle, (150, 50); `+` steps the
 * zoom from 1 to 1.5, `-` to 0.75, and `0` back to 1.
 *
 * - No pointer, a pinch of 2 about the knob's middle, (50, 50), which stays under it: no hover.
 * - The pointer at (150, 50), on the track: idle. A pinch of 2 about (50, 50) takes the camera to (25, 25), zoom 2,
 *   and the pointer now shows (100, 50): idle still, though the knob is under the pinch.
 * - The pointer on the knob's middle: the knob. `+` takes the camera to (50, 16.67), zoom 1.5, and the pointer shows
 *   (83.33, 50), off the knob: idle. `0` takes it back to (0, 0), zoom 1: the knob.
 * - No move, a wheel at (30, 50) pans 60 across: the camera at (60, 0), and (30, 50) shows (90, 50): idle. `-` takes
 *   the camera to (60, 0) + (150, 50) (1 - 1 / 0.75) = (10, -16.67), zoom 0.75, and the wheel's point shows
 *   (10, -16.67) + (30, 50) / 0.75 = (50, 50): the knob.
 * - Pointer 2 presses the track, which holds nothing, and moves onto the knob: idle, a pointer that never moved with no
 *   press of its own being no mouse.
 * - The pointer at (150, 50): idle. The keys walk to the knob (ArrowDown): the knob, the hover now the keys', and `+`
 *   leaves it there, the stage keeping no mouse's point till the mouse moves again. It moves to (150, 50), which shows
 *   (50, 16.67) + (150, 50) / 1.5 = (150, 50): idle.
 * - The pointer at (150, 50), then cancelled, as the mouse leaving the view is: a pinch of 0.5 about (250, 50) takes
 *   the camera to (250, 50) (1 - 2) = (-250, -50), zoom 0.5, where (150, 50) shows (-250, -50) + (150, 50) / 0.5 =
 *   (50, 50), the knob: idle all the same, the mouse's point forgotten as it left.
 *
 * Shown failing on the stage before, and on mutants planted for the check (not kept): a camera change that re-hovers
 * nothing (`stage.ts`), the key's and the wheel's; the keys' walk that leaves the mouse's point, the walk's; every
 * pointer's move hovering, or a pressed pointer's move taken for the mouse's (`pointers.ts`), the pressed pointer's; a
 * wheel whose point is not the mouse's, the wheel's; the mouse's cancel that keeps its point, the cancel's.
 */
import type * as Stage from "@effect-diagram/board/Stage"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { cancel, down, key, move, stageOf, wheel } from "../stage/kit.ts"

type Slider = { readonly value: number }

const KNOB = { _tag: "Hover", part: "knob" }
const IDLE = { _tag: "Idle" }

/** The stage's interaction now. */
const shown = (stage: Stage.Stage<Slider>) => SubscriptionRef.get(stage.interaction)

/** The stage's camera now: its point and zoom, each to 1e-9. */
const cameraOf = (stage: Stage.Stage<Slider>) =>
  Effect.map(SubscriptionRef.get(stage.camera), (c) => Array.map([c.x, c.y, c.zoom], (n) => Number.round(n, 9)))

describe("Stage: the hover follows the mouse", () => {
  it.effect("a pinch with no pointer: no hover", () =>
    Effect.gen(function*() {
      const stage = yield* stageOf({ camera: { wheelBehavior: "pan" } })
      yield* stage.input({ _tag: "Pinch", at: { x: 50, y: 50 }, scale: 2 })
      expect(yield* shown(stage)).toEqual(IDLE)
    }))

  it.effect("a pinch under a resting pointer: the part under the pointer, not under the pinch", () =>
    Effect.gen(function*() {
      const stage = yield* stageOf({ camera: { wheelBehavior: "pan" } })
      yield* stage.input(move(150, 0))
      yield* stage.input({ _tag: "Pinch", at: { x: 50, y: 50 }, scale: 2 })
      expect(yield* cameraOf(stage)).toEqual([25, 25, 2])
      expect(yield* shown(stage)).toEqual(IDLE)
    }))

  it.effect("a zoom key under a still pointer: the part now under it", () =>
    Effect.gen(function*() {
      const stage = yield* stageOf({ camera: { wheelBehavior: "pan" } })
      yield* stage.input(move(50, 0))
      expect(yield* shown(stage)).toEqual(KNOB)
      yield* stage.input(key("+"))
      expect(yield* cameraOf(stage)).toEqual([50, 16.666666667, 1.5])
      expect(yield* shown(stage)).toEqual(IDLE)
      yield* stage.input(key("0"))
      expect(yield* cameraOf(stage)).toEqual([0, 0, 1])
      expect(yield* shown(stage)).toEqual(KNOB)
    }))

  it.effect("a wheel's point is the mouse's: a zoom key then re-hovers there", () =>
    Effect.gen(function*() {
      const stage = yield* stageOf({ camera: { wheelBehavior: "pan" } })
      yield* stage.input(wheel({ x: 30, y: 50 }, 0, 60))
      expect(yield* shown(stage)).toEqual(IDLE)
      yield* stage.input(key("-"))
      expect(yield* cameraOf(stage)).toEqual([10, -16.666666667, 0.75])
      expect(yield* shown(stage)).toEqual(KNOB)
    }))

  it.effect("the keys' walk takes the hover from a resting mouse till the mouse moves again", () =>
    Effect.gen(function*() {
      const stage = yield* stageOf({ camera: { wheelBehavior: "pan" } })
      yield* stage.input(move(150, 0))
      yield* stage.input(key("ArrowDown"))
      expect(yield* shown(stage)).toEqual(KNOB)
      yield* stage.input(key("+"))
      expect(yield* shown(stage)).toEqual(KNOB)
      yield* stage.input(move(150, 1))
      expect(yield* shown(stage)).toEqual(IDLE)
    }))

  it.effect("the mouse's cancel forgets its point: a pinch that brings the knob under it hovers nothing", () =>
    Effect.gen(function*() {
      const stage = yield* stageOf({ camera: { wheelBehavior: "pan" } })
      yield* stage.input(move(150, 0))
      yield* stage.input(cancel(150, 1))
      yield* stage.input({ _tag: "Pinch", at: { x: 250, y: 50 }, scale: 0.5 })
      expect(yield* cameraOf(stage)).toEqual([-250, -50, 0.5])
      expect(yield* shown(stage)).toEqual(IDLE)
    }))

  it.effect("a pointer pressed with nothing held, moving onto the knob: no hover", () =>
    Effect.gen(function*() {
      const stage = yield* stageOf({ camera: { wheelBehavior: "pan" } })
      yield* stage.input(down(150, 0, 2))
      yield* stage.input(move(50, 1, 2))
      expect(yield* shown(stage)).toEqual(IDLE)
    }))
})
