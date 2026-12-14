/** The board's types, shared by `Board` and its session (`./board.ts`); `Board` re-exports them. */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Drag from "@effect-diagram/drag/DragV1"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import type * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import type { Hlc } from "./hlc.ts"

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
  /** Applies a patch to the look, checked by `Look.Schema`; repaints without layout when it can. */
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
  /**
   * What a view reads of the board (`ViewAdapter`): a field of the board, so a copy of a board, or a wrapper that
   * forwards its fields, is viewed as the board is.
   */
  readonly viewAdapter: ViewAdapter
}

/**
 * The board's own live context, opaque outside the board: what a film's cast of the board replays its drags in.
 */
export interface Hosted {
  readonly _tag: "BoardHosted"
}

/**
 * What a view reads of a board besides its streams: the board's state as it stands, the scene on screen, every
 * change, the picture a film shows over the board, what moves, and what presses cost.
 */
export interface ViewAdapter {
  /** The board's state as it stands. */
  readonly state: () => State<unknown>
  /** The scene on screen: the last frame shown. */
  readonly onScreen: () => Scene.Scene
  /** Every change of state, every frame, and every picture a film shows over the board. */
  readonly changes: Stream.Stream<unknown>
  /** The picture a film shows over the board, on its host's screen (`Board.host`): none until one is shown. */
  readonly shown: () => Scene.Scene | undefined
  /** Shows a film's picture over the board. */
  readonly show: (picture: Scene.Scene) => Effect.Effect<void>
  /** Waits until every input offered so far is handled. */
  readonly handled: Effect.Effect<void>
  /** Calls `f` with the board's type, model and look and the text metrics it measures with (every form, no width). */
  readonly drawing: <A>(
    f: <M, E>(
      diagram: Diagram.Diagram<M, E>,
      model: M,
      look: Look.Look,
      services: Context.Context<Text.TextMetrics>
    ) => A
  ) => A
  /** Whether a part moves, pressed at its centre. */
  readonly moves: (part: string) => boolean
  /** Whether a press pins any part (`Options.pin`). */
  readonly pin: boolean
  /** What presses cost so far: the draws run, and the states the last press reached. */
  readonly cost: () => { readonly draws: number; readonly reached: number }
  /** The board's own live context (`Hosted`). */
  readonly hosted: Hosted
}

/**
 * A board that keeps a log of what it showed and told, and says when it is idle (`Board.makeRecorded`): what a harness
 * that drives it as a hand would (`TestSession`, `TestBoard`) reads besides the board's own streams.
 *
 * @stability unstable
 */
export interface Recorded<M> {
  /** The board itself, as `make` gives it. */
  readonly board: Board<M>
  /**
   * Waits until the board is idle: every input handled, a drag's renders landed, and a transition that plays waiting
   * for its next frame. It confirms twice, yielding between, so fibers just forked have run to where they wait; a
   * board busy past 100,000 rounds is a defect.
   */
  readonly settle: Effect.Effect<void>
  /** Every event told so far, oldest first. */
  readonly events: Effect.Effect<ReadonlyArray<Event>>
  /** Every frame shown so far, oldest first. */
  readonly frames: Effect.Effect<ReadonlyArray<Scene.Scene>>
}

/**
 * How a board names its parts on a page (`Board.page`, `Board.host`, `Board.cast`).
 * @stability unstable
 */
export interface PageOptions {
  /** The board's name on the page: its parts are `name#key` (`flow#nodes/review`). With none, a part is its key. */
  readonly name?: string | undefined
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

// ── The document (internal to the board: `Board` does not export these) ──────────────────────────────────────────

/** One undo step, named by `id`: ids only grow, and trimming the oldest steps never renumbers the rest. */
export interface HistoryEntry {
  readonly id: number
  readonly target: "model" | "look"
  readonly patch: Patch.Patch
  /** The patch that puts it back. */
  readonly inverse: Patch.Patch
  readonly by: Author
}

/**
 * The undo and redo stacks and the marks. A mark holds the id the next entry would take when it was set, so "since the
 * mark" is every kept entry with an id at or past it, whatever was trimmed or squashed before it.
 */
export interface History {
  readonly done: ReadonlyArray<HistoryEntry>
  readonly undone: ReadonlyArray<HistoryEntry>
  readonly marks: ReadonlyMap<string, number>
  /** The id the next entry takes. */
  readonly next: number
}

/** What one commit replaces, in the board's one `TxRef<BoardDoc<M>>`. */
export interface BoardDoc<M> {
  readonly model: M
  readonly look: Look.Look
  readonly version: number
  readonly hlc: Hlc
  readonly history: History
}
