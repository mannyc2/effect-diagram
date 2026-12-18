/**
 * The `Agent.refs` store: its sliding TTL on the `Clock` (a `TestClock`'s here), what it drops past its capacity, and
 * fibers sharing one store.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as TestClock from "effect/testing/TestClock"

const store = (options?: Agent.RefsOptions) => Effect.service(Agent.Refs).pipe(Effect.provide(Agent.refs(options)))
const model = (n: number) => ({ type: "flowchart", model: { n } })

describe("Agent.refs", () => {
  it.effect("a get renews a ref's time, and one left alone past it is gone", () =>
    Effect.gen(function*() {
      const refs = yield* store({ ttlMs: 1000 })
      const used = refs.put(model(1))
      const left = refs.put(model(2))
      yield* TestClock.adjust("600 millis")
      expect(refs.get(used)).toEqual(model(1))
      yield* TestClock.adjust("600 millis")
      expect(refs.get(used)).toEqual(model(1))
      expect(refs.get(left)).toBeUndefined()
      yield* TestClock.adjust("1001 millis")
      expect(refs.get(used)).toBeUndefined()
    }))

  it.effect("with no ttlMs a ref never goes by time", () =>
    Effect.gen(function*() {
      const refs = yield* store()
      const ref = refs.put(model(1))
      yield* TestClock.adjust("365 days")
      expect(refs.get(ref)).toEqual(model(1))
    }))

  it.effect("past capacity the least recently used goes first; a get or the same diagram put again is a use", () =>
    Effect.gen(function*() {
      const refs = yield* store({ capacity: 3 })
      const a = refs.put(model(1))
      const b = refs.put(model(2))
      const c = refs.put(model(3))
      refs.get(a)
      expect(refs.put(model(2))).toBe(b)
      const d = refs.put(model(4))
      expect(refs.get(c)).toBeUndefined()
      expect(Array.map([a, b, d], (ref) => refs.get(ref))).toEqual([model(1), model(2), model(4)])
    }))

  it.effect("fibers sharing a store each read back what they put, and it never holds more than its capacity", () =>
    Effect.gen(function*() {
      const refs = yield* store({ capacity: 32 })
      const put = yield* Effect.forEach(
        Array.range(1, 200),
        (n) =>
          Effect.gen(function*() {
            yield* Effect.yieldNow
            const ref = refs.put(model(n))
            expect(refs.get(ref)).toEqual(model(n))
            yield* Effect.yieldNow
            return ref
          }),
        { concurrency: 16 }
      )
      expect(new Set(put).size).toBe(200)
      expect(Array.filter(put, (ref) => refs.get(ref) !== undefined).length).toBe(32)
    }))
})
