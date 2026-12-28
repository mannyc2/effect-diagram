/**
 * A blend of places (`Drag.between`): how much of each is drawn for where the pointer is, and what a drop makes of it.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import {
  at,
  boxOf,
  cardOf,
  down,
  drawn,
  held,
  HOME,
  LAMP,
  moved,
  type Place,
  placeDown,
  press,
  tray,
  walked
} from "./places.ts"

const DESK = placeDown("desk", 100)
const card = (x: number, y: number, width = 30, height = 14): Scene.Box => ({ x, y, width, height })

describe("a blend of places (`between`)", () => {
  const lamps = [{ x: 300, y: 20 }, { x: 340, y: 60 }, { x: 320, y: 180 }] as const
  const home: Place = { ...HOME, lamp: lamps[0] }
  const desk: Place = { ...DESK, lamp: lamps[1] }
  const sill: Place = { at: "sill", x: 60, y: 190, lamp: lamps[2] }
  const all = [at(home), at(desk), at(sill)]
  /** The point with these shares of the three places, held at (106, 50), (186, 110) and (66, 200). */
  const mixed = ([a, b, c]: readonly [number, number, number]) => ({
    x: a * 106 + b * 186 + c * 66,
    y: a * 50 + b * 110 + c * 200
  })
  /** Enough of a way for every place to have come in. */
  const way = Array.map([[0.9, 0.05, 0.05], [0.4, 0.4, 0.2], [0.2, 0.4, 0.4], [0.3, 0.3, 0.4]] as const, mixed)
  const blended = (spec: Drag.Spec<Place>, shares: readonly [number, number, number]) =>
    Effect.gen(function*() {
      const s = yield* held(spec, { ...press(home) })
      yield* walked(s, way)
      return yield* moved(s, mixed(shares), way.length + 1)
    })

  it.effect("weighs each by how near the pointer is, exactly inside their triangle, and lands the heaviest", () =>
    Effect.gen(function*() {
      const p = yield* blended(Drag.between(all), [0.2, 0.5, 0.3])
      // Across 0.2 · 100 + 0.5 · 180 + 0.3 · 60, down 0.2 · 40 + 0.5 · 100 + 0.3 · 190; the lamp likewise.
      expect([cardOf(p), boxOf(p.scene, LAMP)]).toEqual([card(128, 115), card(326, 88, 8, 20)])
      expect([p.continuous, Option.map(p.choice, (c) => c.at)]).toEqual([true, Option.some("desk")])
    }))

  it.effect("lands nothing where the start is the heaviest", () =>
    Effect.gen(function*() {
      const p = yield* blended(Drag.between(all), [0.5, 0.3, 0.2])
      expect([cardOf(p), p.choice, p.label]).toEqual([card(116, 88), Option.none(), ""])
    }))

  it.effect("leaves out a place that can't be drawn", () =>
    Effect.gen(function*() {
      const target = tray(() => Drag.between(all), {
        render: (place) => place.at === "sill" ? Effect.fail("no room") : Effect.succeed(drawn(place))
      })
      const s = yield* Drag.start(target, press(home))
      yield* s.awaitSettled
      yield* walked(s, way)
      // Halfway from home to the desk and 20 px off that line, toward the sill.
      const half = down(50)
      const p = yield* moved(s, { x: half.x - 12, y: half.y + 16 }, way.length + 1)
      expect([cardOf(p), boxOf(p.scene, LAMP)]).toEqual([card(140, 70), card(320, 40, 8, 20)])
    }))

  it.effect("goes no further than the last of two", () =>
    Effect.gen(function*() {
      const s = yield* held(Drag.between([at(home), at(desk)]), press(home))
      const all = yield* walked(s, Array.map([40, 80, 100, 75, 130], (far) => down(far)))
      expect(Array.map([all[3], all[4]], (p) => p === undefined ? [] : [cardOf(p), boxOf(p.scene, LAMP)])).toEqual([
        [card(160, 85), card(330, 50, 8, 20)],
        [card(180, 100), card(340, 60, 8, 20)]
      ])
    }))

  it.effect("hands a join the start and each place with its share, and draws and lands what it makes", () =>
    Effect.gen(function*() {
      const told: Array<readonly [string, ReadonlyArray<readonly [string, number]>]> = []
      const p = yield* blended(
        Drag.between(all, {
          join: (from, weighted) => {
            told.push([from.at, Array.map(weighted, ([place, share]) => [place.at, share] as const)])
            const [x, y] = Array.reduce(weighted, [0, 0], ([x, y], [place, w]) => [x + w * place.x, y + w * place.y])
            return { at: "joined", x: Math.round(x), y: Math.round(y), lamp: { x: 7, y: 9 } }
          }
        }),
        [0.2, 0.5, 0.3]
      )
      expect(told[told.length - 1]).toEqual(["home", [["home", 0.2], ["desk", 0.5], ["sill", 0.3]]])
      expect(Option.getOrUndefined(p.choice)).toMatchObject({ at: "joined", x: 128, y: 115 })
    }))

  it.effect("hands a join the numbers of a `vary` among them, which are always at the pointer", () =>
    Effect.gen(function*() {
      const told: Array<ReadonlyArray<readonly [string, number, number, number]>> = []
      const free = Drag.vary<Place>({
        params: [HOME.x, HOME.y],
        action: ([x = 0, y = 0]) => ({ at: "free", x: Math.round(x), y: Math.round(y) }),
        guess: ([x = 0, y = 0]) => ({ x: x + 6, y: y + 10 })
      })
      const spec = Drag.between([at(desk), free], {
        join: (_, weighted) => {
          told.push(Array.map(weighted, ([place, share]) => [place.at, place.x, place.y, share] as const))
          return { at: "joined", x: 7, y: 9 }
        }
      })
      const s = yield* held(spec)
      yield* walked(s, [{ x: 120, y: 80 }, { x: 140, y: 120 }, { x: 156, y: 150 }])
      expect(told[told.length - 1]).toEqual([["free", 150, 140, 1]])
      expect(Option.map(yield* s.drop, (d) => d.at)).toEqual(Option.some("joined"))
    }))

  it.effect("weighs by distance where a part is among them, by its square unless told otherwise", () =>
    Effect.gen(function*() {
      // The shelf's card is drawn at (180, 100), 100 px down the slope: 25 px down, it is three times as far as home.
      const shelf = { x: 170, y: 95, width: 90, height: 30 }
      const start: Place = { ...home, shelf }
      const on: Place = { ...desk, shelf }
      const share = (sharpness: number | undefined) =>
        Effect.scoped(Effect.gen(function*() {
          const spec = Drag.between([at(start), Drag.dropTarget<Place>("shelf", on)], { sharpness })
          const s = yield* held(spec, press(start))
          const all = yield* walked(s, Array.map([60, 5, 60, 5, 60, 25], (far) => down(far)))
          const p = all[all.length - 1]
          return p === undefined ? undefined : cardOf(p)
        }))
      // One part in ten of the way, and one in four.
      expect(yield* share(undefined)).toEqual(card(108, 46))
      expect(yield* share(1)).toEqual(card(120, 55))
    }))
})
