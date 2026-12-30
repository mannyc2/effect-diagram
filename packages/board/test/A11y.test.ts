/**
 * The announcer a page gives its boards and stages (`A11y`): a key says its first words at once and then at most one
 * thing every 250 ms, the latest of those that came meanwhile, as its window ends. Time is the TestClock's, from 0, and
 * what was said is written `words@ms`.
 */
import * as A11y from "@effect-diagram/board/A11y"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as TestClock from "effect/testing/TestClock"

const words = (said: ReadonlyArray<A11y.Announcement>) => Array.map(said, (a) => `${a.message}@${a.at}`)

/** An announcer that keeps what it says, and what it said so far. */
const recording = Effect.gen(function*() {
  const log: Array<A11y.Announcement> = []
  const announcer = yield* A11y.make((a) => Effect.sync(() => void log.push(a)))
  return { announcer, log, said: Effect.sync(() => words(log)) }
})

describe("A11y.make", () => {
  it.effect("says a key's first words at once, then the latest that came as each window of 250 ms ends", () =>
    Effect.gen(function*() {
      const { announcer, said } = yield* recording
      const { announce } = announcer
      yield* announce("a", { key: "k" })
      yield* TestClock.adjust(100)
      yield* announce("b", { key: "k" })
      yield* TestClock.adjust(100)
      yield* announce("c", { key: "k" })
      // Another key waits on a window of its own.
      yield* announce("x", { key: "other" })
      expect(yield* said).toEqual(["a@0", "x@200"])
      yield* TestClock.adjust(49)
      expect(yield* said).toEqual(["a@0", "x@200"])
      yield* TestClock.adjust(1)
      expect(yield* said).toEqual(["a@0", "x@200", "c@250"])
      // What is said as a window ends opens the next: d waits till 500.
      yield* TestClock.adjust(50)
      yield* announce("d", { key: "k" })
      yield* TestClock.adjust(450)
      expect(yield* said).toEqual(["a@0", "x@200", "c@250", "d@500"])
      // The window from 500 ends at 750 with nothing waiting: at 750 the key is free.
      yield* announce("e", { key: "k" })
      expect(yield* said).toEqual(["a@0", "x@200", "c@250", "d@500", "e@750"])
      expect(A11y.WINDOW_MS).toBe(250)
    }).pipe(Effect.scoped))

  it.effect("says words politely, under one key for all, unless told otherwise", () =>
    Effect.gen(function*() {
      const { announcer, log } = yield* recording
      yield* announcer.announce("one")
      yield* announcer.announce("two", { key: "board", level: "assertive" })
      yield* announcer.announce("three", { key: "drag", level: "assertive" })
      yield* TestClock.adjust(250)
      expect(log).toEqual([
        { message: "one", level: "polite", key: "board", at: 0 },
        { message: "three", level: "assertive", key: "drag", at: 0 },
        { message: "two", level: "assertive", key: "board", at: 250 }
      ])
    }).pipe(Effect.scoped))

  it.effect("frees a key whose words were interrupted as they were said", () =>
    Effect.gen(function*() {
      const saying = yield* Deferred.make<void>()
      const log: Array<A11y.Announcement> = []
      const { announce } = yield* A11y.make((a) =>
        a.message === "stuck"
          ? Effect.andThen(Deferred.succeed(saying, undefined), Effect.never)
          : Effect.sync(() => void log.push(a))
      )
      const first = yield* Effect.forkChild(announce("stuck", { key: "k" }))
      yield* Deferred.await(saying)
      yield* Fiber.interrupt(first)
      yield* TestClock.adjust(300)
      yield* announce("next", { key: "k" })
      expect(words(log)).toEqual(["next@300"])
    }).pipe(Effect.scoped))

  it.effect("says nothing that still waits once its scope is closed", () =>
    Effect.gen(function*() {
      const scope = yield* Scope.make()
      const { announcer, said } = yield* Scope.provide(recording, scope)
      yield* announcer.announce("a")
      yield* announcer.announce("b")
      yield* Scope.close(scope, Exit.void)
      yield* TestClock.adjust(500)
      expect(yield* said).toEqual(["a@0"])
    }))
})

describe("the announcer in context", () => {
  it.effect("speaks for `announce`, which says nothing where there is none", () =>
    Effect.gen(function*() {
      yield* A11y.announce("nobody hears")
      const said = yield* Effect.gen(function*() {
        yield* A11y.announce("one")
        yield* A11y.announce("two", { key: "drag", level: "assertive" })
        yield* A11y.announce("three")
        yield* TestClock.adjust(250)
        return yield* (yield* A11y.AnnouncementLog).said
      }).pipe(Effect.provide(A11y.layerRecorder))
      expect(said).toEqual([
        { message: "one", level: "polite", key: "board", at: 0 },
        { message: "two", level: "assertive", key: "drag", at: 0 },
        { message: "three", level: "polite", key: "board", at: 250 }
      ])
    }))

  it.effect("writes to the ref a page shows, the latest words in it", () =>
    Effect.gen(function*() {
      const ref = yield* SubscriptionRef.make<A11y.Announcement | undefined>(undefined)
      const told = yield* Effect.forkChild(
        SubscriptionRef.changes(ref).pipe(Stream.take(3), Stream.runCollect),
        { startImmediately: true }
      )
      yield* Effect.gen(function*() {
        yield* A11y.announce("one")
        yield* A11y.announce("two")
        yield* A11y.announce("three")
        expect((yield* SubscriptionRef.get(ref))?.message).toBe("one")
        yield* TestClock.adjust(250)
      }).pipe(Effect.provide(A11y.layerRef(ref)))
      expect(yield* SubscriptionRef.get(ref)).toEqual({ message: "three", level: "polite", key: "board", at: 250 })
      expect(Array.map(yield* Fiber.join(told), (a) => a?.message)).toEqual([undefined, "one", "three"])
    }))
})
