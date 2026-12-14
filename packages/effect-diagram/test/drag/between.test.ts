/**
 * A `between` with some members still to land (spec 04 §4.1 laws 2 and 5: no mark jumps at rest; a between moves
 * continuously). Each member weighs by where its target sits among all the members' targets, landed or not, and fades
 * in as the pointer pays for its render; the share of a member still to land, or still fading in, stays with the
 * start's scene, which stands in for it as it stands in for a shown state still to land (drag-semantics 5).
 *
 * On the slider (`slider.ts`) between the stops 150, 50 and 250, pressed off them, on the knob at 110: the stops' knobs
 * are guessed where they are drawn, so at 110 the weights are 0.4 for 50 and 0.6 for 150 (along the segment between
 * them, 60 of its 100 px). Only 150's render lands, at once; 50's and 250's never do. The pointer rests at 110, a
 * sample every 16 ms, each paying admission by time, a whole fade over 120 ms (`admitMs`): 2/15 of a fade a sample.
 * So 150's share is 0.6 × 2/15 more each sample, to 0.6, and the knob's box moves from 105 (the start's) towards 145
 * (150's) by 40 px times that share: 3.2 px a sample, from 108.2 to 129, where it holds, 0.4 of the start's left
 * standing in for the stop at 50.
 *
 * And a between is its own match, its combinator's id (drag-semantics 2), from the first sample on, whether any member
 * weighs yet or none does (the start's scene holding the whole blend): a member landing while the pointer rests never
 * changes the match (law 2).
 */
import { describe, expect, it } from "@effect/vitest"
import * as Drag from "effect-diagram/Drag"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { KNOB, knobAt, pressAt, sample, sceneAt, type Slider, slider } from "./slider.ts"

/** The left edge of the knob's box on a preview, to a millionth of a px. */
const knobOf = (p: Drag.Preview<Slider>) =>
  Option.getOrUndefined(Option.map(
    Array.findFirst(p.scene.marks, (mark) => mark.part === KNOB),
    (mark) => (mark._tag === "Rect" ? Number.round(mark.x, 6) : undefined)
  ))

describe("Drag session: a between with members still to land", () => {
  it.effect("weighs each by its place among them all and its fade, the rest of the weight the start's", () =>
    Effect.gen(function*() {
      // A between's members render first, in its order: 150's lands at once; 50's, asked next, says so and never ends.
      const asked50 = yield* Deferred.make<void>()
      const target = slider({
        spec: () =>
          Drag.between(Array.map([150, 50, 250], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) }))),
        render: (state) =>
          state.value === 150
            ? Effect.succeed(sceneAt(150))
            : state.value === 50
            ? Effect.andThen(Deferred.succeed(asked50, undefined), Effect.never)
            : Effect.never
      })
      const s = yield* Drag.start(target, pressAt(110))
      yield* Deferred.await(asked50)
      const moved = [knobOf(yield* s.latest)]
      for (let seq = 1; seq <= 9; seq++) {
        yield* s.move(sample(110, seq))
        yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
        moved.push(knobOf(yield* s.latest))
      }
      expect(moved).toEqual([105, 108.2, 111.4, 114.6, 117.8, 121, 124.2, 127.4, 129, 129])
    }))

  it.effect("is its own match from the first sample, members landed or not, so one landing at rest keeps it", () =>
    Effect.gen(function*() {
      // 150's render waits on the gate; 50's and 250's never land.
      const gate = yield* Deferred.make<void>()
      const target = slider({
        spec: () =>
          Drag.between(Array.map([150, 50, 250], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) }))),
        render: (state) => (state.value === 150 ? Effect.as(Deferred.await(gate), sceneAt(150)) : Effect.never)
      })
      const s = yield* Drag.start(target, pressAt(110))
      // The pointer rests at 110; after the second sample 150's render is let through.
      const ids: Array<string> = []
      for (let seq = 1; seq <= 4; seq++) {
        if (seq === 3) yield* Deferred.succeed(gate, undefined)
        yield* s.move(sample(110, seq))
        yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))
        ids.push((yield* s.latest).matchId)
      }
      expect(ids).toEqual(Array.replicate("between:0", 4))
    }))
})
