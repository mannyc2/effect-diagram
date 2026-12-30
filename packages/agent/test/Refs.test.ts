/**
 * `Agent.refs`: the diagrams an agent may name by a ref. How many a store keeps and which goes first, how long one stays
 * (on the test's clock), and what makes two refs the same.
 */
import * as Agent from "@effect-diagram/agent/Agent"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Random from "effect/Random"
import * as TestClock from "effect/testing/TestClock"

const store = (options?: Agent.RefsOptions) => Effect.service(Agent.Refs).pipe(Effect.provide(Agent.refs(options)))
const model = (n: number, type = "boxes") => ({ type, model: { n } })
type Store = Agent.Refs["Service"]
const putAll = (refs: Store, count: number) =>
  Effect.forEach(Array.range(1, count), (n) => refs.put(model(n)), { concurrency: 1 })
/** Which of some refs a store still holds. */
const held = (refs: Store, of: ReadonlyArray<Agent.RefId>) =>
  Effect.forEach(of, (ref) => Effect.map(refs.get(ref), Predicate.isNotUndefined), { concurrency: 1 })

describe("how many refs a store keeps", () => {
  const capacities: ReadonlyArray<readonly [string, Agent.RefsOptions | undefined, number]> = [
    ["64 unless told", undefined, 64],
    ["as many as it is told", { capacity: 3 }, 3],
    ["no part of one", { capacity: 2.9 }, 2],
    ["one at least", { capacity: 0 }, 1],
    ["one where told less than none", { capacity: -5 }, 1],
    ["64 where told no number", { capacity: Number.NaN }, 64],
    ["64 where told no end", { capacity: Number.POSITIVE_INFINITY }, 64]
  ]
  for (const [name, options, kept] of capacities) {
    it.effect(name, () =>
      Effect.gen(function*() {
        const refs = yield* store(options)
        const put = yield* putAll(refs, 70)
        // The last ones put are the ones there.
        expect(yield* held(refs, put)).toEqual(Array.makeBy(70, (i) => i >= 70 - kept))
      }))
  }

  it.effect("the one longest unused goes first, and reading one is a use", () =>
    Effect.gen(function*() {
      const refs = yield* store({ capacity: 3 })
      const [a, b, c] = yield* putAll(refs, 3)
      if (a === undefined || b === undefined || c === undefined) throw new Error("three refs")
      expect(yield* refs.get(a)).toEqual(model(1))
      const d = yield* refs.put(model(4))
      expect(yield* held(refs, [a, b, c, d])).toEqual([true, false, true, true])
    }))

  it.effect("the same diagram put again is a use of its ref, not another", () =>
    Effect.gen(function*() {
      const refs = yield* store({ capacity: 2 })
      const [a, b] = yield* putAll(refs, 2)
      if (a === undefined || b === undefined) throw new Error("two refs")
      expect(yield* refs.put(model(1))).toBe(a)
      const c = yield* refs.put(model(3))
      expect(yield* held(refs, [a, b, c])).toEqual([true, false, true])
    }))

  it.effect("a ref it does not hold is no diagram, and asking for it drops none", () =>
    Effect.gen(function*() {
      const refs = yield* store({ capacity: 1 })
      const ref = yield* refs.put(model(1))
      expect(yield* refs.get(Agent.RefId.make("elsewhere"))).toBeUndefined()
      expect(yield* refs.get(ref)).toEqual(model(1))
    }))

  it.effect("fibers that share one each read back what they put, and it keeps no more for them", () =>
    Effect.gen(function*() {
      const refs = yield* store({ capacity: 32 })
      const putAndRead = (n: number) =>
        Effect.gen(function*() {
          yield* Effect.yieldNow
          const ref = yield* refs.put(model(n))
          expect(yield* refs.get(ref)).toEqual(model(n))
          yield* Effect.yieldNow
          return ref
        })
      const put = yield* Effect.forEach(Array.range(1, 200), putAndRead, { concurrency: 16 })
      expect(new Set(put).size).toBe(200)
      expect(Array.filter(yield* held(refs, put), (there) => there)).toHaveLength(32)
    }))
})

describe("how long a ref stays", () => {
  it.effect("until its time after it was last read or put", () =>
    Effect.gen(function*() {
      const refs = yield* store({ ttlMs: 1000 })
      const [read, put, left] = yield* putAll(refs, 3)
      if (read === undefined || put === undefined || left === undefined) throw new Error("three refs")
      yield* TestClock.adjust(999)
      expect(yield* refs.get(read)).toEqual(model(1))
      expect(yield* refs.put(model(2))).toBe(put)
      yield* TestClock.adjust(2)
      expect(yield* refs.get(left)).toBeUndefined()
      yield* TestClock.adjust(996)
      expect(yield* held(refs, [read, put])).toEqual([true, true])
      yield* TestClock.adjust(1001)
      expect(yield* held(refs, [read, put])).toEqual([false, false])
    }))

  const forever: ReadonlyArray<readonly [string, Agent.RefsOptions]> = [
    ["none is given", {}],
    ["it is 0", { ttlMs: 0 }],
    ["it is less than 0", { ttlMs: -1 }],
    ["it is no number", { ttlMs: Number.NaN }],
    ["it has no end", { ttlMs: Number.POSITIVE_INFINITY }]
  ]
  for (const [name, options] of forever) {
    it.effect(`for good where ${name}`, () =>
      Effect.gen(function*() {
        const refs = yield* store(options)
        const ref = yield* refs.put(model(1))
        yield* TestClock.adjust("365 days")
        expect(yield* refs.get(ref)).toEqual(model(1))
      }))
  }
})

describe("what a ref is made of", () => {
  const first = (options?: Agent.RefsOptions, of = model(1)) => Effect.flatMap(store(options), (refs) => refs.put(of))

  it.effect("the type and the model: another of either has another ref", () =>
    Effect.gen(function*() {
      const refs = yield* store()
      const put = yield* Effect.forEach([model(1), model(2), model(1, "dot")], (m) => refs.put(m), { concurrency: 1 })
      expect(new Set(put).size).toBe(3)
      expect(yield* Effect.forEach(put, (ref) => refs.get(ref), { concurrency: 1 })).toEqual([
        model(1),
        model(2),
        model(1, "dot")
      ])
    }))

  it.effect("the store's nonce: the same in two stores gives the same refs, another gives others", () =>
    Effect.gen(function*() {
      const one = yield* first({ nonce: "one" })
      expect(yield* first({ nonce: "one" })).toBe(one)
      expect(yield* first({ nonce: "two" })).not.toBe(one)
    }))

  it.effect("with no nonce, what the store draws at random: again from the same seed, never from one store to the next", () =>
    Effect.gen(function*() {
      const two = Effect.all([first(), first()], { concurrency: 1 })
      const [a, b] = yield* Random.withSeed(two, "seed")
      expect(a).not.toBe(b)
      expect(yield* Random.withSeed(two, "seed")).toEqual([a, b])
      expect(yield* Random.withSeed(two, "other")).not.toEqual([a, b])
    }))

  it.effect("a number where the model has no JSON: each put its own ref, the same ones in a store alike", () =>
    Effect.gen(function*() {
      const cyclic: Record<string, unknown> = {}
      cyclic["self"] = cyclic
      const odd = [{ type: "boxes", model: 1n }, { type: "boxes", model: 1n }, { type: "boxes", model: cyclic }]
      const puts = Effect.gen(function*() {
        const refs = yield* store({ nonce: "one" })
        const put = yield* Effect.forEach(odd, (m) => refs.put(m), { concurrency: 1 })
        for (const [i, ref] of put.entries()) expect((yield* refs.get(ref))?.model).toBe(odd[i]?.model)
        return put
      })
      const put = yield* puts
      expect(new Set(put).size).toBe(3)
      expect(yield* puts).toEqual(put)
    }))
})
