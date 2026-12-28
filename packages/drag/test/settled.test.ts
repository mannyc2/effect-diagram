/**
 * `Session.awaitSettled` (drag-semantics.md 6), on the slider (`slider.ts`) whose render of 150 a test holds back: it
 * waits while that render runs, returns once every render has landed with the preview settled (the state fading in),
 * and returns rather than hang when the session's scope closes under a render that never lands. That a move which
 * changes no status wakes no waiter is `races.test.ts`'s (the first engine wrote the status on every move).
 */
import * as Drag from "@effect-diagram/drag/Drag"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Scope from "effect/Scope"
import { pressAt, restAt, sample, sceneAt, slider, stampOf, stops } from "./slider.ts"

/** Turns enough for any fiber that could run to have run. */
const turns = (n: number) => Effect.forEach(Array.range(1, n), () => Effect.yieldNow, { concurrency: 1, discard: true })

/** The slider between 50 and 150 whose render of 150 says it started, then draws once `gate` opens. */
const held = (started: Deferred.Deferred<void>, gate: Deferred.Deferred<void>) =>
  slider({
    spec: () => stops([50, 150]),
    render: (state) =>
      state.value === 150
        ? Effect.andThen(Deferred.succeed(started, undefined), Effect.as(Deferred.await(gate), sceneAt(150)))
        : Effect.succeed(sceneAt(state.value))
  })

describe("Drag session: awaitSettled", () => {
  it.effect("waits while a render runs, and returns once every render has landed", () =>
    Effect.gen(function*() {
      const started = yield* Deferred.make<void>()
      const gate = yield* Deferred.make<void>()
      const options = pressAt(50)
      const s = yield* Drag.start(held(started, gate), options)
      yield* s.move(sample(150, 1))
      yield* Deferred.await(started)
      const waiter = yield* Effect.forkChild(s.awaitSettled)
      yield* turns(50)
      expect(waiter.pollUnsafe()).toBeUndefined()
      // 150 shows, not drawn yet: the start's scene stands in for it, and the preview is not settled.
      const busy = yield* s.latest
      expect([stampOf(busy), busy.scene === options.scene, busy.settled]).toEqual([
        { pointerSeq: 1, epoch: 0, matchId: "value=150", choice: 150, shown: 150 },
        true,
        false
      ])
      yield* Deferred.succeed(gate, undefined)
      yield* Fiber.join(waiter)
      // Landed with the pointer at rest: settled, the render fading in over the start's scene (fade.test.ts), and all
      // in once the pointer has rested past `admitMs`.
      const done = yield* s.latest
      expect([stampOf(done), done.scene === options.scene, done.settled]).toEqual([
        { pointerSeq: 1, epoch: 0, matchId: "value=150", choice: 150, shown: 150 },
        true,
        true
      ])
      yield* restAt(s, 150, 2)
      expect((yield* s.latest).scene).toEqual(sceneAt(150))
    }))

  it.effect("returns at once where no render runs or waits", () =>
    Effect.gen(function*() {
      const s = yield* Drag.start(slider({ spec: () => stops() }), pressAt(50))
      yield* s.awaitSettled
      const waiter = yield* Effect.forkChild(s.awaitSettled)
      yield* turns(50)
      expect(waiter.pollUnsafe()).toEqual(Exit.void)
    }))

  it.effect(
    "returns, rather than hang, when the session's scope closes under a render that never lands",
    () =>
      Effect.gen(function*() {
        const started = yield* Deferred.make<void>()
        const never = yield* Deferred.make<void>()
        const scope = yield* Scope.make()
        const s = yield* Drag.start(held(started, never), pressAt(50)).pipe(Scope.provide(scope))
        yield* Deferred.await(started)
        const waiter = yield* Effect.forkChild(s.awaitSettled)
        yield* turns(50)
        expect(waiter.pollUnsafe()).toBeUndefined()
        yield* Scope.close(scope, Exit.void)
        // A hang here fails the test at its timeout.
        yield* Fiber.join(waiter)
        // And one asked after the drag is over returns at once.
        yield* s.awaitSettled
      }),
    10_000
  )
})
