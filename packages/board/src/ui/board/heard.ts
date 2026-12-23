/**
 * What the board says aloud, as its view hears it (spec 04 §3.3, `A11y`): where the page gives the board no announcer,
 * the board speaks through its own (`A11y.layerRef` over a ref of the board's), and each new announcement comes on its
 * adapter's `changes`. One `UiAtom.family` over the adapter, as `Seen` is: a member's value is the latest announcement
 * heard since a reader began to read it, none before, so a view mounted again says nothing stale. Where the page's
 * announcer speaks, the view hears nothing: the board's words are said once, by the page's.
 */
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { UiAtom } from "effect/ui"
import type * as A11y from "../../internal/board/a11y.ts"
import { followed } from "./seen.ts"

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
 * What the board says, as its view hears it: `reads: { heard: { provider: Heard, select: (_, props) => props.adapter,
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
