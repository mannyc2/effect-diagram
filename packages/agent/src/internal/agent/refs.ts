/** The in-memory `Refs` store: recent diagrams by salted content digest, a bounded LRU with an optional sliding TTL. */
import * as Digest from "@effect-diagram/doc/Digest"
import * as Cache from "effect/Cache"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Random from "effect/Random"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import { RefId, Refs, writeJson } from "./agentTypes.ts"
import type { RefsOptions } from "./agentTypes.ts"

const refHash = (payload: string): RefId =>
  RefId.make(Digest.of(payload, 0x811c9dc5) + Digest.of(payload, 0x9e3779b9) + Digest.ofLong(payload))

type Stored = { readonly type: string; readonly model: unknown }

/**
 * Refs in memory, the least recently used dropped past `capacity` (default 64, clamped `>= 1`). Each store's salt is
 * its `nonce`, else drawn from the fiber's `Random`: two stores drawn one after the other differ, and a store built
 * under a seeded `Random` gives the same refs on every run. A counter per store numbers what does not encode.
 *
 * An `effect/Cache` that is only set and read, never asked to look a ref up. It counts an entry's time from its last
 * `set`, so with a `ttlMs` a hit sets the entry again; without one a hit is the read alone.
 */
export const refs = (options?: RefsOptions): Layer.Layer<Refs> =>
  Layer.effect(
    Refs,
    Effect.gen(function*() {
      const nonce = options?.nonce ?? `${yield* Random.nextInt}-${yield* Random.nextInt}`
      const slides = options?.ttlMs !== undefined && globalThis.Number.isFinite(options.ttlMs) && options.ttlMs > 0
      const seq = yield* Ref.make(0)
      const kept = yield* Cache.make({
        lookup: (ref: RefId): Effect.Effect<Stored> => Effect.die(`Agent.refs looks no ref up: ${ref}`),
        capacity: options?.capacity !== undefined && globalThis.Number.isFinite(options.capacity)
          ? Math.max(1, Math.floor(options.capacity))
          : 64,
        timeToLive: slides ? Duration.millis(options.ttlMs) : Duration.infinity
      })
      return Refs.of({
        put: Effect.fnUntraced(function*(input) {
          const serialized = writeJson([input.type, input.model])
          const payload = Result.isSuccess(serialized)
            ? `${nonce}\0${serialized.success}`
            : `${nonce}\0unencodable\0${yield* Ref.updateAndGet(seq, Number.increment)}\0${input.type}`
          const key = refHash(payload)
          // `set` leaves a ref already kept at its old place in the order; reading it first makes it the latest used.
          yield* Cache.getSuccess(kept, key)
          yield* Cache.set(kept, key, input)
          return key
        }),
        get: Effect.fnUntraced(function*(key) {
          const found = Option.getOrUndefined(yield* Cache.getSuccess(kept, key))
          if (slides && found !== undefined) yield* Cache.set(kept, key, found)
          return found
        })
      })
    })
  )
