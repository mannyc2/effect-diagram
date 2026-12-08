/**
 * A board is a live diagram session, headless: state in a SubscriptionRef, an unbounded mailbox that never drops a
 * pointer event, a PubSub of events, and a stream of frames. Every change, to the model or to the look, is a Patch;
 * undo applies the inverse; the page may veto any change before it lands.
 *
 * The session needs no DOM and no Effect UI, so it lives outside `effect-diagram/ui`, which renders it
 * (`BoardView`); `TestSession` in `effect-diagram/testing` drives it on the TestClock.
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
 * page or a test that keeps the clock steps them), in their reduced form for a reader who asks for less motion.
 *
 * Sources: d3 (session with SubscriptionRef, mailbox, PubSub, versioned patches, veto, restyle by patch, resize
 * re-forms), d2 (drag states drive gestures), d4 (snapshot for agents), s1 (the session), today's board (motion).
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import type * as Diagram from "./Diagram.ts"
import type * as Drag from "./Drag.ts"
import * as Live from "./internal/board/board.ts"
import type * as Look from "./Look.ts"
import type * as Patch from "./Patch.ts"
import type * as Problem from "./Problem.ts"
import type * as Scene from "./Scene.ts"
import type * as Text from "./Text.ts"

/** Who made a change: `"user"`, `"agent:<name>"`, `"fix"`, or `"undo"`. */
export type Author = "user" | `agent:${string}` | "fix" | "undo"

/** Mutually exclusive pointer/keyboard interaction state of the board. */
export type Interaction =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Hover"; readonly part: string }
  | { readonly _tag: "Dragging"; readonly part: string; readonly frame: Drag.Frame }

/** Proposed model or look change handed to `Options.accept`. */
export type Change<M> =
  | { readonly target: "model"; readonly patch: Patch.Patch; readonly by: Author; readonly next: M }
  | { readonly target: "look"; readonly patch: Patch.Patch; readonly by: Author; readonly next: Look.Look }

export interface State<M> {
  readonly model: M
  readonly look: Look.Look
  readonly width: number | undefined
  readonly version: number
  readonly scene: Scene.Scene
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly selection: ReadonlyArray<string>
  /** Mutually exclusive hover / drag / idle state. */
  readonly interaction: Interaction
  readonly canUndo: boolean
  readonly canRedo: boolean
}

export type Event =
  | { readonly _tag: "Edited"; readonly version: number; readonly patch: Patch.Patch; readonly by: Author }
  | { readonly _tag: "Restyled"; readonly version: number; readonly patch: Patch.Patch; readonly by: Author }
  | {
    readonly _tag: "Refused"
    readonly patch: Patch.Patch
    readonly problems: ReadonlyArray<Problem.Problem>
    readonly by: Author
  }
  | { readonly _tag: "Drawn"; readonly version: number; readonly provisional: boolean }
  /** The part under the mouse changed: told once per change. */
  | { readonly _tag: "Hovered"; readonly part: string | undefined }

/** A pointer or key event in scene coordinates. */
export type Input =
  | { readonly _tag: "Down" | "Move" | "Up" | "Cancel"; readonly at: Scene.Point; readonly pointer: number }
  | {
    readonly _tag: "Key"
    readonly key:
      | "Space"
      | "Enter"
      | "Escape"
      | "ArrowUp"
      | "ArrowDown"
      | "ArrowLeft"
      | "ArrowRight"
      | "Tab"
      | "Home"
      | "End"
    /** With Shift, an arrow nudges a `vary` five steps and Tab walks backward. */
    readonly shift?: boolean | undefined
  }

/** What an agent sees when it looks. */
export interface Snapshot {
  readonly model: unknown
  readonly version: number
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly description: string
  readonly svg: string
}

/** A part's size as the page measured it (a card's own content), in CSS px. */
export interface Size {
  readonly width?: number | undefined
  readonly height?: number | undefined
}

export interface Board<M> {
  readonly state: SubscriptionRef.SubscriptionRef<State<M>>
  /** One scene per frame: edits, drops and re-forms transition from the scene on screen. */
  readonly frames: Stream.Stream<Scene.Scene>
  readonly events: Stream.Stream<Event>
  /** Applies a patch made against `base`; resolves with the new version when drawn. */
  readonly edit: (
    patch: Patch.Patch,
    options?: { readonly base?: number | undefined; readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  /** Applies a patch to the look, checked by `Look.schema`; repaints without layout when it can. */
  readonly restyle: (
    patch: Patch.Patch,
    options?: { readonly base?: number | undefined; readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  readonly undo: Effect.Effect<void>
  readonly redo: Effect.Effect<void>
  readonly select: (ids: ReadonlyArray<string>) => Effect.Effect<void>
  /** Feeds a pointer or key event to the drag fold; never dropped, never blocks. */
  readonly input: (event: Input) => Effect.Effect<void>
  /**
   * The box changed: re-forms for the new width, each card at least as big as the page measured it (by part key);
   * a newer size interrupts the stale layout.
   */
  readonly resize: (width: number, sizes?: Readonly<Record<string, Size>>) => Effect.Effect<void>
  readonly snapshot: Effect.Effect<Snapshot>
}

export interface Options<M> {
  readonly look?: Look.Look | undefined
  /**
   * The room in CSS px. A page that knows its column passes it, and the server ships that form; with none,
   * `BoardView` writes every form and starts in the one for the box it measures, so nothing re-forms on load.
   */
  readonly width?: number | undefined
  readonly animate?: boolean | undefined
  /** Transitions in their reduced form (`Motion.reduced`, R-CHAR-36): pass the platform's preference, or force it. */
  readonly reduced?: boolean | undefined
  readonly history?: number | undefined
  /**
   * A press pins any part, as the selection, a part that does not move too; a second press, Escape or the ground
   * lets it go. Off by default: a press selects only a part that moves.
   */
  readonly pin?: boolean | undefined
  /** The page's drags over the type's: compose, override or replace the generated specs. */
  readonly drag?: Drag.Override<M> | undefined
  /** The page's veto, run before any change lands; a refusal is a `Refused` event. */
  readonly accept?: ((change: Change<M>) => Effect.Effect<boolean>) | undefined
}

/** A board for a model; it lives as long as the scope. */
export const make =
  <M, E>(diagram: Diagram.Diagram<M, E>) =>
  (model: M, options: Options<M> = {}): Effect.Effect<Board<M>, never, Scope.Scope | Text.TextMetrics> =>
    Live.make(diagram, model, options).pipe(Effect.map((live) => live.board))
