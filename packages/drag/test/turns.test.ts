/**
 * The order a drag takes what waits on it in, beside what `session.test.ts` (the newest move wins, a drop takes it
 * first), `rebase.test.ts` (an edit goes before a move sent ahead of it) and `renders.test.ts` (an edit goes before a
 * landing) hold: a landing before a move; an ask once made is taken, whoever made it gone; and every ask still waiting
 * as the drag ends is answered, as an ended drag answers it. On the slider (`slider.ts`), each answer worked by hand.
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Stream from "effect/Stream"
import { pressAt, sample, sceneAt, slider, stampOf, stops } from "./slider.ts"

/** The first preview that answers sample `seq` or a later one. */
const answered = (s: Drag.Session<{ readonly value: number }>, seq: number) =>
  Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= seq))

describe("Drag session: the order of its turns", () => {
  it.effect("takes a landing before a move that waits with it: the next render is the nearest to where the pointer was", () =>
    Effect.gen(function*() {
      const gate = yield* Deferred.make<void>()
      const drawn: Array<number> = []
      let session: Drag.Session<{ readonly value: number }> | undefined
      const target = slider({
        spec: () => stops([50, 150, 250, 350]),
        // The first render waits, then sends the move itself, just before it lands: the drag wakes to both.
        render: (state) =>
          Effect.suspend(() => {
            drawn.push(state.value)
            const waits = drawn.length === 1
              ? Effect.andThen(Deferred.await(gate), Effect.suspend(() => session?.move(sample(350, 2)) ?? Effect.void))
              : Effect.void
            return Effect.as(waits, sceneAt(state.value))
          })
      })
      const s = session = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(240, 1))
      yield* answered(s, 1)
      yield* Deferred.succeed(gate, undefined)
      yield* Stream.runHead(Stream.filter(s.previews, (p) => p.pointerSeq >= 2))
      yield* s.awaitSettled
      // The press drew the nearest to 50 not drawn yet, 150. The landing first: 250 is next, the nearest to 240. The
      // move first would have drawn 350 next.
      expect(drawn).toEqual([150, 250, 350])
    }))

  it.effect("takes an ask once it is made, whoever made it gone", () =>
    Effect.gen(function*() {
      const target = slider({ spec: (state) => stops(state.value === 60 ? [60, 160] : [50, 150]) })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.awaitSettled
      const asked = yield* Effect.forkChild(s.rebase({ value: 60 }, sceneAt(60)), { startImmediately: true })
      asked.interruptUnsafe()
      yield* s.awaitSettled
      expect(stampOf(yield* s.latest)).toMatchObject({ epoch: 1 })
    }))

  it.effect("answers what still waits as it ends: no drop, nothing kept, and nothing more to settle", () =>
    Effect.gen(function*() {
      const target = slider({ spec: () => stops([50, 150]) })
      const s = yield* Drag.start(target, pressAt(50))
      yield* s.move(sample(150, 1))
      yield* s.awaitSettled
      // All in one go, before the drag's next turn: the first ends it.
      const asks = yield* Effect.all(
        [s.drop, s.drop, s.rebase({ value: 60 }, sceneAt(60)), s.awaitSettled, s.cancel],
        { concurrency: 5 }
      )
      const [dropped, again, rebased] = asks
      expect([dropped, again]).toEqual([Option.some({ value: 150 }), Option.none()])
      expect([rebased.held.shown, rebased.decision, rebased.epoch]).toEqual([
        Option.some({ value: 150 }),
        { _tag: "Abort" },
        0
      ])
    }))

  it.effect("answers what waits as its scope closes, and what is asked after", () =>
    Effect.gen(function*() {
      const target = slider({ spec: () => stops([50, 150]), render: () => Effect.never })
      const s = yield* Effect.scoped(Effect.gen(function*() {
        const s = yield* Drag.start(target, pressAt(50))
        yield* answered(s, 0)
        return [s, yield* Effect.forkDetach(s.awaitSettled, { startImmediately: true })] as const
      }))
      yield* Fiber.join(s[1])
      yield* s[0].move(sample(150, 1))
      yield* s[0].awaitSettled
      expect(yield* s[0].drop).toEqual(Option.none())
      expect(Array.map(yield* Stream.runCollect(s[0].previews), (p) => p.pointerSeq)).toEqual([0])
    }))
})
