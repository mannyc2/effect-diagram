/**
 * A `between` with some members still to land (spec 04 §4.1 laws 2 and 5: no mark jumps at rest; a between moves
 * continuously). Each member weighs by where its target sits among all the members' targets, landed or not, and fades
 * in as the pointer pays for its render; the share of a member still to land, or still fading in, stays with the
 * start's scene, which stands in for it as it stands in for a shown state still to land (drag-semantics 5).
 *
 * On the slider (`slider.ts`) between the stops 150, 50 and 250, pressed off them, on the knob at 110, and moved 3 px
 * down to (110, 53), out of the tremor radius (`jitterPx`, 2 px): the stops' knobs are guessed where they are drawn,
 * so there the weights are 0.4 for 50 and 0.6 for 150 (along the segment between them, 60 of its 100 px; the pointer
 * 3 px off it changes nothing). Only 150's render lands, after that move; 50's and 250's never do. The pointer rests
 * there, a sample every 16 ms, each paying admission by time, a whole fade over 120 ms (`admitMs`): 2/15 of a fade a
 * sample. So 150's share is 0.6 × 2/15 more each sample, to 0.6, and the knob's box moves from 105 (the start's)
 * towards 145 (150's) by 40 px times that share: 3.2 px a sample, from 108.2 to 129, where it holds, 0.4 of the
 * start's left standing in for the stop at 50.
 *
 * And a between is its own match, its combinator's id (drag-semantics 2), from the first sample past the tremor radius
 * on, whether any member weighs yet or none does (the start's scene holding the whole blend): a member landing while
 * the pointer rests never changes the match (law 2). Till then, as at any press, no tremor sample makes the first
 * match (drag-semantics 1): pressed and held still, the drag matches nothing and shows the start, every member landed.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { KNOB, knobAt, pressAt, sample, sceneAt, type Slider, slider } from "./slider.ts"
import { isRect } from "./tags.ts"

/** The left edge of the knob's box on a preview, to a millionth of a px. */
const knobOf = (p: Drag.Preview<Slider>) =>
  Option.getOrUndefined(Option.map(
    Array.findFirst(p.scene.marks, (mark) => mark.part === KNOB),
    (mark) => (isRect(mark) ? Number.round(mark.x, 6) : undefined)
  ))

/** The between of the stops 150, 50 and 250, in that order, each guessed where its knob is drawn. */
const stops = () =>
  Drag.between(Array.map([150, 50, 250], (value) => Drag.state<Slider>({ value }, { guess: knobAt(value) })))

/** The pointer at (x, y) as the `seq`-th sample, once a preview answers it. */
const moveTo = (s: Drag.Session<Slider, Slider>, x: number, seq: number, y: number) =>
  Effect.andThen(s.move(sample(x, seq, y)), Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq)))

describe("Drag session: a between with members still to land", () => {
  it.effect("weighs each by its place among them all and its fade, the rest of the weight the start's", () =>
    Effect.gen(function*() {
      // A between's members render first, in its order: 150's lands once the gate opens; 50's, asked next, says so and
      // never ends.
      const gate = yield* Deferred.make<void>()
      const asked50 = yield* Deferred.make<void>()
      const target = slider({
        spec: stops,
        render: (state) =>
          state.value === 150
            ? Effect.as(Deferred.await(gate), sceneAt(150))
            : state.value === 50
            ? Effect.andThen(Deferred.succeed(asked50, undefined), Effect.never)
            : Effect.never
      })
      const s = yield* Drag.start(target, pressAt(110))
      // The first sample leaves the tremor radius: the between is matched, nothing landed; then 150's render lands.
      yield* moveTo(s, 110, 1, 53)
      yield* Deferred.succeed(gate, undefined)
      yield* Deferred.await(asked50)
      const moved = [knobOf(yield* s.latest)]
      for (let seq = 2; seq <= 10; seq++) {
        yield* moveTo(s, 110, seq, 53)
        moved.push(knobOf(yield* s.latest))
      }
      expect(moved).toEqual([105, 108.2, 111.4, 114.6, 117.8, 121, 124.2, 127.4, 129, 129])
    }))

  it.effect("is its own match past the tremor radius, members landed or not, so one landing at rest keeps it", () =>
    Effect.gen(function*() {
      // 150's render waits on the gate; 50's and 250's never land.
      const gate = yield* Deferred.make<void>()
      const target = slider({
        spec: stops,
        render: (state) => (state.value === 150 ? Effect.as(Deferred.await(gate), sceneAt(150)) : Effect.never)
      })
      const s = yield* Drag.start(target, pressAt(110))
      // The pointer moves 3 px down, out of the tremor radius, and rests there; after its second sample 150's render is
      // let through.
      const ids: Array<string> = []
      for (let seq = 1; seq <= 4; seq++) {
        if (seq === 3) yield* Deferred.succeed(gate, undefined)
        yield* moveTo(s, 110, seq, 53)
        ids.push((yield* s.latest).matchId)
      }
      expect(ids).toEqual(Array.replicate("between:0", 4))
    }))

  it.effect("matches nothing while the pointer stays in the press's tremor radius, the between once it leaves", () =>
    Effect.gen(function*() {
      // Every member's render lands at once.
      const s = yield* Drag.start(slider({ spec: stops }), pressAt(110))
      // Four samples within 2 px of the press at (110, 50): 1, 1.5, about 1.58 and 1.41 px from it.
      const seen: Array<{ readonly matchId: string; readonly choice: number | undefined; readonly knob: unknown }> = []
      for (const [seq, x, y] of [[1, 111, 50], [2, 110, 51.5], [3, 108.5, 50.5], [4, 111, 51]] as const) {
        yield* moveTo(s, x, seq, y)
        const p = yield* s.latest
        seen.push({ matchId: p.matchId, choice: Option.getOrUndefined(p.choice)?.value, knob: knobOf(p) })
      }
      // Held within the radius: no match, nothing chosen, the start's knob where it was.
      expect(seen).toEqual(Array.replicate({ matchId: "", choice: undefined, knob: 105 }, 4))
      // Then a sample 2.5 px from the press, out of the radius: the between's match.
      yield* moveTo(s, 112.5, 5, 50)
      expect((yield* s.latest).matchId).toBe("between:0")
    }))
})
