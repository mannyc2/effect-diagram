/**
 * A `vary` pulled past where its constraints let it go, on a puck: a 10 × 10 box drawn at (x, y), dragged by a vary of
 * two numbers. Each solver brings the puck as near the pointer as the constraints let it come, in one solve a sample,
 * whether a constraint is met where the drag starts, is round, or meets another at a corner. Worked by hand.
 *
 * - On a track: from (0, 0), a slide that carries the puck 100 px right a unit and a shear that carries it 100 px down
 *   and 100 px left a unit, never up past the track (the shear at least 0, met at the start). A pointer above the
 *   track pulls the shear against that floor: the shear held there, the slide puts the puck at the pointer's x, so a
 *   pointer resting there asks nothing more.
 * - On a plate: two numbers carrying the puck 100 px right and 100 px down a unit from (100, 100), never past the
 *   plate's rim (u² + v² at most 1), pressed on the rim. A pointer past the rim pulls the puck round it to where the
 *   rim meets the line from the plate's centre to the pointer.
 * - On a lever: two numbers each between −1 and 1, from (0, 0), carrying the puck 100 px right and 100 px down a
 *   unit, and 100 px right and 100.1 px down a unit: nearly alike, so a pointer straight below the press wants the
 *   second far past its ceiling. The nearest the square lets the puck come holds the second at its ceiling and moves
 *   the first off its floor.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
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
          // The first solve starts on the floor (the shear exactly 0): it holds the shear there as well as any after.
          expect(drawn.at(-1)?.x).toBeCloseTo(100 + 10 * k, 3)
          expect(drawn.at(-1)?.y).toBeCloseTo(50, 3)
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

/** A puck dragged by a vary of two numbers from `params`, drawn where `at` puts it, within `constraints`. */
const pucked = (
  params: ReadonlyArray<number>,
  at: (q: ReadonlyArray<number>) => Puck,
  constraints: ReadonlyArray<(q: ReadonlyArray<number>) => number>
) =>
  Drag.target<Puck>({
    render: (state) => Effect.succeed(puckAt(state)),
    specAt: () => Drag.vary<Puck>({ params, action: at, guess: at, constraints })
  })

/** Where the plate's rim comes nearest a point beyond it: on the line from the plate's centre (100, 100) to it. */
const rimToward = (p: Puck): Puck => {
  const d = Math.hypot(p.x - 100, p.y - 100)
  return { x: 100 + (100 * (p.x - 100)) / d, y: 100 + (100 * (p.y - 100)) / d }
}

describe("Drag: a vary pulled past a round constraint, or into a corner", () => {
  for (const [solver, layer] of SOLVERS) {
    it.effect(`${solver}: slides round the plate's rim to the point nearest the pointer`, () =>
      Effect.gen(function*() {
        const rim: Puck = { x: 160, y: 180 }
        const target = pucked([0.6, 0.8], ([u = 0, v = 0]) => ({ x: 100 + 100 * u, y: 100 + 100 * v }), [
          ([u = 0, v = 0]) => u * u + v * v - 1
        ])
        const s = yield* Drag.start(target, {
          state: rim,
          scene: puckAt(rim),
          part: PUCK,
          pointer: sample(160, 0, 180)
        })
        yield* s.awaitSettled
        // Down and right from the press on the rim at (0.6, 0.8) to (300, 300), each sample past the rim: the puck
        // slides round it to where the line from the centre to the pointer meets it, (165.36, 175.68) for (195, 210)
        // (95 and 110 px from the centre, 145.34 px), and at the last (100 + 100/√2, 100 + 100/√2) =
        // (170.71, 170.71), 182.84 px from the pointer: the numbers (1/√2, 1/√2), on the rim.
        for (let k = 1; k <= 4; k++) {
          const pointer = { x: 160 + 35 * k, y: 180 + 30 * k }
          yield* s.move(sample(pointer.x, k, pointer.y))
          yield* s.awaitSettled
          const shown = Option.getOrThrow((yield* s.latest).shown)
          expect(shown.x).toBeCloseTo(rimToward(pointer).x, 1)
          expect(shown.y).toBeCloseTo(rimToward(pointer).y, 1)
        }
        const dropped = Option.getOrThrow(yield* s.drop)
        expect(dropped.x).toBeCloseTo(170.71, 1)
        expect(dropped.y).toBeCloseTo(170.71, 1)
      }).pipe(Effect.provide(layer)))

    it.effect(`${solver}: holds the lever's second number at its ceiling and moves the first off its floor`, () =>
      Effect.gen(function*() {
        const start: Puck = { x: 150, y: 100 }
        const square = [
          ([a = 0]: ReadonlyArray<number>) => a - 1,
          ([a = 0]: ReadonlyArray<number>) => -1 - a,
          ([, b = 0]: ReadonlyArray<number>) => b - 1,
          ([, b = 0]: ReadonlyArray<number>) => -1 - b
        ]
        const target = pucked(
          [0, 0],
          ([a = 0, b = 0]) => ({ x: 150 + 100 * (a + b), y: 100 + 100 * a + 100.1 * b }),
          square
        )
        const s = yield* Drag.start(target, {
          state: start,
          scene: puckAt(start),
          part: PUCK,
          pointer: sample(150, 0, 100)
        })
        yield* s.awaitSettled
        // Straight down from the press to (150, 150), 10 px a sample. Under the pointer the puck would need
        // a + b = 0 and 100a + 100.1b = 50: b = 500, far past its ceiling. With b at 1 and a + b = u, the miss squared
        // is (100u)² + (49.9 − 100u)², least at u = 49.9 / 200 = 0.2495: a = −0.7505, within the square, and the puck
        // at (174.95, 125.05), 35.28 px from the pointer. With b below 1 the least miss is (50 − 0.1b) / √2, more.
        for (let k = 1; k <= 5; k++) {
          yield* s.move(sample(150, k, 100 + 10 * k))
          yield* s.awaitSettled
        }
        const dropped = Option.getOrThrow(yield* s.drop)
        expect(dropped.x).toBeCloseTo(174.95, 1)
        expect(dropped.y).toBeCloseTo(125.05, 1)
      }).pipe(Effect.provide(layer)))
  }
})
