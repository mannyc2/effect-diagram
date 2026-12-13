/** The board's types, shared by `Board` and its session (`./board.ts`); `Board` re-exports them. */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import type * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Optic from "effect/Optic"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import type { Hlc } from "../../Hlc.ts"

/** The brand every board carries, as its own field, so a copy or a wrapper that forwards its fields is a board too. */
export const TypeId = "~effect-diagram/board/Board" as const
export type TypeId = typeof TypeId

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
  /** The time of the last edit on this replica's hybrid logical clock: what `Persistence` orders edits by. */
  readonly hlc: Hlc
  /** Where the view looks: the board's camera, as `Board.camera` holds it. */
  readonly camera: Camera.Camera
}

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
      | "+"
      | "="
      | "-"
      | "0"
    /** With Shift, an arrow nudges a `vary` five steps and Tab walks backward. */
    readonly shift?: boolean | undefined
  }
  /** A wheel turned over `at` (in the view's px): zooms about it, or pans (`CameraOptions.wheelBehavior`). */
  | {
    readonly _tag: "Wheel"
    readonly at: Scene.Point
    readonly deltaX: number
    readonly deltaY: number
    readonly ctrl?: boolean | undefined
  }
  /** Two fingers pinched about `at` (in the view's px), `scale` the ratio of their spread to the last. */
  | { readonly _tag: "Pinch"; readonly at: Scene.Point; readonly scale: number }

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

export interface Board<M> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly state: SubscriptionRef.SubscriptionRef<State<M>>
  /** Where the view looks: wheel, pinch and the zoom keys move it, about the point they name. */
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  /** One scene per frame: edits, drops and re-forms transition from the scene on screen. */
  readonly frames: Stream.Stream<Scene.Scene>
  readonly events: Stream.Stream<Event>
  /** Applies a patch made against `base`; resolves with the new version when drawn. */
  readonly edit: (
    patch: Patch.Patch,
    options?: { readonly base?: number | undefined; readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  /** Applies `f` to the model: the change it makes, as a patch (`Diagram.differ`), lands as `edit` lands it. */
  readonly update: (
    f: (model: M) => M,
    options?: { readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  /** Applies `f` to what `optic` focuses on in the model; a focus the model doesn't have changes nothing. */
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
 * How a board names its parts on a stage (`Board.stage`, `Board.host`, `Board.cast`).
 * @stability unstable
 */
export interface StageOptions {
  /** The board's name on the stage: its parts are `name#key` (`flow#nodes/review`). With none, a part is its key. */
  readonly name?: string | undefined
}

/** What a page's `accept` answers: the change lands, or is refused for a reason (a `Refused` event). */
export type AcceptResult = { readonly _tag: "Accept" } | { readonly _tag: "Reject"; readonly reason: string }

/**
 * A rule that keeps two parts in step (tldraw's bindings, as data and a pure reaction): after an edit, `react` says
 * what to change so the rule holds again (an arrow back on its node, a label back on its edge), or none when it holds.
 * The board lands each reaction with the edit, in the same undo step.
 */
export interface Binding<M> {
  readonly type: string
  readonly from: Part.Ref
  readonly to: Part.Ref
  readonly gap?: number | undefined
  readonly react: (model: M, changed: Part.Ref) => Option.Option<Patch.Patch>
}

/** How the board's camera moves: the zoom steps the keys walk, its bounds, and what a wheel does. */
export interface CameraOptions {
  /** The zooms `+` and `-` step through (`[0.25, 0.5, 1, 2, 4]`); `0` goes back to 1. */
  readonly zoomSteps?: ReadonlyArray<number> | undefined
  readonly minZoom?: number | undefined
  readonly maxZoom?: number | undefined
  /** What a wheel does: zoom about the pointer (the default), pan, or nothing. A wheel with Ctrl always zooms. */
  readonly wheelBehavior?: "zoom" | "pan" | "none" | undefined
}

export interface Options<M, R = never> {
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
  /**
   * The page's veto, run before any change lands and outside the board's commit: it may read services and wait.
   * A `Reject` is a `Refused` event carrying its reason.
   */
  readonly accept?: ((change: Change<M>) => Effect.Effect<AcceptResult, never, R>) | undefined
  /** Rules the model keeps after every edit (`Binding`). */
  readonly bindings?: ReadonlyArray<Binding<M>> | undefined
  /** How the camera moves (`CameraOptions`). */
  readonly camera?: CameraOptions | undefined
  /** This replica's id on the clock that orders its edits (`Hlc`): a fresh random id when none is given. */
  readonly replica?: string | undefined
}
