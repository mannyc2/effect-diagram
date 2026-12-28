/**
 * The drawings a drag asks for while it lasts: in which order, which it gives up, and how one that lands is shown. A
 * drawing costs nothing here unless a test holds it back.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import type * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
import * as TestClock from "effect/testing/TestClock"
import {
  boxOf,
  CARD,
  drawn,
  HELD,
  HOME,
  LAMP,
  moved,
  nearest,
  type Place,
  placeDown,
  press,
  tray,
  walked
} from "./places.ts"

const DESK = placeDown("desk", 100)

describe("the order of the drawings", () => {
  const places: ReadonlyArray<Place> = [
    HOME,
    placeDown("far", 200),
    { at: "across", x: HOME.x + 70, y: HOME.y },
    placeDown("near", 40),
    { at: "below", x: HOME.x, y: HOME.y + 90 }
  ]
  const order = (options?: Partial<Drag.StartOptions<Place>>, to?: Scene.Point) =>
    Effect.scoped(Effect.gen(function*() {
      const asked: Array<string> = []
      const gate = yield* Deferred.make<void>()
      const target = tray(() => nearest(places), {
        render: (place) =>
          Effect.suspend(() => {
            asked.push(place.at)
            return Effect.as(asked.length === 1 ? Deferred.await(gate) : Effect.void, drawn(place))
          })
      })
      const s = yield* Drag.start(target, { ...press(), ...options })
      yield* Effect.yieldNow
      if (to !== undefined) yield* s.move(Drag.sample(to, 1, 16))
      yield* Effect.repeat(Effect.yieldNow, { times: 5 })
      yield* Deferred.succeed(gate, undefined)
      yield* s.awaitSettled
      return asked
    }))

  it.effect("nearest the pointer first, the start never: it is drawn already", () =>
    Effect.map(order(), (asked) => expect(asked).toEqual(["near", "across", "below", "far"])))

  it.effect("the state shown first, and then the nearest to where the pointer has gone", () =>
    Effect.map(
      order({}, { x: HELD.x + 5, y: HELD.y + 88 }),
      (asked) => expect(asked).toEqual(["near", "below", "across", "far"])
    ))
})

describe("a drawing under way", () => {
  /** What becomes of the desk's drawing, which never ends of itself. */
  const fate = (act: (s: Drag.Session<Place>) => Effect.Effect<unknown>) =>
    Effect.gen(function*() {
      const told: Array<string> = []
      const target = tray(() => nearest([HOME, DESK]), {
        render: () =>
          Effect.onInterrupt(Effect.andThen(Effect.sync(() => told.push("begun")), Effect.never), () =>
            Effect.sync(() => told.push("given up")))
      })
      const s = yield* Drag.start(target, press())
      yield* Effect.repeat(Effect.yieldNow, { times: 5 })
      expect(told).toEqual(["begun"])
      yield* act(s)
      yield* Effect.repeat(Effect.yieldNow, { times: 5 })
      return told
    })

  it.effect("is given up when the drag ends, and begun anew after an edit from elsewhere", () =>
    Effect.gen(function*() {
      expect(yield* fate((s) => s.drop)).toEqual(["begun", "given up"])
      expect(yield* fate((s) => s.cancel)).toEqual(["begun", "given up"])
      expect(Array.sort(yield* fate((s) => s.rebase(HOME, drawn(HOME))), Order.String)).toEqual([
        "begun",
        "begun",
        "given up"
      ])
    }))
})

describe("a drawing that follows the pointer, as it lands", () => {
  /** The card at two numbers, the lamp where `lampAt` says for the first. */
  const lamps = (lampAt: (x: number) => number, way: ReadonlyArray<number>) =>
    Effect.scoped(Effect.gen(function*() {
      const free = Drag.vary<Place>({
        params: [HOME.x, HOME.y],
        action: ([x = 0, y = 0]) => ({ at: "free", x, y, lamp: { x: lampAt(x), y: 20 } }),
        guess: ([x = 0, y = 0]) => ({ x: x + 6, y: y + 10 })
      })
      const s = yield* Drag.start(tray(() => free), { ...press(), scene: drawn({ ...HOME, lamp: { x: 300, y: 20 } }) })
      yield* s.awaitSettled
      const all = yield* walked(s, Array.map(way, (x) => ({ x: HELD.x + x, y: HELD.y })))
      return Array.map(all, (p) => Number.round(boxOf(p.scene, LAMP)?.x ?? NaN, 3))
    }))

  it.effect("shows a part that goes up to twice as far as the pointer at once, and fades one in that goes further", () =>
    Effect.gen(function*() {
      const lever = (rate: number) => lamps((x) => 300 + rate * (x - HOME.x), [5, 15, 35])
      expect(yield* lever(2)).toEqual([310, 330, 370])
      expect((yield* lever(2.2))[0]).toBe(300)
    }))

  it.effect("fades in one that jumps, an eighth of the way for every 8 px the pointer goes on", () =>
    Effect.map(
      lamps((x) => x < HOME.x + 18 ? 300 : 380, [10, 20, 28, 36]),
      (all) => expect(all).toEqual([300, 300, 310, 320])
    ))
})

describe("a colour that turns as a drawing lands", () => {
  /** How far the lamp, 80 px off from the 18th px on, has come 8 px later, its colour turning from `was` to `now`. */
  const come = (was: string, now: string) =>
    Effect.scoped(Effect.gen(function*() {
      const lit = (x: number): Scene.Scene => {
        const on = x >= HOME.x + 18
        const scene = drawn({ ...HOME, x, lamp: { x: on ? 380 : 300, y: 20 } })
        return {
          ...scene,
          marks: Array.map(scene.marks, (m) => m.id === LAMP ? { ...m, paint: { fill: on ? now : was } } : m)
        }
      }
      const s = yield* Drag.start(
        Drag.target<number>({
          render: lit,
          specAt: () =>
            Drag.vary<number>({
              params: [HOME.x],
              action: ([x = 0]) => x,
              guess: ([x = 0]) => ({ x: x + 6, y: HELD.y })
            })
        }),
        { state: HOME.x, scene: lit(HOME.x), part: CARD, pointer: Drag.sample(HELD, 0, 0) }
      )
      yield* s.awaitSettled
      const all = yield* walked(s, Array.map([10, 20, 28], (x) => ({ x: HELD.x + x, y: HELD.y })))
      return Array.map(all, (p) => Number.round((boxOf(p.scene, LAMP)?.x ?? NaN) - 300, 2))
    }))

  it.effect("takes longer the faster one sees it lighten: a whole fade by how steep the toe is where it ends", () =>
    Effect.gen(function*() {
      // The toe is 1.165 steep at white: 80 / 8 / 1.165 px. At an OKLab lightness of 0.9 it is 1.1635, which over 0.9
      // of the way is 1.047.
      expect(yield* come("#000000", "#ffffff")).toEqual([0, 0, 8.58])
      expect(yield* come("#ffffff", "#000000")).toEqual([0, 0, 8.58])
      expect(yield* come("#000000", "oklab(0.9 0 0)")).toEqual([0, 0, 9.55])
    }))

  it.effect("takes a whole fade and no more where it only comes in, or turns less", () =>
    Effect.gen(function*() {
      expect(yield* come("rgba(255, 255, 255, 0)", "#ffffff")).toEqual([0, 0, 10])
      expect(yield* come("#404040", "#808080")).toEqual([0, 0, 10])
    }))
})

describe("an edit's 150 ms", () => {
  it.effect("run on by the clock while no sample comes, whenever the drag began", () =>
    Effect.gen(function*() {
      yield* TestClock.adjust(5000)
      const s = yield* Drag.start(tray((state) => nearest([state, DESK])), press())
      yield* s.awaitSettled
      yield* TestClock.adjust(320)
      const edited: Place = { ...HOME, lamp: { x: 375, y: 95 } }
      yield* s.rebase(edited, drawn(edited))
      const seen: Array<number | undefined> = []
      for (const ms of [48, 32, 80]) {
        yield* TestClock.adjust(ms)
        seen.push(boxOf((yield* s.latest).scene, LAMP)?.y)
      }
      // 48 and 80 of 150 ms along the 75 px, then there.
      expect(seen).toEqual([44, 60, 95])
      expect(boxOf((yield* moved(s, HELD)).scene, LAMP)).toMatchObject({ x: 375, y: 95 })
    }))
})
