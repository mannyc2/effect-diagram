/** The in-memory `Refs` store: recent diagrams by salted content digest, a bounded LRU with an optional sliding TTL. */
import * as Digest from "@effect-diagram/doc/Digest"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Random from "effect/Random"
import * as Result from "effect/Result"
import { RefId, Refs, writeJson } from "./agentTypes.ts"
import type { RefsOptions } from "./agentTypes.ts"

const refHash = (payload: string): RefId =>
  RefId.make(Digest.of(payload, 0x811c9dc5) + Digest.of(payload, 0x9e3779b9) + Digest.ofLong(payload))

type Stored = { readonly type: string; readonly model: unknown }
type Entry = { readonly value: Stored; readonly at: number }

/**
 * Refs in memory, the least recently used dropped past `capacity` (default 64, clamped `>= 1`). Each store's salt is
 * its `nonce`, else drawn from the fiber's `Random`: two stores drawn one after the other differ, and a store built
 * under a seeded `Random` gives the same refs on every run. A counter per store numbers what does not encode.
 *
 * Not an `effect/Cache`: `Refs`' `put` and `get` are plain functions, which hosts call and replace as such, and every
 * `Cache` operation is an Effect, so each would be an Effect run to its end in a plain function (`runs.test.ts`
 * forbids it). Each call here runs to its end at once, so fibers never see a half-made change, and the time is the
 * `Clock`'s of where the layer is built (a `TestClock`'s in tests).
 */
export const refs = (options?: RefsOptions): Layer.Layer<Refs> =>
  Layer.effect(
    Refs,
    Effect.gen(function*() {
      const clock = yield* Clock.Clock
      const nonce = options?.nonce ?? `${yield* Random.nextInt}-${yield* Random.nextInt}`
      const cap = options?.capacity !== undefined && Number.isFinite(options.capacity)
        ? Math.max(1, Math.floor(options.capacity))
        : 64
      const ttl = options?.ttlMs !== undefined && Number.isFinite(options.ttlMs) && options.ttlMs > 0
        ? options.ttlMs
        : undefined
      let seq = 0
      const kept = new Map<string, Entry>()
      const expired = (entry: Entry, now: number) => ttl !== undefined && now - entry.at > ttl
      const touch = (key: string, value: Stored, now: number) => {
        kept.delete(key)
        kept.set(key, { value, at: now })
        if (kept.size > cap && ttl !== undefined) {
          for (const [k, e] of kept) if (expired(e, now)) kept.delete(k)
        }
        for (const old of kept.keys()) if (kept.size > cap) kept.delete(old)
        return value
      }
      return Refs.of({
        put: (input) => {
          const serialized = writeJson([input.type, input.model])
          const payload = Result.isSuccess(serialized)
            ? `${nonce}\0${serialized.success}`
            : `${nonce}\0unencodable\0${++seq}\0${input.type}`
          const key = refHash(payload)
          touch(key, input, clock.currentTimeMillisUnsafe())
          return key
        },
        get: (key) => {
          const found = kept.get(key)
          if (found === undefined) return undefined
          const now = clock.currentTimeMillisUnsafe()
          if (expired(found, now)) {
            kept.delete(key)
            return undefined
          }
          return touch(key, found.value, now)
        }
      })
    })
  )
