/**
 * Where a board keeps its commits (`Board.Persistence`): each edit, model or look, with its time on the replica's
 * hybrid logical clock, appended as it lands; and every entry kept, in clock order, then each new one as it comes.
 * `layerMemory` keeps them in memory; `@effect-diagram/board/EventLog` keeps them in an Effect event log.
 */
import type * as Patch from "@effect-diagram/doc/Patch"
import * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as PubSub from "effect/PubSub"
import * as Ref from "effect/Ref"
import * as Stream from "effect/Stream"
import * as Hlc from "../../Hlc.ts"

/** One kept edit: its clock time, its patch, and whether it changed the model or the look. */
export interface Entry {
  readonly hlc: Hlc.Hlc
  readonly patch: Patch.Patch
  readonly target: "model" | "look"
}

/** What a store of commits does: keep one, and tell every one kept, then each new one. */
export interface PersistenceService {
  readonly append: (entry: Entry) => Effect.Effect<void>
  readonly entries: Stream.Stream<Entry>
}

/** Where a board keeps its commits, when the host provides one. */
export class Persistence extends /*#__PURE__*/ Context.Service<Persistence, PersistenceService>()(
  "~effect-diagram/board/Persistence"
) {}

/** Entries in clock order (`Hlc.Order`). */
const byClock = (entries: ReadonlyArray<Entry>): ReadonlyArray<Entry> =>
  Array.sort(entries, (a: Entry, b: Entry) => Hlc.Order(a.hlc, b.hlc))

/** A store in memory: every entry kept, in clock order, then each one appended after the stream starts. */
export const layerMemory: Layer.Layer<Persistence> = /*#__PURE__*/ Layer.effect(
  Persistence,
  Effect.gen(function*() {
    const kept = yield* Ref.make<ReadonlyArray<Entry>>([])
    const fresh = yield* PubSub.unbounded<Entry>()
    return Persistence.of({
      append: (entry) => Effect.andThen(Ref.update(kept, (all) => [...all, entry]), PubSub.publish(fresh, entry)),
      entries: Stream.unwrap(Effect.map(Ref.get(kept), (all) => Stream.fromIterable(byClock(all)))).pipe(
        Stream.concat(Stream.fromPubSub(fresh))
      )
    })
  })
)
