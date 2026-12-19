/**
 * The `Agent.refs` store: its sliding TTL on the `Clock` (a `TestClock`'s here), what it drops past its capacity, and
 * fibers sharing one store.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Random from "effect/Random"
import * as TestClock from "effect/testing/TestClock"

const store = (options?: Agent.RefsOptions) => Effect.service(Agent.Refs).pipe(Effect.provide(Agent.refs(options)))
const model = (n: number) => ({ type: "flowchart", model: { n } })

describe("Agent.refs", () => {
  it.effect("a get renews a ref's time, and one left alone past it is gone", () =>
    Effect.gen(function*() {
      const refs = yield* store({ ttlMs: 1000 })
      const used = yield* refs.put(model(1))
      const left = yield* refs.put(model(2))
      yield* TestClock.adjust("600 millis")
      expect(yield* refs.get(used)).toEqual(model(1))
      yield* TestClock.adjust("600 millis")
      expect(yield* refs.get(used)).toEqual(model(1))
      expect(yield* refs.get(left)).toBeUndefined()
      yield* TestClock.adjust("1001 millis")
      expect(yield* refs.get(used)).toBeUndefined()
    }))

  it.effect("with no ttlMs a ref never goes by time", () =>
    Effect.gen(function*() {
      const refs = yield* store()
      const ref = yield* refs.put(model(1))
      yield* TestClock.adjust("365 days")
      expect(yield* refs.get(ref)).toEqual(model(1))
    }))

  it.effect("past capacity the least recently used goes first; a get or the same diagram put again is a use", () =>
    Effect.gen(function*() {
      const refs = yield* store({ capacity: 3 })
      const a = yield* refs.put(model(1))
      const b = yield* refs.put(model(2))
      const c = yield* refs.put(model(3))
      yield* refs.get(a)
      expect(yield* refs.put(model(2))).toBe(b)
      const d = yield* refs.put(model(4))
      expect(yield* refs.get(c)).toBeUndefined()
      expect(yield* Effect.forEach([a, b, d], (ref) => refs.get(ref), { concurrency: 1 })).toEqual([
        model(1),
        model(2),
        model(4)
      ])
    }))

  it.effect("fibers sharing a store each read back what they put, and it never holds more than its capacity", () =>
    Effect.gen(function*() {
      const refs = yield* store({ capacity: 32 })
      const put = yield* Effect.forEach(
        Array.range(1, 200),
        (n) =>
          Effect.gen(function*() {
            yield* Effect.yieldNow
            const ref = yield* refs.put(model(n))
            expect(yield* refs.get(ref)).toEqual(model(n))
            yield* Effect.yieldNow
            return ref
          }),
        { concurrency: 16 }
      )
      expect(new Set(put).size).toBe(200)
      expect(
        Array.filter(yield* Effect.forEach(put, (ref) => refs.get(ref), { concurrency: 1 }), Predicate.isNotUndefined)
          .length
      ).toBe(32)
    }))

  it.effect("putting a diagram again renews its time and gives the same ref", () =>
    Effect.gen(function*() {
      const refs = yield* store({ ttlMs: 1000 })
      const ref = yield* refs.put(model(1))
      yield* TestClock.adjust("600 millis")
      expect(yield* refs.put(model(1))).toBe(ref)
      yield* TestClock.adjust("600 millis")
      expect(yield* refs.get(ref)).toEqual(model(1))
    }))

  it.effect("a ref the store does not hold reads as undefined and drops nothing", () =>
    Effect.gen(function*() {
      const refs = yield* store({ capacity: 1 })
      const ref = yield* refs.put(model(1))
      expect(yield* refs.get(Agent.RefId.make("elsewhere"))).toBeUndefined()
      expect(yield* refs.get(ref)).toEqual(model(1))
    }))

  it.effect("the same nonce, or the same seed, gives the same refs, of models that do not encode too", () =>
    Effect.gen(function*() {
      const puts = (options?: Agent.RefsOptions) =>
        Effect.gen(function*() {
          const refs = yield* store(options)
          return yield* Effect.forEach(
            [model(1), { type: "t", model: 1n }, { type: "t", model: 1n }],
            (input) => refs.put(input),
            { concurrency: 1 }
          )
        })
      const named = yield* puts({ nonce: "n" })
      expect(new Set(named).size).toBe(3)
      expect(yield* puts({ nonce: "n" })).toEqual(named)
      const seeded = yield* Random.withSeed(puts(), "seed")
      expect(seeded).not.toEqual(named)
      expect(yield* Random.withSeed(puts(), "seed")).toEqual(seeded)
    }))
})
