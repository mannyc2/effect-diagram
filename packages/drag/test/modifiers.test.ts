/** What a modifier under one branch does to another, and what a session's `spec` reads after a rebase. */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { boxOf, KNOB, knobAt, pressAt, sample, sceneAt, type Slider, slider, stops } from "./slider.ts"

const at = (value: number) => Drag.state<Slider>({ value }, { guess: knobAt(value) })

/** Where a preview draws the knob's centre. */
const centreOf = (p: Drag.Preview<Slider>) => {
  const box = boxOf(p, KNOB)
  return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** The knob pressed at 50 and rested at (x, y), every render in: where its centre is drawn, and what a drop lands. */
const rested = (spec: Drag.Spec<Slider>, x: number, y = 50) =>
  Effect.gen(function*() {
    const s = yield* Drag.start(slider({ spec: () => spec }), pressAt(50))
    for (let seq = 1; seq < 20; seq++) {
      yield* s.move(sample(x, seq, y))
      yield* s.awaitSettled
    }
    const knob = centreOf(yield* s.latest)
    const dropped = yield* s.drop
    return { knob, dropped: Option.getOrUndefined(dropped)?.value }
  })

const marked = (s: Slider): Slider => ({ value: s.value + 1000 })

describe("audit", () => {
  it.effect("A: an onDrop under one branch of a closest is applied to a drop on another", () =>
    Effect.gen(function*() {
      const target = slider({ spec: () => Drag.closest([Drag.onDrop(at(50), marked), at(150)]) })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      expect(yield* s.drop).toEqual(Option.some({ value: 150 }))
    }))

  it.effect("A2: a during under one branch is drawn over another's scene", () =>
    Effect.gen(function*() {
      const seen: Array<string | undefined> = []
      const target = slider({
        spec: () =>
          Drag.closest([
            Drag.during(at(50), (scene, p) => {
              seen.push(p.matchId)
              return scene
            }),
            at(150)
          ])
      })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      const p = yield* s.latest
      expect([p.matchId, seen.includes("value=150")]).toEqual(["value=150", false])
    }))

  it.effect("B: floating under a closest's one branch floats another branch's state", () =>
    Effect.gen(function*() {
      const target = slider({ spec: () => Drag.closest([Drag.withFloating(at(50)), at(150)]) })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(130, 1))
      yield* s.awaitSettled
      for (let i = 2; i < 14; i++) {
        yield* s.move(sample(130, i))
        yield* s.awaitSettled
      }
      const p = yield* s.latest
      expect([p.matchId, boxOf(p, KNOB)]).toEqual(["value=150", boxOf({ scene: sceneAt(150) } as never, KNOB)])
    }))

  it.effect("C: a session's spec after a rebase that asked the target for a new one", () =>
    Effect.gen(function*() {
      const target = slider({ spec: (state) => stops(state.value === 60 ? [60, 160] : [50, 150, 250]) })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      const before = yield* s.spec
      yield* s.rebase({ value: 60 }, sceneAt(60))
      yield* s.awaitSettled
      const after = yield* s.spec
      expect(after === before).toBe(false)
    }))

  it.effect("D: a modifier round a whenFar's spec does not hold over its background, one round the whenFar does", () =>
    Effect.gen(function*() {
      // At (60, 400) every stop is 350 px off or more, past the 48 px of `gapOut`: the background, the knob at 50.
      const near = yield* rested(Drag.whenFar(Drag.withFloating(stops()), at(50), {}), 60, 400)
      expect(near.knob).toEqual({ x: 50, y: 50 })
      const both = yield* rested(Drag.withFloating(Drag.whenFar(stops(), at(50), {})), 60, 400)
      expect(both.knob).toEqual({ x: 60, y: 400 })
    }))

  it.effect("E: a modifier round one spec of a custom pick holds while that one is picked", () =>
    Effect.gen(function*() {
      const picking = (i: number) =>
        Drag.custom({ name: "one", specs: [Drag.onDrop(at(100), marked), at(150)], choose: () => Option.some(i) })
      expect((yield* rested(picking(0), 120)).dropped).toBe(1100)
      expect((yield* rested(picking(1), 120)).dropped).toBe(150)
    }))

  it.effect("F: one round a state of a between holds while that is the heaviest, or joined, while it weighs", () =>
    Effect.gen(function*() {
      const states = [Drag.onDrop(at(100), marked), at(200)]
      expect((yield* rested(Drag.between(states), 140)).dropped).toBe(1100)
      expect((yield* rested(Drag.between(states), 160)).dropped).toBe(200)
      // Joined, a drop at 160 lands 0.4 of 100 and 0.6 of 200, which is 160, by the map of the state at 100 too; past
      // 200 the state there weighs all, and the map of the other does not hold.
      const joined = Drag.between(states, {
        join: (_, weighted) => ({ value: Number.sumAll(Array.map(weighted, ([s, w]) => s.value * w)) })
      })
      expect((yield* rested(joined, 140)).dropped).toBeCloseTo(1140, 6)
      expect((yield* rested(joined, 160)).dropped).toBeCloseTo(1160, 6)
      expect((yield* rested(joined, 250)).dropped).toBeCloseTo(200, 6)
    }))

  it.effect("F2: joined states with a snap radius each snap within the first one's", () =>
    Effect.gen(function*() {
      const joined = (first: number, last: number) =>
        Drag.between([Drag.withSnapRadius(at(100), first), Drag.withSnapRadius(at(200), last)], {
          join: (_, weighted) => ({ value: Number.sumAll(Array.map(weighted, ([s, w]) => s.value * w)) })
        })
      // The pointer is 20 px below the track: out of 4 px of the knob's place on it, within 1,000.
      expect((yield* rested(joined(4, 1000), 150, 70)).knob?.y).toBeCloseTo(70, 6)
      expect((yield* rested(joined(1000, 4), 150, 70)).knob?.y).toBeCloseTo(50, 6)
    }))

  it.effect("G: a part every state floats is on the pointer before any of them is shown", () =>
    Effect.gen(function*() {
      // Neither state is guessed and no render lands, so nothing is matched at 120.
      const states = Array.map([100, 150], (value) => Drag.withFloating(Drag.state<Slider>({ value })))
      const specs = [
        Drag.closest(states),
        Drag.between(states),
        Drag.custom({ name: "none", specs: states, choose: () => Option.none() })
      ]
      for (const spec of specs) {
        const s = yield* Drag.start(slider({ spec: () => spec, render: () => Effect.never }), pressAt(50))
        yield* s.move(sample(120, 1))
        const p = yield* Stream.runHead(Stream.filter(s.previews, (q) => q.pointerSeq >= 1))
        expect(Option.map(p, centreOf)).toEqual(Option.some({ x: 120, y: 50 }))
      }
    }))

  it.effect("H: a during round the whole drag maps the start where none is shown, one round a choice does not", () =>
    Effect.gen(function*() {
      const titled = (spec: Drag.Spec<Slider>) => Drag.during(spec, (scene) => ({ ...scene, title: "mapped" }))
      const none = (spec: Drag.Spec<Slider>) =>
        Drag.custom({ name: "none", specs: [spec], choose: () => Option.none() })
      /** The scene's title at the press, and at 120, where nothing is picked. */
      const titles = (spec: Drag.Spec<Slider>) =>
        Effect.gen(function*() {
          const s = yield* Drag.start(slider({ spec: () => spec }), pressAt(50))
          yield* s.awaitSettled
          const pressed = yield* s.latest
          yield* s.move(sample(120, 1))
          yield* s.awaitSettled
          const moved = yield* s.latest
          return [pressed.scene.title, moved.scene.title]
        })
      expect(yield* titles(titled(none(at(100))))).toEqual(["", "mapped"])
      expect(yield* titles(none(titled(at(100))))).toEqual(["", ""])
    }))
})
