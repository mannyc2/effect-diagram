/**
 * The board's history beyond one edit a step (`Board.batch`, `mark`, `squashToMark`, `bailToMark`): a batch keeps
 * its edits as their own steps, as one, or as none; a mark names a place in the history a page can squash to (one
 * step for everything since) or bail to (everything since undone and forgotten).
 */
import * as Effect from "effect/Effect"
import * as SubscriptionRef from "effect/SubscriptionRef"
import { landLocked } from "./land.ts"
import { Batching, type History, type Live, mergeFrom, set, withLock } from "./live.ts"

/** Runs `effect` with the board's edits kept as `history` says; `mark` names the history before it. */
export const batch = <M, E, A, Err, R>(
  live: Live<M, E>,
  effect: Effect.Effect<A, Err, R>,
  options: { readonly history: History; readonly mark?: string | undefined }
): Effect.Effect<A, Err, R> =>
  Effect.gen(function*() {
    const outer = yield* Batching
    const start = live.done.length
    if (options.mark !== undefined) live.marks.set(options.mark, start)
    const out = yield* Effect.provideService(effect, Batching, [...outer, { live, history: options.history }])
    if (options.history === "squash") {
      yield* Effect.ignore(withLock(live, Effect.sync(() => mergeFrom(live, start))))
    }
    return out
  })

/** Names the history as it stands. */
export const mark = <M, E>(live: Live<M, E>, name: string): Effect.Effect<void> =>
  Effect.sync(() => void live.marks.set(name, live.done.length))

/** Everything since the mark `name` as one step; nothing when there is no such mark. */
export const squashToMark = <M, E>(live: Live<M, E>, name: string): Effect.Effect<void> =>
  Effect.ignore(withLock(
    live,
    Effect.sync(() => {
      const at = live.marks.get(name)
      if (at !== undefined) mergeFrom(live, at)
    })
  ))

/** Everything since the mark `name` undone and dropped (no redo); nothing when there is no such mark. */
export const bailToMark = <M, E>(live: Live<M, E>, name: string): Effect.Effect<void> =>
  Effect.ignore(withLock(
    live,
    Effect.gen(function*() {
      const at = live.marks.get(name)
      if (at === undefined) return
      while (live.done.length > at) {
        const last = live.done[live.done.length - 1]
        if (last === undefined) break
        yield* landLocked(live, last.target, last.undo, "undo", "bail", undefined, undefined, live.done)
      }
      live.marks.delete(name)
      const s = yield* SubscriptionRef.get(live.ref)
      yield* set(live, { canUndo: live.done.length > 0, canRedo: s.canRedo })
    })
  ))
