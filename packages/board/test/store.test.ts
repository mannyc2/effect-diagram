/**
 * The time a board gives each of its edits, and the store in memory it keeps them in (`Board.layerPersistenceMemory`).
 * A replica's times only grow, whatever the wall clock says: a wall time past the last one is taken as it is, its count
 * from 0; any other (the clock standing still, gone back, or no number) counts one more at the last. A store tells its
 * entries by time, then count, then replica, and each one kept after a reader came as it is kept.
 */
import * as Board from "@effect-diagram/board/Board"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import { measured } from "./fixtures.ts"
import { handOn } from "./hand.ts"
import { Kanban } from "./kanban.ts"
import { at, rename, timeOf } from "./logs.ts"
import { initial } from "./two-boards.ts"

/** The page's clock, its wall time what `wall` says; all else the test's. */
const walled = (base: Clock.Clock, wall: { ms: number }): Clock.Clock => ({
  currentTimeMillisUnsafe: () => wall.ms,
  currentTimeMillis: Effect.sync(() => wall.ms),
  currentTimeNanosUnsafe: () => base.currentTimeNanosUnsafe(),
  currentTimeNanos: base.currentTimeNanos,
  monotonicTimeNanosUnsafe: () => base.monotonicTimeNanosUnsafe(),
  monotonicTimeNanos: base.monotonicTimeNanos,
  sleep: (duration) => base.sleep(duration)
})

/** The store in memory, for a test's own scope. */
const memory = Effect.map(Layer.build(Board.layerPersistenceMemory), (all) => Context.get(all, Board.Persistence))

describe("the time a board gives its edits", () => {
  it.effect("is the wall's where that is past the last, and one more at the last where it is not", () =>
    Effect.gen(function*() {
      const wall = { ms: 0 }
      const base = yield* Clock.clockWith(Effect.succeed)
      const store = yield* memory
      const walls = [9, 9, 3, Number.NaN, Number.POSITIVE_INFINITY, -1, 12, 12]
      yield* Effect.gen(function*() {
        const { board, settle, state } = yield* handOn(Kanban, initial, { replica: "r" })
        // Before any edit a board is at 0 ms.
        expect(timeOf((yield* state).hlc)).toBe("r0@0")
        for (const [i, ms] of Array.map(walls, (ms, i) => [i, ms] as const)) {
          wall.ms = ms
          yield* board.edit(rename("a", `${i}`))
          expect((yield* state).hlc.wallMs).toBe(ms === 12 ? 12 : 9)
        }
        yield* settle
      }).pipe(Effect.provideService(Clock.Clock, walled(base, wall)), Effect.provideService(Board.Persistence, store))
      const kept = yield* Stream.runCollect(Stream.take(store.entries, walls.length))
      expect(Array.map(kept, (e) => timeOf(e.hlc))).toEqual([
        "r0@9",
        "r1@9",
        "r2@9",
        "r3@9",
        "r4@9",
        "r5@9",
        "r0@12",
        "r1@12"
      ])
    }).pipe(Effect.scoped, Effect.provide(measured)))

  it.effect("is of a replica of its own where the page names none", () =>
    Effect.gen(function*() {
      const one = yield* (yield* handOn(Kanban, initial)).state
      const two = yield* (yield* handOn(Kanban, initial)).state
      expect(one.hlc.replicaId).not.toBe("")
      expect(one.hlc.replicaId).not.toBe(two.hlc.replicaId)
    }).pipe(Effect.scoped, Effect.provide(measured)))
})

/** An edit at a time, its patch naming a card after it. */
const entry = (hlc: Board.Hlc): Board.Entry => ({ hlc, patch: rename("a", timeOf(hlc)), target: "model" })

describe("the store in memory", () => {
  it.effect("tells what it kept by time, then count, then replica, and what it keeps later as it comes", () =>
    Effect.gen(function*() {
      const store = yield* memory
      const kept = [at("a", 1, 5), at("b", 0, 5), at("z", 9, 3), at("a", 0, 5), at("a", 10, 5), at("b", 2, 5)]
      for (const hlc of kept) yield* store.append(entry(hlc))
      const caughtUp = yield* Deferred.make<void>()
      const reader = yield* Effect.forkChild(
        store.entries.pipe(
          Stream.map((e) => timeOf(e.hlc)),
          Stream.tap((time) => (time === "a10@5" ? Deferred.succeed(caughtUp, undefined) : Effect.void)),
          Stream.take(kept.length + 2),
          Stream.runCollect
        )
      )
      yield* Deferred.await(caughtUp)
      // The second of the later ones is before every one kept, and told after them all the same.
      yield* store.append(entry(at("a", 0, 9)))
      yield* store.append(entry(at("a", 0, 1)))
      expect(yield* Fiber.join(reader)).toEqual([
        "z9@3",
        "a0@5",
        "b0@5",
        "a1@5",
        "b2@5",
        "a10@5",
        "a0@9",
        "a0@1"
      ])
      // Who reads now hears of them all in order.
      const again = yield* Stream.runCollect(Stream.take(store.entries, 3))
      expect(Array.map(again, (e) => timeOf(e.hlc))).toEqual(["a0@1", "z9@3", "a0@5"])
    }).pipe(Effect.scoped))

  it.effect("tells an edit kept while a reader reads those before it, once", () =>
    Effect.gen(function*() {
      const store = yield* memory
      yield* store.append(entry(at("a", 0, 1)))
      yield* store.append(entry(at("a", 0, 2)))
      const reading = yield* Deferred.make<void>()
      const goOn = yield* Deferred.make<void>()
      const reader = yield* Effect.forkChild(
        store.entries.pipe(
          Stream.map((e) => timeOf(e.hlc)),
          Stream.tap((time) =>
            time === "a0@1" ? Effect.andThen(Deferred.succeed(reading, undefined), Deferred.await(goOn)) : Effect.void
          ),
          Stream.take(4),
          Stream.runCollect
        )
      )
      yield* Deferred.await(reading)
      yield* store.append(entry(at("a", 0, 3)))
      yield* Deferred.succeed(goOn, undefined)
      yield* Effect.yieldNow
      yield* store.append(entry(at("a", 0, 4)))
      expect(yield* Fiber.join(reader)).toEqual(["a0@1", "a0@2", "a0@3", "a0@4"])
    }).pipe(Effect.scoped))
})
