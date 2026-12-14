/**
 * How the board reaches its view and its plugins: one `UiAtom.family` over the board's view adapter (spec 04 §3.3, in
 * place of v1's change counter in the Model). A reader picks its member by the adapter in its props; the member's
 * value is what the view draws from (the state, the scene on screen and a film's picture over it), read again at every
 * change of the board (`ViewAdapter.changes`: the state's, each frame and each picture). Nothing of it is serialized:
 * a server render reads the board it is given, and hydration ships only the Models.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Effect from "effect/Effect"
import type * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import { Atom } from "effect/reactivity"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { UiAtom } from "effect/ui"
import type * as Board from "../../Board.ts"
import { memo } from "../memo.ts"

/**
 * What the view reads of a board's adapter (`Board.ViewAdapter`), whatever the board's model: the members that name no
 * model, and the state as it stands (its `SubscriptionRef`'s value).
 */
export interface Viewed extends Omit<Board.ViewAdapter<unknown>, "state" | "snapshot"> {
  readonly state: { readonly value: Board.State<unknown> }
}

/** A view adapter, as the view's props declare it: any value with the adapter's state and dispatch. */
export const isViewed = (u: unknown): u is Viewed =>
  Predicate.hasProperty(u, "state") && Predicate.hasProperty(u, "dispatch") && Predicate.hasProperty(u, "changes")

/** The props field of a board's view adapter, never serialized. */
export const ViewedSchema = /*#__PURE__*/ Schema.declare(isViewed, { expected: "Board.ViewAdapter" })

/** What a reader sees of the board at a change: the state, the scene on screen and a film's picture over it. */
export interface Seen {
  readonly state: Board.State<unknown>
  readonly onScreen: Scene.Scene
  readonly shown: Option.Option<Scene.Scene>
}

const seenOf = (adapter: Viewed): Seen => ({
  state: adapter.state.value,
  onScreen: adapter.onScreen(),
  shown: adapter.shown()
})

// Benign memo (PAT-19): a pure function of its key, so a copy or a proxy of the key only misses the cache and reads
// the same board through its own member. `UiAtom.family` asks the same Atom for the same argument.
const atoms = /*#__PURE__*/ new WeakMap<Viewed, Atom.Atom<Seen>>()

/** The member for an adapter: read now, and again at every change while a reader reads it. */
const atomOf = (adapter: Viewed): Atom.Atom<Seen> =>
  memo(atoms, adapter, () =>
    Atom.readable((get) => {
      get.addFinalizer(
        Effect.runCallback(Stream.runForEach(adapter.changes, () => Effect.sync(() => get.setSelf(seenOf(adapter)))))
      )
      return seenOf(adapter)
    }))

const isSeen = (u: unknown): u is Seen => Predicate.hasProperty(u, "state") && Predicate.hasProperty(u, "onScreen")

/**
 * The board as its view and plugins read it: `reads: { board: { provider: Seen, select: (_, props) => props.adapter } }`.
 * Its readers take an `AtomRegistry` from their services (`provided`).
 * @stability experimental
 */
export const Seen = /*#__PURE__*/ UiAtom.family(atomOf, {
  name: "effect-diagram/BoardView/board",
  schema: /*#__PURE__*/ Schema.declare(isSeen, { expected: "the board as seen" })
})
