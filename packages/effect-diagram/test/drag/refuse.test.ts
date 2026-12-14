/**
 * A state the page refuses (spec 04 §3.1: a state whose render fails is out). Shown when its render fails, it gives
 * way at once to the next nearest state, so a drop never lands on it.
 *
 * On the slider (`slider.ts`) between the stops 50, 150 and 250, pressed on the knob at 50, the pointer at 155: the
 * stop at 150 is nearest (5 px), shown, and its render refused; the next nearest is 250 (95 px; the start, 50, is 105).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { pressAt, sample, sceneAt, slider, stops } from "./slider.ts"

describe("Drag session: a state the page refuses", () => {
  it.effect("whose render fails gives way to the next nearest at once, and a drop never lands on it", () =>
    Effect.gen(function*() {
      // The render of 150 runs till the gate opens, then fails: the pointer is at 155 by then, 150 shown.
      const gate = yield* Deferred.make<void>()
      const target = slider({
        spec: () => stops(),
        render: (state) =>
          state.value === 150
            ? Effect.andThen(Deferred.await(gate), Effect.fail("150 is not drawn"))
            : Effect.succeed(sceneAt(state.value))
      })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(155, 1))
      const shown = yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 1))
      yield* Deferred.succeed(gate, undefined)
      const settled = yield* Stream.runHead(Stream.filter(s.previews, (p) => p.settled))
      expect({
        shown: Option.map(shown, (p) => p.matchId),
        settled: Option.map(settled, (p) => p.matchId),
        drop: yield* s.drop
      }).toEqual({
        shown: Option.some("value=150"),
        settled: Option.some("value=250"),
        drop: Option.some({ value: 250 })
      })
    }))
})
