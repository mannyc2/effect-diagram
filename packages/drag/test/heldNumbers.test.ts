/**
 * What a drag asks of its solver: each number's px, given, or read off its guess.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { down, held, HOLD, HOME, type Place, walked } from "./places.ts"
import { solvers } from "./pulls.ts"

describe("a number that moves the point held nowhere", () => {
  /** Two of its numbers place the card, 1 px a unit; the third is where the lamp stands. */
  const sized = (scale?: ReadonlyArray<number>) =>
    Drag.vary<Place>({
      params: [HOME.x, HOME.y, 300],
      scale,
      action: ([x = 0, y = 0, lit = 0]) => ({ at: `${x},${y},${lit}`, x, y, lamp: { x: lit, y: 20 } }),
      guess: ([x = 0, y = 0]) => ({ x: x + HOLD.x, y: y + HOLD.y })
    })
  const way = [down(20), down(60), { x: 60, y: 90 }]
  // Damped least squares never moves it; COBYLA looks half a miss along it, 47 px at the last and longest move.
  const cases = Array.map(solvers, ([solver, layer]) => [solver, layer, solver === "COBYLA" ? 47 : 1e-3] as const)

  it.effect.each(cases)(
    "is left near what it was, and a scale of nothing for it is as good as none: %s",
    ([, layer, most]) =>
      Effect.gen(function*() {
        const drag = (scale?: ReadonlyArray<number>) =>
          Effect.scoped(Effect.gen(function*() {
            const s = yield* held(sized(scale))
            return Array.map(yield* walked(s, way), (p) => Option.getOrThrow(p.choice))
          })).pipe(Effect.provide(layer))
        const free = yield* drag([1, 1])
        expect(yield* drag([1, 1, 0])).toEqual(free)
        expect(yield* drag([1, 1, Number.NaN])).toEqual(free)
        expect(yield* drag([1, 1, 1])).toEqual(free)
        for (const [i, { lamp, x, y }] of free.entries()) {
          expect(x + HOLD.x).toBeCloseTo(way[i]?.x ?? 0, 3)
          expect(y + HOLD.y).toBeCloseTo(way[i]?.y ?? 0, 3)
          expect(Math.abs((lamp?.x ?? 0) - 300)).toBeLessThan(most)
        }
      })
  )
})
