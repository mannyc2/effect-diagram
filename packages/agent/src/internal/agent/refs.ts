/** The in-memory `Refs` store: recent diagrams by salted content digest, a bounded LRU with an optional sliding TTL. */
import * as Digest from "@effect-diagram/doc/Digest"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Random from "effect/Random"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { RefId, Refs } from "./agentTypes.ts"
import type { RefsOptions } from "./agentTypes.ts"

const writeJson = /*#__PURE__*/ Schema.encodeUnknownResult(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))

const refHash = (payload: string): RefId =>
  RefId.make(Digest.of(payload, 0x811c9dc5) + Digest.of(payload, 0x9e3779b9) + Digest.ofLong(payload))

/** How many stores this process has made: each store's salt, so two stores never give one diagram the same ref. */
// pattern-exception: PAT-14 — a count over the whole process by design: it keeps two stores' refs apart even where their Random is seeded alike
// oxlint-disable-next-line effect-diagram/no-module-let
let storeSeq = 0

type Stored = { readonly type: string; readonly model: unknown }
type Entry = { readonly value: Stored; readonly at: number }

/** Refs in memory, the least recently used dropped past `capacity` (default 64, clamped `>= 1`). */
export const refs = (options?: RefsOptions): Layer.Layer<Refs> =>
  Layer.effect(
    Refs,
    Effect.gen(function*() {
      const clock = yield* Clock.Clock
      const nonce = options?.nonce ?? `${++storeSeq}-${yield* Random.nextInt}-${yield* Random.nextInt}`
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
