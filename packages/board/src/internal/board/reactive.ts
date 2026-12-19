/**
 * What a board tells a host's `Reactivity` (`effect/reactivity/Reactivity`, read optionally as the board is made): which
 * parts of it a write changed, so a query of the page's own runs again when what it read moved. `live.ts`'s `write`, the
 * one place the state is published, works the keys out under the state's lock (`changed`) and invalidates them once the
 * state shows the change, all that one write changed in one call.
 *
 * The keys are flat strings, `board:model`, `board:look`, `board:camera` and `board:history`, each the one a listener
 * on the record `{ board: ["model"] }` (or `["board:model"]`) takes. Neither `{ board: ["model"] }` nor
 * `["board", "model"]` may be what is invalidated: `Reactivity` reads a record's name (`board`) as a key of its own, which
 * every record listener on the board takes, so a camera's move would run the model's queries. The boards of one
 * `Reactivity` share the keys.
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Option from "effect/Option"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as Ref from "effect/Ref"
import type { History, HistoryEntry, State } from "./boardTypes.ts"

/** The key of a part of a board. */
type Key = `board:${"model" | "look" | "camera" | "history"}`

/** A host's `Reactivity`, and the history the board last told it of: no state holds one. */
export interface Reactive {
  readonly service: Reactivity.Reactivity
  readonly told: Ref.Ref<History>
}

/** The parts of a state a key names, beside the history. */
type Parts = Pick<State<unknown>, "model" | "look" | "camera">

const sameSteps = /*#__PURE__*/ Array.makeEquivalence<HistoryEntry>((a, b) => a === b)

/** Whether two histories keep the same undo and redo steps: a mark set or forgotten changes neither. */
const sameHistory = (a: History, b: History): boolean =>
  a === b || (sameSteps(a.done, b.done) && sameSteps(a.undone, b.undone))

/** The host's `Reactivity` for a board that starts at `history`; none without one, and the board tells nothing. */
export const reactiveOf = (history: History): Effect.Effect<Reactive | undefined> =>
  Effect.flatMap(
    Effect.serviceOption(Reactivity.Reactivity),
    Option.match({
      onNone: () => Effect.undefined,
      onSome: (service) => Effect.map(Ref.make(history), (told) => ({ service, told }))
    })
  )

/**
 * The keys of what a write changed, by value: a model written over with its equal runs no query again. The history is
 * told as of now, so each change of it is in one write's keys alone (`write` holds the state's lock).
 */
export const changed = (
  reactive: Reactive,
  before: Parts,
  now: Parts,
  history: History
): Effect.Effect<ReadonlyArray<Key>> =>
  Effect.map(Ref.getAndSet(reactive.told, history), (was) => {
    const keys: Array<Key> = []
    if (!Equal.equals(before.model, now.model)) keys.push("board:model")
    if (!Equal.equals(before.look, now.look)) keys.push("board:look")
    if (!Equal.equals(before.camera, now.camera)) keys.push("board:camera")
    if (!sameHistory(was, history)) keys.push("board:history")
    return keys
  })

/** Invalidates the keys at once: none, nothing. */
export const invalidated = (reactive: Reactive, keys: ReadonlyArray<Key>): Effect.Effect<void> =>
  keys.length === 0 ? Effect.void : reactive.service.invalidate(keys)
