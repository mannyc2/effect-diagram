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
import type * as A11y from "../../internal/board/a11y.ts"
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

/**
 * The board as it stands: what a view draws from, read once.
 * @stability experimental
 */
export const seenOf = (adapter: Viewed): Seen => ({
  state: adapter.state.value,
  onScreen: adapter.onScreen(),
  shown: adapter.shown()
})

/**
 * An Atom for each adapter: `first` as a reader begins to read it, then each value of `next` while one reads it.
 * `UiAtom.family` asks the same Atom for the same argument, so each is kept by its adapter. Benign memo (PAT-19): a pure
 * function of its key, so a copy or a proxy of the key only misses the cache and reads the same board through its own.
 * @stability unstable
 */
const followed = <A>(
  first: (adapter: Viewed) => A,
  next: (adapter: Viewed) => Stream.Stream<A>
): (adapter: Viewed) => Atom.Atom<A> => {
  const atoms = new WeakMap<Viewed, Atom.Atom<A>>()
  return (adapter) =>
    memo(atoms, adapter, () =>
      Atom.readable((get) => {
        get.addFinalizer(
          Effect.runCallback(Stream.runForEach(next(adapter), (a) => Effect.sync(() => get.setSelf(a))))
        )
        return first(adapter)
      }))
}

const isSeen = (u: unknown): u is Seen => Predicate.hasProperty(u, "state") && Predicate.hasProperty(u, "onScreen")

/**
 * The board as its view and plugins read it: `reads: { board: { provider: Seen, select: (_, props) => props.adapter } }`.
 * Its readers take an `AtomRegistry` from their services (`provided`).
 * @stability experimental
 */
export const Seen = /*#__PURE__*/ UiAtom.family(
  /*#__PURE__*/ followed(seenOf, (adapter) => Stream.map(adapter.changes, () => seenOf(adapter))),
  {
    name: "effect-diagram/BoardView/board",
    schema: /*#__PURE__*/ Schema.declare(isSeen, { expected: "the board as seen" })
  }
)

/** An announcement among the board's changes: its words, level, key and time. */
const isAnnouncement = (u: unknown): u is A11y.Announcement =>
  Predicate.hasProperty(u, "message") && Predicate.hasProperty(u, "level") && Predicate.hasProperty(u, "key") &&
  Predicate.hasProperty(u, "at")

/** An announcement, as the view's log writes it. */
const Announcement = /*#__PURE__*/ Schema.Struct({
  message: Schema.String,
  level: /*#__PURE__*/ Schema.Literals(["polite", "assertive"]),
  key: Schema.String,
  at: Schema.Finite
})

/**
 * What the board says aloud, as its view hears it (spec 04 §3.3, `A11y`): where the page gives the board no announcer,
 * the board speaks through its own (`A11y.layerRef` over a ref of the board's), and each new announcement comes on its
 * adapter's `changes`. A member's value is the latest heard since a reader began to read it, none before, so a view
 * mounted again says nothing stale. Where the page's announcer speaks, the view hears nothing. `reads: { heard: { provider: Heard, select: (_, props) => props.adapter,
 * onChange } }`. Its readers take an `AtomRegistry` from their services, as `Seen`'s do.
 * @stability experimental
 */
export const Heard = /*#__PURE__*/ UiAtom.family(
  /*#__PURE__*/ followed<A11y.Announcement | undefined>(
    () => undefined,
    (adapter) => Stream.filter(adapter.changes, isAnnouncement)
  ),
  {
    name: "effect-diagram/BoardView/heard",
    schema: /*#__PURE__*/ Schema.UndefinedOr(Announcement)
  }
)
