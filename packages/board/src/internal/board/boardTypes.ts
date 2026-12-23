/**
 * The board's types, shared by `Board` and its session (`./board.ts`); `Board` re-exports the public ones. They hold
 * to contract C4 (`test/contracts/board.ts`): the board takes the stage's `Input`, its tools and its camera options,
 * and its `Interaction` is the stage's over a diagram's drag action (`Diagram.Choice`).
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Data from "effect/Data"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Optic from "effect/Optic"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import type * as Stage from "../../Stage.ts"
import type { Hlc } from "./hlc.ts"

/** A board's brand, its own field (`Board.isBoard`). */
export const TypeId = "~effect-diagram/board/Board" as const
export type TypeId = typeof TypeId

/** Who made a change: `"user"`, `"agent:<name>"`, `"fix"`, or `"undo"`. */
export type Author = "user" | `agent:${string}` | "fix" | "undo"

/**
 * What the board's pointer is doing: nothing, hovering a part, or dragging one, its drag's latest preview over the
 * diagram's drag actions (`Stage.Interaction<Diagram.Choice>`).
 */
export type Interaction = Stage.Interaction<Diagram.Choice>

/** A proposed change, handed to `Options.accept`. */
export type Change<M> =
  | { readonly target: "model"; readonly patch: Patch.Patch; readonly by: Author; readonly next: M }
  | { readonly target: "look"; readonly patch: Patch.Patch; readonly by: Author; readonly next: Look.Look }

/** The page's answer to a change: it lands, or it is refused for a reason (a `Refused` event). */
export type AcceptResult = { readonly _tag: "Accept" } | { readonly _tag: "Reject"; readonly reason: string }

/** The page's answers, told apart by tag. */
const { $is: acceptResultIs } = /*#__PURE__*/ Data.taggedEnum<AcceptResult>()
export const isAcceptResult: Data.TaggedEnum.Constructor<AcceptResult>["$is"] = acceptResultIs
/** Whether the page refused a change. */
export const isRejected = /*#__PURE__*/ isAcceptResult("Reject")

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

/**
 * A pointer, key, wheel or pinch event: the stage's (`Stage.Input`). A pointer event's sample is in the view's px,
 * which the board's camera takes into the scene (`toScreen` goes the other way); with Shift, an arrow nudges a `vary`
 * five steps and Tab walks backward.
 */
export type Input = Stage.Input

/** A page's tool (`Stage.Tool`, `ToolState.tool` makes one), as `Options.tools` takes it. */
export type Tool = Stage.Tool

/** How the camera moves: the zooms the keys step through, its bounds, and what a wheel does (`Stage.CameraOptions`). */
export type CameraOptions = Stage.CameraOptions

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
  /**
   * Every change of the state, every frame, and every picture a film shows over the board, from when it is read; and,
   * where the page gave the board no announcer, each `A11y.Announcement` its own voice makes from then on: `BoardView`
   * hears them through `Heard`, and its live region shows them.
   */
  readonly changes: Stream.Stream<unknown>
  /**
   * The board's every form for the model and look it stands at, each from the width it starts at: what a view given
   * no width draws until it measures its box. Drawn where the document changes, not on the read; none once the board
   * has a width. Plain, for a view's render.
   */
  readonly forms: () => ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
  /**
   * The board's camera (`Board.camera`): what a view's plugin reads of where it looks and sets to look elsewhere, as a
   * minimap's press does.
   */
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  /**
   * What a wheel does on the board as the page gave it (`Options.camera.wheelBehavior`), `undefined` where it gave
   * none: which wheels over the board a view gives it. Where it is "zoom" or "pan", every wheel, a plain one too; where
   * it is "none", none; where it is not given, only Control or Command with the wheel, so an embedded board never takes
   * the page's scroll.
   */
  readonly wheelBehavior: "zoom" | "pan" | "none" | undefined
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
  /**
   * The drags: a diagram as a drag's target, over its `Choice`s, whose drops the board lands as edits (`accept`,
   * history and `Conflict.decide` read each one's patch). A page's own drags are `Diagram.dragTarget(type, { drag })`.
   * Absent, `Diagram.dragTarget(diagram)`.
   */
  readonly target?: Diagram.DragTarget<M> | undefined
  readonly bindings?: ReadonlyArray<Binding<M>> | undefined
  /**
   * A page's tools, as a stage takes them: each started once, with the board, and stepped with every input, in the
   * order given, before the board handles it. One that throws fails that input alone: the board leaves it unhandled,
   * logs the defect with its cause, and goes on.
   */
  readonly tools?: ReadonlyArray<Tool> | undefined
  /**
   * How the board's camera answers a wheel, a pinch and the keys `+ = - 0`: as the stage's does, the zoom steps, the
   * bounds and what a wheel does. Absent, the stage's defaults. A view gives the board a plain wheel only where
   * `wheelBehavior` is given, "zoom" or "pan" (`ViewAdapter.wheelBehavior`); with none given, Control or Command with
   * the wheel alone, which zooms, and the page keeps a plain wheel to scroll.
   */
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
  /** An input, handled after those before it: never dropped, never blocks. */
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

/** The board's document, replaced whole, with its drawing, by one commit. */
export interface BoardDoc<M> {
  readonly model: M
  readonly look: Look.Look
  readonly version: number
  readonly hlc: Hlc
  readonly history: History
}
