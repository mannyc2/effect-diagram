/**
 * A board is a live diagram session, headless: state in a SubscriptionRef, an unbounded mailbox that never drops a
 * pointer event, a PubSub of events, and a stream of frames. Every change, to the model or to the look, is a Patch;
 * undo applies the inverse; the page may veto any change before it lands.
 *
 * The session needs no DOM and no Effect UI, so it lives outside `effect-diagram/ui`, which renders it
 * (`BoardView`); `TestSession` in `effect-diagram/testing` drives it on the TestClock, through `makeRecorded`.
 *
 * Keyboard: with nothing held, the arrow keys, Tab/Shift+Tab, Home and End walk the parts that move, in order
 * (nodes and groups before lines), and stop at an end. Space or Enter picks the part up; then the arrows go to the
 * next target in their direction (a `vary` is nudged by its step, five times with Shift), Space drops and Escape
 * cancels.
 *
 * A pointer drag past the 3 px slop starts a `Drag.start` session in a child scope of the board, with the type's
 * drags and the page's `drag` over them. Its frames are the board's while it lasts, a change of state playing from
 * the scene on screen; a release drops through `accept` like any edit and the drop travels to its place, and Escape
 * or a pointer cancel puts the live state back, the part travelling home. Changes play for 200 ms on the Clock (a
 * page or a test that keeps the clock steps them), in their reduced form for a reader who asks for less motion. A
 * type whose target plays a change as its own move (`Drag.Target.move`, a character's manner) plays a switch of
 * state, a drop and the way home as that move instead, for as long as the move lasts; the pointer, moving a `vary`
 * or a `between`, cuts it.
 *
 * Sources: d3 (session with SubscriptionRef, mailbox, PubSub, versioned patches, veto, restyle by patch, resize
 * re-forms), d2 (drag states drive gestures), d4 (snapshot for agents), s1 (the session), today's board (motion).
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as Live from "./internal/board/board.ts"
import type { Board, Options, Recorded } from "./internal/board/boardTypes.ts"

export type {
  Author,
  Board,
  Change,
  Event,
  Input,
  Interaction,
  Options,
  Recorded,
  Size,
  Snapshot,
  State
} from "./internal/board/boardTypes.ts"

/** A board for a model; it lives as long as the scope. */
export const make =
  <M, E>(diagram: Diagram.Diagram<M, E>) =>
  (model: M, options: Options<M> = {}): Effect.Effect<Board<M>, never, Scope.Scope | Text.TextMetrics> =>
    Live.make(diagram, model, options).pipe(Effect.map((live) => live.board))

/**
 * A board for a model that keeps a log of every event it tells and every frame it shows, and can wait until it is
 * idle: for a harness that drives it as a hand would (`TestSession`, `TestBoard`), or a recording of a session. A page
 * wants `make`, which keeps no log. It lives as long as the scope.
 *
 * @stability unstable
 */
export const makeRecorded =
  <M, E>(diagram: Diagram.Diagram<M, E>) =>
  (model: M, options: Options<M> = {}): Effect.Effect<Recorded<M>, never, Scope.Scope | Text.TextMetrics> =>
    Live.makeRecorded(diagram, model, options)
