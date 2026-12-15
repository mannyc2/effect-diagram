/**
 * A `vary` pulled past where its constraint lets it go, on a puck: a 10 × 10 box drawn at (x, y), dragged by a vary of
 * two numbers from (0, 0), a slide that carries it 100 px right a unit and a shear that carries it 100 px down and
 * 100 px left a unit, never up past the track (the shear at least 0). A pointer above the track pulls the shear
 * against that floor: each solver holds the shear there and slides the puck to the pointer's x in one solve, so a
 * pointer resting there asks nothing more. Worked by hand.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Scene from "effect-diagram/Scene"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { sample } from "./slider.ts"

/** Where the puck's centre is drawn. */
interface Puck {
  readonly x: number
  readonly y: number
}

const PUCK = "puck"

/** The puck drawn: a 10 × 10 box centred on (x, y), on a 300 × 200 plane. */
const puckAt = (state: Puck): Scene.Scene => ({
  ...Scene.empty(300, 200),
  marks: [{ _tag: "Rect", id: PUCK, part: PUCK, role: "node", x: state.x - 5, y: state.y - 5, width: 10, height: 10 }]
})

/** The puck at the slide `a` and the shear `b`: (100 + 100a − 100b, 50 + 100b). */
const placed = ([a = 0, b = 0]: ReadonlyArray<number>): Puck => ({ x: 100 + 100 * a - 100 * b, y: 50 + 100 * b })

const START: Puck = { x: 100, y: 50 }

/** The puck as a drag target, each render counted. */
const counted = () => {
  const drawn: Array<Puck> = []
  const target = Drag.target<Puck>({
    render: (state) =>
      Effect.sync(() => {
        drawn.push(state)
        return puckAt(state)
      }),
    specAt: () => Drag.vary<Puck>({ params: [0, 0], action: placed, guess: placed, constraints: [([, b = 0]) => -b] })
  })
  return { drawn, target }
}

/** Each solver a drag may be given: the default's, and the derivative-free one. */
const SOLVERS = [["Levenberg-Marquardt", Drag.layerLevenbergMarquardt], ["COBYLA", Drag.layerCobyla]] as const

describe("Drag: a vary pulled past its constraint", () => {
  for (const [solver, layer] of SOLVERS) {
    it.effect(`${solver}: draws the nearest it reaches in one solve, and asks no render at rest there`, () =>
      Effect.gen(function*() {
        const { drawn, target } = counted()
        const s = yield* Drag.start(target, { state: START, scene: puckAt(START), part: PUCK, pointer: sample(100, 0) })
        yield* s.awaitSettled
        // Up and right from the press to (150, −50), 20 px up a sample: each sample above the track (y < 50) pulls the
        // shear below 0, so the shear stays 0 and the slide puts the puck at the pointer's x on the track: (110, 50),
        // (120, 50), …, (150, 50), 100 px below the pointer at the last, as near as the puck comes to it.
        for (let k = 1; k <= 5; k++) {
          yield* s.move(sample(100 + 10 * k, k, 50 - 20 * k))
          yield* s.awaitSettled
        }
        const moved = drawn.length
        // Resting there, each sample where the last one was finds the numbers it has: no render is asked.
        for (let k = 6; k <= 13; k++) {
          yield* s.move(sample(150, k, -50))
          yield* s.awaitSettled
        }
        expect(drawn.slice(moved)).toEqual([])
        // The drop lands the puck at (150, 50); the shear is held to its floor within the constraint's tolerance
        // (1e-6), so the puck sits at most 1e-4 px above it.
        const dropped = Option.getOrThrow(yield* s.drop)
        expect(dropped.x).toBeCloseTo(150, 6)
        expect(dropped.y).toBeCloseTo(50, 3)
      }).pipe(Effect.provide(layer)))
  }
})
