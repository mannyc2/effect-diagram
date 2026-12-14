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
 * A board is also a film's host and one of a film's cast (DESIGN-3 §15, §9 item 7): `page` reads its parts as the
 * page a line plans on, `host` adds its view as the screen and its pointer as the input, and `cast` draws it in a
 * film at any time, its drags replayed from their presses.
 *
 * Sources: d3 (session with SubscriptionRef, mailbox, PubSub, versioned patches, veto, restyle by patch, resize
 * re-forms), d2 (drag states drive gestures), d4 (snapshot for agents), s1 (the session), today's board (motion).
 *
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Film from "@effect-diagram/motion/Film"
import type * as Host from "@effect-diagram/motion/Host"
import type * as Page from "@effect-diagram/motion/Page"
import type * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import type * as Layer from "effect/Layer"
import type * as Option from "effect/Option"
import type * as Scope from "effect/Scope"
import * as Live from "./internal/board/board.ts"
import type { Board, Options, PageOptions, Recorded } from "./internal/board/boardTypes.ts"
import * as Casts from "./internal/board/cast.ts"
import type { CastOptions } from "./internal/board/cast.ts"
import * as Hosts from "./internal/board/host.ts"
import type { Landed } from "./internal/board/host.ts"

export type {
  Author,
  Board,
  Change,
  Event,
  Hosted,
  Input,
  Interaction,
  Options,
  PageOptions,
  Recorded,
  Size,
  Snapshot,
  State,
  ViewAdapter
} from "./internal/board/boardTypes.ts"
export type { CastOptions } from "./internal/board/cast.ts"
export type { Hlc } from "./internal/board/hlc.ts"
export type { Landed } from "./internal/board/host.ts"
export type { Entry } from "./internal/board/persistence.ts"
export { layerMemory as layerPersistenceMemory, Persistence } from "./internal/board/persistence.ts"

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

/**
 * A board's parts as a page (DESIGN-3 §15): each part's box and label, the top of each box a surface, the whole
 * scene in view, read again whenever the board's model or scene changes (an edit, a drop, a re-form), never on a
 * drag's frames. Under a `name`, a part is `name#key` (`flow#nodes/review`), as a page with several boards names them.
 *
 * @stability unstable
 */
export const page: <M>(board: Board<M>, options?: PageOptions) => Layer.Layer<Page.Page> = Hosts.page

/**
 * A board as a film's host (DESIGN-3 §15): its parts as the page (`page`), its view as the screen (each frame's
 * picture shown over the board, in the board's space, as `BoardView` draws it), and its pointer as the input. A grip
 * is `Down`, the held point each frame a `Move`, a drop `Up`, a press `Down` then `Up` (once a click), a hover a
 * `Move`; a contact with no point touches the middle of its part. A drop that names a part to land in is checked once
 * the board has handled it: where the board's model puts the part elsewhere (by its parent field), the drop fails with
 * a `HostError`, which a live line reports as `script/input` at its fact (§11). A board takes no typing and doesn't
 * scroll: those contacts fail.
 *
 * @stability unstable
 */
export const host: <M>(
  board: Board<M>,
  options?: PageOptions
) => Layer.Layer<Page.Page | Host.Screen | Host.Input> = Hosts.host

/**
 * A board as one of a film's cast (DESIGN-3 §9 item 7, §11), drawn under the lines acting on it: at any time, the
 * board as it shows then, answering those lines' inputs as `Film.perform` sends them to a host and a live board
 * answers `host`'s. A grip presses it, the part held is carried to its holder's point on each frame, the first move
 * past the slop starts the part's drag, and a drop lands what the drag shows through the board's checks and its
 * `accept`. A frame inside a drag is found by replaying the drag's own inputs from its press, at the film's frame
 * times, every render landed (`Drag.play`); a change of the state shown plays as the board plays it, sampled at the
 * film's time. The frames are worked out once, the first time one is asked for, so the film gives the same frame for
 * the same time in any order. The board starts as it stands when the cast is made, and is not changed by it.
 *
 * @stability unstable
 */
export const cast: <M, R>(
  board: Board<M>,
  acting: ReadonlyArray<Film.Cast<R>>,
  options?: CastOptions
) => Effect.Effect<Film.Cast<R>> = Casts.cast

/**
 * Where a board's model puts a part, against the part a drop named: inside it or not, and the part it is in, by the
 * part's parent field (a reference marked `parent`, which a drop into a part writes). None where the model doesn't
 * say. What `host`'s input checks a drop against, and what a page asks after a drop it made itself.
 *
 * @stability unstable
 */
export const landed: <M>(
  board: Board<M>,
  drop: { readonly part: string; readonly into: string }
) => Effect.Effect<Option.Option<Landed>> = Hosts.landed
