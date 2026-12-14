/**
 * Where a drag reads the pointer (drag-semantics.md 7), on the slider (`slider.ts`): `Session.towards`, the keyboard's
 * next point, is the nearest state within 45° of the direction, in screen px, or none, and a `vary` nudged by its step;
 * and a path in screen px changes state at the same pointer positions at zoom 1 and at zoom 2 (the slider drawn half
 * as large), every feel distance being screen px over the zoom. The camera is read with the viewport at the screen's
 * origin: a camera's (x, y) is the scene point at screen (0, 0), so `Camera.make({ zoom: 2 })` shows scene (25, 25) at
 * screen (50, 50).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Camera from "effect-diagram/Camera"
import * as Drag from "effect-diagram/Drag"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { continuous, pressAt, sample, slider, STOPS, stops } from "./slider.ts"

const point = (x: number, y = 50) => ({ x, y })
const RIGHT = point(1, 0)
const LEFT = point(-1, 0)
const DOWN = point(0, 1)

describe("Drag session: the keyboard", () => {
  it.effect("goes to the nearest state within 45° of the direction, in screen px, or nowhere", () =>
    Effect.gen(function*() {
      const run = (scale: number, zoom: number) =>
        Effect.gen(function*() {
          const s = yield* Drag.start(slider({ spec: () => stops(STOPS, scale), scale }), {
            ...pressAt(50, { scale, at: point(50) }),
            camera: Camera.make({ zoom })
          })
          yield* s.awaitSettled
          return [
            s.towards(point(50), RIGHT),
            s.towards(point(50), LEFT),
            s.towards(point(50), DOWN),
            // From 150, 250 lies straight right: (1, 0.9) is 42° off that, (1, 1.1) 47.7°.
            s.towards(point(150), point(1, 0.9)),
            s.towards(point(150), point(1, 1.1)),
            s.towards(point(150), LEFT)
          ]
        })
      const expected = [
        Option.some(point(150)),
        Option.none(),
        Option.none(),
        Option.some(point(250)),
        Option.none(),
        Option.some(point(50))
      ]
      expect(yield* run(1, 1)).toEqual(expected)
      // Drawn half as large and seen at zoom 2, every stop is where it was on the screen.
      expect(yield* run(0.5, 2)).toEqual(expected)
    }))

  it.effect("nudges a vary by its step, five steps with big", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: (state) => continuous(state) }), pressAt(50))
      expect([
        s.towards(point(50), RIGHT),
        s.towards(point(50), LEFT),
        s.towards(point(50), RIGHT, true),
        s.towards(point(50), DOWN)
      ]).toEqual([Option.some(point(58)), Option.some(point(42)), Option.some(point(90)), Option.none()])
    }))
})

describe("Drag session: zoom", () => {
  /**
   * A path across the stops at 50 and 150 and back, in screen px. Each pick holds 8 px: forward 150 shows from 104 (54
   * px from 50, 46 from 150), and back the start's 50 from 96.
   */
  const PATH = [92, 96, 100, 104, 108, 104, 100, 96, 92]
  const IDS = ["", "", "", "value=150", "value=150", "value=150", "value=150", "", ""]

  const idsAlong = (scale: number, zoom: number) =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => stops(STOPS, scale), scale }), {
        ...pressAt(50, { scale, at: point(50) }),
        camera: Camera.make({ zoom })
      })
      return yield* Effect.forEach(PATH, (x, i) =>
        Effect.gen(function*() {
          yield* s.move(sample(x, i + 1))
          yield* s.awaitSettled
          return (yield* s.latest).matchId
        }), { concurrency: 1 })
    })

  it.effect("changes state at the same screen positions at zoom 1 and at zoom 2", () =>
    Effect.gen(function*() {
      expect(yield* idsAlong(1, 1)).toEqual(IDS)
      expect(yield* idsAlong(0.5, 2)).toEqual(IDS)
    }))

  it.effect("reads each sample into the scene's space through the camera", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => stops(STOPS, 0.5), scale: 0.5 }), {
        ...pressAt(50, { scale: 0.5, at: point(50) }),
        camera: Camera.make({ x: 10, y: -5, zoom: 2 })
      })
      // Screen (104, 50) is scene (10 + 104 / 2, -5 + 50 / 2).
      yield* s.move(sample(104, 1))
      yield* s.awaitSettled
      expect((yield* s.latest).pointer).toEqual(point(62, 20))
    }))
})
