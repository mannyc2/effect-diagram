/**
 * Where a drag reads the pointer (drag-semantics.md 7), on the slider (`slider.ts`): `Session.towards`, the keyboard's
 * next point, is the nearest state within 45° of the direction, in screen px, or none, and a `vary` nudged by its step;
 * and a path in screen px changes state at the same pointer positions at zoom 1 and at zoom 2 (the slider drawn half
 * as large), every feel distance being screen px over the zoom, the admission a state drawn where nothing guessed it
 * owes among them: the pointer pays it by travel, a third of it a sample at most, so a flick never pops it in (spec 04
 * §1.2). The camera is read with the viewport at the screen's origin: a camera's (x, y) is the scene point at screen
 * (0, 0), so `Camera.make({ zoom: 2 })` shows scene (25, 25) at screen (50, 50).
 */
import * as Drag from "@effect-diagram/drag/Drag"
import * as Camera from "@effect-diagram/scene/Camera"
import * as Scene from "@effect-diagram/scene/Scene"
import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { continuous, knobAt, pressAt, sample, type Slider, slider, STOPS, stops } from "./slider.ts"

const point = (x: number, y = 50) => ({ x, y })
const RIGHT = point(1, 0)
const LEFT = point(-1, 0)
const DOWN = point(0, 1)

describe("Drag.mainMarks", () => {
  it("gives a part's mark as it is drawn: its group's map and opacity its own, and no group left", () => {
    const box: Scene.Rect = { _tag: "Rect", id: "a", part: "a", role: "node", x: 0, y: 0, width: 30, height: 40 }
    const empty = Scene.empty(100, 100)
    const grouped = Scene.group(empty, { id: "g", transform: [1, 0, 0, 1, 10, 5], opacity: 0.5 }, [box])
    expect(Drag.mainMarks(grouped).get("a"))
      .toStrictEqual({ ...box, paint: { opacity: 0.5 }, transform: [1, 0, 0, 1, 10, 5] })
    // Nothing but itself places this one: it is the scene's own.
    expect(Drag.mainMarks({ ...empty, marks: [box] }).get("a")).toBe(box)
  })
})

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

  it.effect("nudges a vary from where it stands, not from its spec's numbers", () =>
    Effect.gen(function*() {
      // Pressed at 50 and moved a step right, to 58: the vary stands at 58, so a step right goes on to 66, a step left
      // back to 50 and five steps right to 98. (From its spec's 50, a step right is where it stands and goes nowhere.)
      const s = yield* Drag.start(slider({ spec: (state) => continuous(state) }), pressAt(50))
      yield* s.move(sample(58, 1))
      yield* s.awaitSettled
      const near = Option.map((p: { readonly x: number; readonly y: number }) => point(Number.round(p.x, 6)))
      expect([
        near(s.towards(point(58), RIGHT)),
        near(s.towards(point(58), LEFT)),
        near(s.towards(point(58), RIGHT, true))
      ]).toEqual([Option.some(point(66)), Option.some(point(50)), Option.some(point(98))])
    }))
})

describe("Drag session: zoom", () => {
  /**
   * A path across the stops at 50 and 150 and back, in screen px. Each pick holds 8 px: forward 150 shows from 104 (54
   * px from 50, 46 from 150), and back the start's 50 from 96.
   */
  const PATH = [92, 96, 100, 104, 108, 104, 100, 96, 92]
  const IDS = ["", "", "", "value=150", "value=150", "value=150", "value=150", "", ""]

  /** The match after each point of a path, every render landed, pressed at 50 with the slider drawn `scale` times. */
  const idsAlong = (scale: number, zoom: number, path = PATH, spec = stops(STOPS, scale)) =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => spec, scale }), {
        ...pressAt(50, { scale, at: point(50) }),
        camera: Camera.make({ zoom })
      })
      yield* s.awaitSettled
      return yield* Effect.forEach(path, (x, i) =>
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

  it.effect("pays a state drawn where nothing guessed it in by travel, a third of the admission a sample at most", () =>
    Effect.gen(function*() {
      // 150 has no guess: once drawn it owes the admission (64 px) on top of its distance. A flick from 50 to 110 pays
      // a third of it: 150 is then 40 + 42⅔ px off and the start 60, so the start holds (paid whole, 150 would be 44 px
      // off and show). On to 130 pays 20 more: 150 is 20 + 22⅔ px off and the start 80, past the 8 px of stickiness.
      const spec = (scale: number) =>
        Drag.closest<Slider, Slider>([
          Drag.state({ value: 50 }, { guess: knobAt(50, scale) }),
          Drag.state({ value: 150 })
        ])
      expect(yield* idsAlong(1, 1, [110, 130], spec(1))).toEqual(["", "value=150"])
      expect(yield* idsAlong(0.5, 2, [110, 130], spec(0.5))).toEqual(["", "value=150"])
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
