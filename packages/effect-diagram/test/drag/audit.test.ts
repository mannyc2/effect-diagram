/** The audit's own checks: what a modifier under one branch does to another, and what a session's `spec` reads after a rebase. */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { boxOf, KNOB, knobAt, pressAt, sample, sceneAt, type Slider, slider, stops } from "./slider.ts"

const at = (value: number) => Drag.state<Slider>({ value }, { guess: knobAt(value) })

describe("audit", () => {
  it.effect("A: an onDrop under one branch of a closest is applied to a drop on another", () =>
    Effect.gen(function*() {
      const marked = (s: Slider): Slider => ({ value: s.value + 1000 })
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
})
