/**
 * The refs of MCP sessions over HTTP (`sessionStores`): a store each, at most so many at once, the longest idle
 * dropped first, one in use never, and each dropped once idle for 30 minutes.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Agent from "effect-diagram/Agent"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Predicate from "effect/Predicate"
import * as TestClock from "effect/testing/TestClock"
import { sessionStores } from "../../agent/src/internal/agent/mcp.ts"

const model = { type: "flowchart", model: { nodes: [], edges: [] } }

/** Requests to sessions, at most `most` kept: `put` stores the model in one's refs, `holds` says if a ref is there. */
const sessions = (most: number) =>
  Effect.map(sessionStores(most), (storeOf) => {
    const using = <A>(session: string, f: (refs: Agent.Refs["Service"]) => Effect.Effect<A>) =>
      Effect.scoped(Effect.flatMap(storeOf(session), (context) => f(Context.get(context, Agent.Refs))))
    return {
      using,
      put: (session: string) => using(session, (refs) => refs.put(model)),
      holds: (session: string, ref: Agent.RefId) =>
        using(session, (refs) => Effect.map(refs.get(ref), Predicate.isNotUndefined))
    }
  })

describe("the refs of MCP sessions", () => {
  it.effect("past the most kept, the session idle the longest starts again and the others keep theirs", () =>
    Effect.gen(function*() {
      const { holds, put } = yield* sessions(2)
      const a = yield* put("a")
      yield* TestClock.adjust("1 second")
      const b = yield* put("b")
      yield* TestClock.adjust("1 second")
      expect(yield* holds("a", a)).toBe(true)
      yield* TestClock.adjust("1 second")
      const c = yield* put("c")
      // b has been idle longer than a, which was used again after it.
      expect([yield* holds("a", a), yield* holds("c", c)]).toEqual([true, true])
      yield* TestClock.adjust("1 second")
      expect(yield* holds("b", b)).toBe(false)
    }))

  it.effect("a store a request is using is never dropped, and the surplus goes once it is idle", () =>
    Effect.gen(function*() {
      const { holds, put, using } = yield* sessions(1)
      const started = yield* Deferred.make<Agent.RefId>()
      const gate = yield* Deferred.make<void>()
      const request = yield* Effect.forkChild(using("a", (refs) =>
        Effect.gen(function*() {
          const ref = yield* refs.put(model)
          yield* Deferred.succeed(started, ref)
          yield* Deferred.await(gate)
          return (yield* refs.get(ref)) !== undefined
        })))
      const a = yield* Deferred.await(started)
      const b = yield* put("b")
      yield* TestClock.adjust("1 second")
      // a is in use, so b, idle, is the one dropped for c.
      yield* put("c")
      expect(yield* holds("a", a)).toBe(true)
      expect(yield* holds("b", b)).toBe(false)
      yield* Deferred.succeed(gate, undefined)
      expect(yield* Fiber.join(request)).toBe(true)
      yield* put("d")
      expect(yield* holds("a", a)).toBe(false)
    }))

  it.effect("many sessions at once leave only as many stores as are kept", () =>
    Effect.gen(function*() {
      const { holds, put } = yield* sessions(8)
      const names = Array.map(Array.range(1, 100), (n) => `s${n}`)
      const refs = yield* Effect.forEach(
        names,
        (name) => Effect.map(Effect.andThen(Effect.yieldNow, put(name)), (ref) => ({ name, ref })),
        { concurrency: 32 }
      )
      // Asking for a session dropped makes its store anew, so ask the newest first: no more than eight can answer.
      const kept = yield* Effect.filter(Array.reverse(refs), ({ name, ref }) => holds(name, ref))
      expect(kept.length).toBeGreaterThan(0)
      expect(kept.length).toBeLessThanOrEqual(8)
    }))

  it.effect("a session idle for 30 minutes is dropped, one used within them is not", () =>
    Effect.gen(function*() {
      const { holds, put } = yield* sessions(Infinity)
      const a = yield* put("a")
      const b = yield* put("b")
      yield* TestClock.adjust("20 minutes")
      expect(yield* holds("a", a)).toBe(true)
      yield* TestClock.adjust("20 minutes")
      expect([yield* holds("a", a), yield* holds("b", b)]).toEqual([true, false])
    }))
})
