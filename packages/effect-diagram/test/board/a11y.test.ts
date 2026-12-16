/**
 * The board's announcer (spec 04 §3.3, `announceRateLaw`): a key says at most one thing every 250 ms, the latest of a
 * burst said when its window ends; and an announcement interrupted as it is said leaves its key free. `v2/p4-board`
 * (A11y.ts:79-91) forked the window's close only once `say` returned, so an interrupted `say` held its key for good and
 * nothing was said on it again. Time is the TestClock's, from 0.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Number from "effect/Number"
import * as Ref from "effect/Ref"
import * as TestClock from "effect/testing/TestClock"
import * as A11y from "../../../board/src/internal/board/a11y.ts"

type Make = typeof A11y.make

/** What was said, each as `words@ms`. */
const words = (said: ReadonlyArray<A11y.Announcement>) => Array.map(said, (a) => `${a.message}@${a.at}`)

/** An announcer that keeps what it says, and what it said so far. */
const recording = Effect.gen(function*() {
  const log = yield* Ref.make<ReadonlyArray<A11y.Announcement>>([])
  const announcer = yield* A11y.make((a) => Ref.update(log, (all) => [...all, a]))
  return { announcer, said: Effect.map(Ref.get(log), words) }
})

/**
 * `v2/p4-board`'s `make` (A11y.ts:79-91), the throttle the same: the window opens, the first is said, and only then is
 * the window's close forked, so a say that is interrupted never closes its window.
 */
const closesAfterSaying: Make = (say) =>
  Effect.gen(function*() {
    const scope = yield* Effect.scope
    const windows = yield* Ref.make(new Map<string, A11y.Announcement | undefined>())
    const close = (key: string): Effect.Effect<void> =>
      Effect.gen(function*() {
        yield* Effect.sleep(A11y.WINDOW_MS)
        const now = yield* Clock.currentTimeMillis
        const waiting = yield* Ref.modify(windows, (m) => {
          const next = new Map(m)
          const pending = m.get(key)
          if (pending === undefined) next.delete(key)
          else next.set(key, undefined)
          return [pending, next] as const
        })
        if (waiting === undefined) return
        yield* say({ ...waiting, at: now })
        yield* close(key)
      })
    return {
      announce: (message, options) =>
        Effect.gen(function*() {
          const key = options?.key ?? "board"
          const said = { message, level: options?.level ?? "polite", key, at: yield* Clock.currentTimeMillis } as const
          const open = yield* Ref.modify(
            windows,
            (m) => [!m.has(key), new Map(m).set(key, m.has(key) ? said : undefined)]
          )
          if (!open) return
          yield* say(said)
          yield* Effect.forkIn(close(key), scope)
        })
    }
  })

/**
 * An announcement on key `k` interrupted while it is said (its `say` never returns), then, two windows later, another
 * on the same key and one window more: what was said.
 */
const afterAnInterruptedSay = (make: Make) =>
  Effect.gen(function*() {
    const log = yield* Ref.make<ReadonlyArray<A11y.Announcement>>([])
    const saying = yield* Deferred.make<void>()
    const calls = yield* Ref.make(0)
    const announcer = yield* make((a) =>
      Effect.gen(function*() {
        if ((yield* Ref.getAndUpdate(calls, Number.increment)) > 0) return yield* Ref.update(log, (all) => [...all, a])
        yield* Deferred.succeed(saying, undefined)
        return yield* Effect.never
      })
    )
    const first = yield* Effect.forkChild(announcer.announce("one", { key: "k" }))
    yield* Deferred.await(saying)
    yield* Fiber.interrupt(first)
    yield* TestClock.adjust(2 * A11y.WINDOW_MS)
    yield* announcer.announce("two", { key: "k" })
    yield* TestClock.adjust(A11y.WINDOW_MS)
    return words(yield* Ref.get(log))
  })

describe("A11y.make", () => {
  it.effect("says a key's first at once, and the latest of a burst when its window ends", () =>
    Effect.gen(function*() {
      const { announcer, said } = yield* recording
      yield* announcer.announce("a", { key: "k" })
      yield* TestClock.adjust(100)
      yield* announcer.announce("b", { key: "k" })
      yield* TestClock.adjust(100)
      yield* announcer.announce("c", { key: "k" })
      // Another key has its own window: said at once.
      yield* announcer.announce("x", { key: "other" })
      // 250: a's window ends with c waiting, said then; the key waits again, to 500.
      yield* TestClock.adjust(100)
      yield* announcer.announce("d", { key: "k" })
      // 500: d said; 750: nothing waits, the window closes, and e at 800 is said at once.
      yield* TestClock.adjust(500)
      yield* announcer.announce("e", { key: "k" })
      expect(yield* said).toEqual(["a@0", "x@200", "c@250", "d@500", "e@800"])
    }).pipe(Effect.scoped))

  it.effect("leaves a key free when an announcement is interrupted as it is said; p4's held it for good", () =>
    Effect.gen(function*() {
      expect(yield* afterAnInterruptedSay(A11y.make)).toEqual(["two@500"])
      expect(yield* afterAnInterruptedSay(closesAfterSaying)).toEqual([])
    }).pipe(Effect.scoped))
})
