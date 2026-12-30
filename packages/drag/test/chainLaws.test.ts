/**
 * The feel laws on a drag that goes on from each place (`Drag.withChaining`): near the desk or the sill it is there,
 * and starts anew; far from both it follows the hand, or blends. What it shows then is drawn from the start it went on
 * from, which a law finds by the target's keys.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as DragTesting from "@effect-diagram/drag/DragTesting"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { CASES, free, mixed, PLACES, PLAIN, saidOf } from "./lawful.ts"
import { CARD, drawn, nearest, type Place } from "./places.ts"

const KINDS: ReadonlyArray<{ readonly name: string; readonly between: (from: Place) => Drag.Spec<Place> }> = [
  { name: "follows the hand", between: free },
  { name: "blends", between: () => Drag.between(PLACES, { join: (_, weighted) => mixed(weighted) }) }
]

const verdict = (
  between: (from: Place) => Drag.Spec<Place>,
  law: DragTesting.Law,
  keyOf?: (place: Place) => string
) =>
  Effect.map(
    DragTesting.feel(
      Drag.target<Place>({
        render: drawn,
        keyOf,
        specAt: (from, _, part) =>
          part === CARD
            ? Drag.withChaining(Drag.whenFar(nearest(Array.drop(PLAIN, 1)), between(from), {}))
            : Drag.closest([])
      }),
      CASES,
      { laws: [law], zoomLevels: [1] }
    ),
    ([result]) => result ?? { law, ok: false, checked: -1, message: "no verdict" }
  )

describe("a drag that goes on from each place", () => {
  for (const { between, name } of KINDS) {
    it.effect.each(["blend", "follow", "small"] as const)(
      `keeps %s where it ${name} between them`,
      (law) =>
        Effect.gen(function*() {
          const result = yield* verdict(between, law, (place) => place.at)
          expect(result).toMatchObject({ ok: true })
          expect(result.checked).toBeGreaterThan(50)
        })
    )

    it.effect(`fails blend without keys to find its starts by, where it ${name}`, () =>
      Effect.gen(function*() {
        const said = saidOf(yield* verdict(between, "blend")) ?? ""
        const found = /^(\d+) of (\d+) frames show a state that cannot be drawn from its epoch's start \((.*)\)$/.exec(
          said
        )
        expect(found?.[3]).toBe("epoch 1: its start is not known: the target keys no state")
        // Those before the first place are drawn from the press.
        expect(Number(found?.[1])).toBeGreaterThan(0)
        expect(Number(found?.[1])).toBeLessThan(Number(found?.[2]))
      }))
  }
})
