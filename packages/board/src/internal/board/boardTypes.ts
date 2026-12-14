/**
 * The board's types, shared by `Board` and its session (`./board.ts`); `Board` re-exports the public ones. They hold
 * to contract C4 (`test/contracts/board.ts`) but where the board's drags still run on `DragV1`: `Interaction`,
 * `Input` and `Options.drag` stay v1's until the lane that moves the board's drags to `Drag` (`Options.target`,
 * `Interaction.preview`).
 */
import type * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as DragSample from "@effect-diagram/drag/Drag"
import type * as Drag from "@effect-diagram/drag/DragV1"
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Optic from "effect/Optic"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import type { Hlc } from "./hlc.ts"

/** A board's brand, its own field (`Board.isBoard`). */
export const TypeId = "~effect-diagram/board/Board" as const
export type TypeId = typeof TypeId

/** Who made a change: `"user"`, `"agent:<name>"`, `"fix"`, or `"undo"`. */
export type Author = "user" | `agent:${string}` | "fix" | "undo"

/** What the board's pointer is doing: nothing, hovering a part, or dragging one (v1's drag frame). */
export type Interaction =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Hover"; readonly part: string }
  | { readonly _tag: "Dragging"; readonly part: string; readonly frame: Drag.Frame }

/** A proposed change, handed to `Options.accept`. */
export type Change<M> =
  | { readonly target: "model"; readonly patch: Patch.Patch; readonly by: Author; readonly next: M }
  | { readonly target: "look"; readonly patch: Patch.Patch; readonly by: Author; readonly next: Look.Look }

/** The page's answer to a change: it lands, or it is refused for a reason (a `Refused` event). */
export type AcceptResult = { readonly _tag: "Accept" } | { readonly _tag: "Reject"; readonly reason: string }

export type Event =
  | {
    readonly _tag: "Edited"
    readonly version: number
    readonly hlc: Hlc
    readonly patch: Patch.Patch
    readonly by: Author
  }
  | {
    readonly _tag: "Restyled"
    readonly version: number
    readonly hlc: Hlc
    readonly patch: Patch.Patch
    readonly by: Author
  }
  | {
    readonly _tag: "Refused"
    readonly patch: Patch.Patch
    readonly problems: ReadonlyArray<Problem.Problem>
    readonly by: Author
  }
  | { readonly _tag: "Drawn"; readonly version: number; readonly provisional: boolean }
  /** The part under the mouse changed: told once per change. */
  | { readonly _tag: "Hovered"; readonly part: Option.Option<string> }

/** A pointer or key event in scene coordinates (v1's, which the board's `DragV1` drags read). */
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

/**
 * The stage's input (contract C4's `Stage.Input`), which a page's tools step on. The board takes v1's `Input` until
 * its drags move to `Drag`; these are here for `Options.tools`, typed as the contract has them, until `Stage` is built.
 */
export type ToolInput =
  | {
    readonly _tag: "Down" | "Move" | "Up" | "Cancel"
    readonly sample: DragSample.PointerSample
    readonly pointer: number
  }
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
      | "+"
      | "="
      | "-"
      | "0"
    readonly shift?: boolean | undefined
  }
  | {
    readonly _tag: "Wheel"
    readonly at: Scene.Point
    readonly deltaX: number
    readonly deltaY: number
    readonly ctrl?: boolean | undefined
  }
  | { readonly _tag: "Pinch"; readonly at: Scene.Point; readonly scale: number }

/** A tool's chart once started (contract C4's `Stage.Running`). */
export interface Running {
  readonly id: string
  readonly path: ReadonlyArray<string>
  readonly step: (input: ToolInput) => Running
}

/** A page's tool (contract C4's `Stage.Tool`): kept in `Options.tools`, which the stage's lane wires. */
export interface Tool {
  readonly id: string
  readonly start: () => Running
}

/** How the camera moves: the zooms the keys step through, its bounds, and what a wheel does. */
export interface CameraOptions {
  readonly zoomSteps?: ReadonlyArray<number> | undefined
  readonly minZoom?: number | undefined
  readonly maxZoom?: number | undefined
  readonly wheelBehavior?: "zoom" | "pan" | "none" | undefined
}

/** The board as a view reads it, published after each commit and each frame (the document is the `TxRef`'s). */
export interface State<M> {
  readonly model: M
  readonly look: Look.Look
  readonly scene: Scene.Scene
  readonly camera: Camera.Camera
  /** Mutually exclusive hover / drag / idle state. */
  readonly interaction: Interaction
  readonly selection: ReadonlyArray<string>
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly version: number
  readonly hlc: Hlc
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly width: number | undefined
}

/** What an agent sees when it looks. */
export interface Snapshot<M> {
  readonly version: number
  readonly svg: string
  readonly model: M
  readonly description: string
  readonly problems: ReadonlyArray<Problem.Problem>
}

/** A part's size as the page measured it (a card's own content), in CSS px. */
export type Size = Partial<Scene.Size>

/**
 * What a view reads of a board, as a public field: a copy of a board, or a wrapper that forwards its fields, is viewed
 * as the board is. Contract C4's members, and two a view needs that name no model: `changes`, which it redraws on,
 * and `forms`, which it draws given no width.
 */
export interface ViewAdapter<M> {
  readonly state: SubscriptionRef.SubscriptionRef<State<M>>
  readonly frames: Stream.Stream<Scene.Scene>
  /** The scene on screen: the last frame shown. Plain, for a view's render. */
  readonly onScreen: () => Scene.Scene
  readonly dispatch: (input: Input) => Effect.Effect<void>
  readonly resize: (width: number, sizes?: Readonly<Record<string, Size>>) => Effect.Effect<void>
  readonly snapshot: Effect.Effect<Snapshot<M>>
  /** Whether the part keyed `part` moves, pressed at its centre. Plain. */
  readonly moves: (part: string) => boolean
  /** Whether a press pins any part (`Options.pin`). */
  readonly pin: boolean
  /** The picture a film shows over the board (`host`); none until one is shown. Plain. */
  readonly shown: () => Option.Option<Scene.Scene>
  /** Every change of the state, every frame, and every picture a film shows over the board, from when it is read. */
  readonly changes: Stream.Stream<unknown>
  /**
   * The board's every form for the model and look it stands at, each from the width it starts at: what a view given
   * no width draws until it measures its box. Plain, for a view's render.
   */
  readonly forms: () => ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
}

/**
 * A rule that keeps two parts in step: after an edit, `react` says what to change so it holds again, or none. The
 * board lands each reaction with the edit, in the same commit and the same undo step.
 */
export interface Binding<M> {
  readonly type: string
  readonly from: Part.Ref
  readonly to: Part.Ref
  readonly gap?: number | undefined
  readonly react: (model: M, changed: Part.Ref) => Option.Option<Patch.Patch>
}

export interface Options<M, R = never> {
  readonly bindings?: ReadonlyArray<Binding<M>> | undefined
  /** A page's tools, kept for the stage's lane to wire. */
  readonly tools?: ReadonlyArray<Tool> | undefined
  /** How the camera moves, kept for the stage's lane to wire. */
  readonly camera?: CameraOptions | undefined
  /** The page's veto, run before any change lands and outside the commit: it may read services and wait. */
  readonly accept?: ((change: Change<M>) => Effect.Effect<AcceptResult, never, R>) | undefined
  readonly look?: Look.Look | undefined
  /**
   * The room in CSS px. A page that knows its column passes it, and the server ships that form; with none,
   * `BoardView` writes every form and starts in the one for the box it measures, so nothing re-forms on load.
   */
  readonly width?: number | undefined
  /** Undo steps kept (100); older ones are trimmed, and marks survive it (they name entries by id). */
  readonly history?: number | undefined
  readonly animate?: boolean | undefined
  /**
   * A press pins any part, as the selection, a part that does not move too; a second press, Escape or the ground
   * lets it go. Off by default: a press selects only a part that moves.
   */
  readonly pin?: boolean | undefined
  /** This replica's id on the clock (`Hlc`); a fresh one when absent. */
  readonly replica?: string | undefined
  /** The page's drags over the type's (v1's, until `Options.target`): compose, override or replace them. */
  readonly drag?: Drag.Override<M> | undefined
}

/** How a batch keeps its edits: each its own undo step (`record`), one step (`squash`), or none (`ignore`). */
export interface BatchOptions {
  readonly history: "record" | "ignore" | "squash"
  /** A mark set on the history as it stands before the batch (`mark`). */
  readonly mark?: string | undefined
}

export interface Board<M> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly state: SubscriptionRef.SubscriptionRef<State<M>>
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  readonly events: Stream.Stream<Event>
  /** One scene per frame: edits, drops and re-forms transition from the scene on screen. */
  readonly frames: Stream.Stream<Scene.Scene>
  readonly viewAdapter: ViewAdapter<M>
  /** A patch made against `base` (absent: the document now); resolves with the new version once drawn. */
  readonly edit: (
    patch: Patch.Patch,
    options?: { readonly base?: number | undefined; readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  /** The model as `f` makes it from the document now, as a patch (`differ`); tried again on a newer document. */
  readonly update: (
    f: (model: M) => M,
    options?: { readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  /** `update` through an optic: the part it focuses as `f` makes it; nothing where it focuses none. */
  readonly modify: <A>(
    optic: Optic.Optional<M, A>,
    f: (value: A) => A,
    options?: { readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  /** Applies a patch to the look, checked by `Look.Schema`; repaints without layout when it can. */
  readonly restyle: (
    patch: Patch.Patch,
    options?: { readonly base?: number | undefined; readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  /** Feeds a pointer or key event to the drag fold; never dropped, never blocks. */
  readonly input: (event: Input) => Effect.Effect<void>
  readonly select: (ids: ReadonlyArray<string>) => Effect.Effect<void>
  /**
   * The box changed: re-forms for the new width, each card at least as big as the page measured it (by part key);
   * a newer size interrupts the stale layout.
   */
  readonly resize: (width: number, sizes?: Readonly<Record<string, Size>>) => Effect.Effect<void>
  readonly undo: Effect.Effect<void>
  readonly redo: Effect.Effect<void>
  readonly snapshot: Effect.Effect<Snapshot<M>>
  /**
   * The history members, which `Board.batch`, `mark`, `squashToMark` and `bailToMark` call: a wrapper that forwards
   * its fields is a board too. A batch is its fiber's: it never groups another fiber's edits.
   */
  readonly batch: <A, E, R>(effect: Effect.Effect<A, E, R>, options: BatchOptions) => Effect.Effect<A, E, R>
  readonly mark: (name: string) => Effect.Effect<void>
  readonly squashToMark: (name: string) => Effect.Effect<void>
  readonly bailToMark: (name: string) => Effect.Effect<void>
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
  /** Every event told so far, oldest first: the order the board told them in, a commit's in version order. */
  readonly events: Effect.Effect<ReadonlyArray<Event>>
  /** Every frame shown so far, oldest first. */
  readonly frames: Effect.Effect<ReadonlyArray<Scene.Scene>>
  /** What presses cost so far: the draws run (a drag's renders among them), and the states the last press reached. */
  readonly cost: () => { readonly draws: number; readonly reached: number }
}

/**
 * How a board names its parts on a page (`Board.page`, `Board.host`, `Board.cast`).
 * @stability unstable
 */
export interface PageOptions {
  /** The board's name on the page: its parts are `name#key` (`flow#nodes/review`). With none, a part is its key. */
  readonly name?: string | undefined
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
