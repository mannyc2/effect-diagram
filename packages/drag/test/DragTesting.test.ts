/**
 * `DragTesting.feel` itself: which laws it reports and in what order, over which cases, parts and zooms, and that the
 * drags the library gives keep every law that reaches them. What each law refuses is in `placeLaws.test.ts` and
 * `pictureLaws.test.ts`.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as DragTesting from "@effect-diagram/drag/DragTesting"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Struct from "effect/Struct"
import { ALL, cardBy, CASES, chosen, DESK, free, mixed, PLACES, shifted, SILL } from "./lawful.ts"
import { at, drawn, HOME, nearest, type Place } from "./places.ts"

const LAWS: ReadonlyArray<DragTesting.Law> = [
  "reach",
  "still",
  "small",
  "follow",
  "blend",
  "order",
  "escape",
  "fresh",
  "flick",
  "nestedReflow",
  "jitter",
  "zoomInvariance",
  "rateInvariance",
  "handoff",
  "chainRoundTrip",
  "rebase",
  "betweenExactAtVertices",
  "betweenFarField"
]

const unchecked = (law: DragTesting.Law): DragTesting.Result => ({
  law,
  ok: false,
  checked: 0,
  message: `${law} checked nothing: no case reached it`
})

const between = () => cardBy(() => Drag.between(PLACES))

describe("the suite", () => {
  it.effect("reports every law once, in order, and those asked for in the order asked", () =>
    Effect.gen(function*() {
      const none = yield* DragTesting.feel(between(), [])
      expect(none).toEqual(Array.map(LAWS, unchecked))
      const two = yield* DragTesting.feel(between(), [], { laws: ["order", "reach"] })
      expect(two).toEqual([unchecked("order"), unchecked("reach")])
    }))

  it.effect("runs at zoom 0.5, 1 and 2 unless told, a check for each place at each", () =>
    Effect.gen(function*() {
      const laws = ["betweenExactAtVertices"] as const
      const all = yield* DragTesting.feel(between(), CASES, { laws })
      expect(all).toEqual([{ law: "betweenExactAtVertices", ok: true, checked: 9 }])
      // A twentieth of a px on the screen is let be: 0.02 is under it at every zoom, 0.03 over it at 2.
      const off = (by: number) => cardBy(() => Drag.during(Drag.between(PLACES), shifted(by)))
      expect(yield* DragTesting.feel(off(0.02), CASES, { laws })).toMatchObject([{ ok: true, checked: 9 }])
      expect(yield* DragTesting.feel(off(0.03), CASES, { laws })).toMatchObject([
        { ok: false, checked: 6, counterexample: { zoom: 2 } }
      ])
      const two = yield* DragTesting.feel(between(), [...CASES, ...CASES], { laws, zoomLevels: [1.5] })
      expect(two).toEqual([{ law: "betweenExactAtVertices", ok: true, checked: 6 }])
    }))

  it.effect("stops at the first failure, and says which case, part and zoom it was, as data too", () =>
    Effect.gen(function*() {
      // From the desk alone the lamp is shown a px off.
      const target = cardBy((from) => {
        const spec = Drag.between(PLACES)
        return from.at === "desk" ? Drag.during(spec, shifted(1)) : spec
      })
      const cases = [...CASES, { state: DESK, scene: drawn(DESK) }, { state: SILL, scene: drawn(SILL) }]
      const [result] = yield* DragTesting.feel(target, cases, {
        laws: ["betweenExactAtVertices"],
        zoomLevels: [2, 3]
      })
      expect(result).toMatchObject({
        ok: false,
        // Three places at each zoom of the first case.
        checked: 6,
        message: "betweenExactAtVertices fails on case 1, part card, zoom 2, seed 1: " +
          "at a listed state's anchor, mark lamp is 2.000 px off its render",
        counterexample: { case: 1, part: "card", zoom: 2, seed: 1 }
      })
    }))

  it.effect("drags every part that has a drag, by name, and leaves the others", () =>
    Effect.gen(function*() {
      const laws = ["escape"] as const
      const two = cardBy(() => nearest(ALL), { lamp: nearest(ALL) })
      // A cancel and a closed scope, of each part.
      const [alone] = yield* DragTesting.feel(cardBy(() => nearest(ALL)), CASES, { laws, zoomLevels: [1] })
      const [both] = yield* DragTesting.feel(two, CASES, { laws, zoomLevels: [1] })
      expect([alone?.checked, both?.checked]).toEqual([2, 4])
      const none = yield* DragTesting.feel(cardBy(() => Drag.closest([])), CASES, { laws })
      expect(none).toEqual([unchecked("escape")])
    }))

  it.effect("says the same again, to the last number", () =>
    Effect.gen(function*() {
      const target = () => cardBy(() => Drag.during(Drag.between(PLACES), shifted(1)))
      const options = { laws: ["still", "order", "flick", "betweenFarField"], zoomLevels: [2] } as const
      expect(yield* DragTesting.feel(target(), CASES, options)).toEqual(
        yield* DragTesting.feel(target(), CASES, options)
      )
    }))

  it.effect("leaves out a place that can't be drawn, and says so where none can", () =>
    Effect.gen(function*() {
      const laws = ["chainRoundTrip"] as const
      const without = (lost: (place: Place) => boolean) =>
        cardBy(() => nearest(ALL), { render: (p) => lost(p) ? Effect.die("no room") : Effect.succeed(drawn(p)) })
      const some = yield* DragTesting.feel(without((p) => p.at === "sill"), CASES, { laws, zoomLevels: [1] })
      expect(some).toEqual([{ law: "chainRoundTrip", ok: true, checked: 2 }])
      expect(yield* DragTesting.feel(without(() => true), CASES, { laws })).toEqual([unchecked("chainRoundTrip")])
    }))
})

describe("the library's own drags keep every law that reaches them", () => {
  /** The laws that read a state that follows the pointer. */
  const FOLLOWING: ReadonlyArray<DragTesting.Law> = ["follow", "blend", "betweenExactAtVertices", "betweenFarField"]
  /** The laws that turn on which place is shown and when. */
  const PLACED: ReadonlyArray<DragTesting.Law> = ["reach", "still", "small", "order", "handoff", "chainRoundTrip"]
  const joined = Drag.between(PLACES, { join: (_, weighted) => mixed(weighted) })
  const drags: ReadonlyArray<{
    readonly name: string
    readonly target: Drag.Target<Place>
    readonly unreached: ReadonlyArray<DragTesting.Law>
    /** The laws it is run under, where another drag stands for it under the rest. */
    readonly laws?: ReadonlyArray<DragTesting.Law>
  }> = [
    { name: "the nearest place", target: cardBy(() => nearest(ALL)), unreached: FOLLOWING },
    {
      name: "a floating card",
      target: cardBy(() => Drag.withFloating(nearest(ALL))),
      unreached: [],
      laws: ["still", "handoff", "chainRoundTrip", "rebase"]
    },
    {
      name: "home when far from the others",
      target: cardBy(() => Drag.whenFar(nearest([DESK, SILL]), at(HOME), {})),
      unreached: [],
      laws: PLACED
    },
    {
      name: "a drop on a part",
      target: cardBy(() => Drag.closest([at(HOME), Drag.dropTarget<Place>("shelf", { ...SILL, at: "shelf" })])),
      unreached: [],
      laws: PLACED
    },
    {
      name: "an operator of one's own: the nearest, held till another is 8 px nearer",
      target: cardBy(() =>
        chosen(({ distancesPx, shown }) => {
          const best = distancesPx.indexOf(Number.ReducerMin.combineAll(distancesPx))
          const now = Option.getOrElse(shown, () => best)
          return (distancesPx[now] ?? 0) - (distancesPx[best] ?? 0) < 8 ? now : best
        })
      ),
      unreached: [],
      laws: PLACED
    },
    { name: "a blend", target: between(), unreached: [] },
    { name: "a blend by its join", target: cardBy(() => joined), unreached: [], laws: [...FOLLOWING, "order"] },
    {
      name: "a smooth blend",
      target: cardBy(() => Drag.between(PLACES, { interpolation: "natural-neighbor" })),
      unreached: [],
      laws: FOLLOWING
    },
    { name: "numbers that follow the hand", target: cardBy(free), unreached: ["betweenFarField"] }
  ]
  it.effect.each(drags)("$name", ({ laws, target, unreached }) =>
    Effect.gen(function*() {
      const results = yield* DragTesting.feel(target, CASES, {
        laws: laws ?? Array.filter(LAWS, (law) => law !== "zoomInvariance"),
        zoomLevels: [1]
      })
      expect(Array.filter(results, (r) => !r.ok)).toEqual(Array.map(unreached, unchecked))
    }))

  it.effect("the nearest place is held as wide on the screen at every zoom, floating or not", () =>
    Effect.gen(function*() {
      for (const spec of [nearest(ALL), Drag.withFloating(nearest(ALL))]) {
        const results = yield* DragTesting.feel(cardBy(() => spec), CASES, { laws: ["zoomInvariance"] })
        // Two neighbours each, home and the desk each other's: a band for each two, at zoom 0.5 and at 2.
        expect(results).toEqual([{ law: "zoomInvariance", ok: true, checked: 4 }])
      }
    }))

  it.effect("`reach` and `order` check every place", () =>
    Effect.gen(function*() {
      const counts = {
        // A drop at each of three places, one after a flick and one that races a move.
        reach: 5,
        // Two ways to land, at each place.
        order: 3
      }
      const laws = Struct.keys(counts)
      const results = yield* DragTesting.feel(between(), CASES, { laws, zoomLevels: [1] })
      expect(Record.fromEntries(Array.map(results, (r) => [r.law, r.checked]))).toEqual(counts)
    }))
})
