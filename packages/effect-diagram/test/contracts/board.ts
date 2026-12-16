/**
 * Contract C4, `effect-diagram/Board` (`@effect-diagram/board/Board`): a diagram's stage, editing a model through
 * patches. Declarations only (see `./drag.ts`). Where this file and specs/curation/04 §3.2 differ, this file wins and
 * the sheet has been edited to match.
 *
 * The commit core (decided, built in M2): the document is one `TxRef<BoardDoc<M>>`. An edit runs the page's `accept`
 * (and draws) outside any transaction, then commits in one `Effect.tx`: compare and set on `version`, the document and
 * its history replaced, the event published on a bounded `TxPubSub`. No lock is held across `accept`, so two commits
 * can contend; the loser's `edit` with a stale `base` is refused, one without a `base` is retried on the new document.
 *
 * Not frozen here, kept as they are: `makeRecorded`, the film's `page` (D5's rename of `stage`), `host`, `cast`
 * and `landed`, `A11y`, and `accepted`/`rejected`/`acceptWhen`.
 */
import type * as Camera from "effect-diagram/Camera"
import type * as Diagram from "effect-diagram/Diagram"
import type * as Look from "effect-diagram/Look"
import type * as Part from "effect-diagram/Part"
import type * as Patch from "effect-diagram/Patch"
import type * as Problem from "effect-diagram/Problem"
import type * as Scene from "effect-diagram/Scene"
import type * as Text from "effect-diagram/Text"
import type * as Context from "effect/Context"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Optic from "effect/Optic"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import type * as DiagramDrag from "./diagram.ts"
import type * as Stage from "./stage.ts"

export declare const TypeId: "~effect-diagram/board/Board"
export type TypeId = typeof TypeId

/** Who made a change. */
export type Author = "user" | `agent:${string}` | "fix" | "undo"

/** A time on a replica's hybrid logical clock: what edits are ordered by across replicas. */
export interface Hlc {
  readonly wallMs: number
  readonly logical: number
  readonly replicaId: string
}

/** A proposed change, handed to `Options.accept`. */
export type Change<M> =
  | { readonly target: "model"; readonly patch: Patch.Patch; readonly by: Author; readonly next: M }
  | { readonly target: "look"; readonly patch: Patch.Patch; readonly by: Author; readonly next: Look.Look }

/** The page's answer to a change: it lands, or it is refused for a reason (a `Refused` event). */
export type AcceptResult = { readonly _tag: "Accept" } | { readonly _tag: "Reject"; readonly reason: string }

/** What the board's pointer is doing: the stage's, over a diagram's drag action. */
export type Interaction = Stage.Interaction<DiagramDrag.Choice>

/** Re-exported from `Stage`: a board takes the same events. */
export type Input = Stage.Input
export type CameraOptions = Stage.CameraOptions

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
  | { readonly _tag: "Hovered"; readonly part: Option.Option<string> }

/** The board as a view reads it, published after each commit and each frame (the document is the `TxRef`'s). */
export interface State<M> {
  readonly model: M
  readonly look: Look.Look
  readonly scene: Scene.Scene
  readonly camera: Camera.Camera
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

/**
 * What a view reads of a board, as a public field (no `WeakMap`, no `hosted` door into the board's internals). Why
 * more than the sheet's five members: `BoardView` already reads the scene on screen, whether a part moves (its
 * `touch-action`), whether presses pin, and a film's picture over the board. M2 may add members a view needs; it
 * added four: `changes`, `forms`, `camera` and `wheelBehavior`.
 */
export interface ViewAdapter<M> {
  readonly state: SubscriptionRef.SubscriptionRef<State<M>>
  readonly frames: Stream.Stream<Scene.Scene>
  /** The scene on screen: the last frame shown. Plain, for a view's render. */
  readonly onScreen: () => Scene.Scene
  readonly dispatch: (input: Input) => Effect.Effect<void>
  readonly resize: (width: number, sizes?: Readonly<Record<string, Partial<Scene.Size>>>) => Effect.Effect<void>
  readonly snapshot: Effect.Effect<Snapshot<M>>
  /** Whether the part keyed `part` moves, pressed at its centre. Plain. */
  readonly moves: (part: string) => boolean
  /** Whether a press pins any part (`Options.pin`). */
  readonly pin: boolean
  /** The picture a film shows over the board (`host`); none until one is shown. Plain. */
  readonly shown: () => Option.Option<Scene.Scene>
  /**
   * Every change of the state, every frame, and every picture a film shows over the board, from when it is read. Why
   * (M2): `BoardView`'s `UiAtom` family reads the board again at each, in place of v1's change counter. Where the page
   * gives the board no `A11y.Announcer`, the board's words come on it too, each `A11y.Announcement` its own voice
   * makes: `BoardView` hears them through `Heard`, and its live region shows them (M2, spec 04 §3.3's one voice).
   */
  readonly changes: Stream.Stream<unknown>
  /**
   * The board's every form for the model and look it stands at, each from the width it starts at: what a view given
   * no width draws until it measures its box (M2). Drawn where the document changes, not on the read; none once the
   * board has a width. Why (M2): a draw may wait (a text measure that suspends), which a plain read cannot, and a
   * board with a width draws the one form its scene is. Plain, for a view's render.
   */
  readonly forms: () => ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
  /** The board's camera (`Board.camera`): where a view looks, read and set by a plugin, as a minimap's press does (M2). */
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  /**
   * What a wheel does on the board as the page gave it (`Options.camera.wheelBehavior`), `undefined` where it gave
   * none. Why (M2): a view gives the board only the wheels the page meant for it: every wheel where "zoom" or "pan",
   * none where "none", and where it is not given only Control or Command with the wheel, so an embedded board never
   * takes the page's scroll.
   */
  readonly wheelBehavior: "zoom" | "pan" | "none" | undefined
}

/**
 * A rule that keeps two parts in step: after an edit, `react` says what to change so it holds again, or none. The
 * board lands each reaction with the edit, in the same undo step. Why `Part.Ref` (the sheet's `Part.PartRef` does not
 * exist): it is what `diagram.part(collection, id)` gives, `"*"` as the id meaning every part of the collection.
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
   * The drags. Why a `Diagram.DragTarget` over a diagram's `Choice` (the sheet had `Drag.Target<M, any, ...>`): the
   * board reads each drop's `patch` for `accept`, history and `Conflict.decide`. It replaces `Options.drag`: a page's
   * own drags are `Diagram.dragTarget(type, { drag })`. Absent, `Diagram.dragTarget(diagram)`.
   */
  readonly target?: DiagramDrag.DragTarget<M> | undefined
  readonly bindings?: ReadonlyArray<Binding<M>> | undefined
  readonly tools?: ReadonlyArray<Stage.Tool> | undefined
  readonly camera?: CameraOptions | undefined
  /** The page's veto, run before any change lands and outside the commit: it may read services and wait. */
  readonly accept?: ((change: Change<M>) => Effect.Effect<AcceptResult, never, R>) | undefined
  readonly look?: Look.Look | undefined
  readonly width?: number | undefined
  /** Undo steps kept (100); older ones are trimmed, and marks survive it (they name entries by id). */
  readonly history?: number | undefined
  readonly animate?: boolean | undefined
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
  readonly frames: Stream.Stream<Scene.Scene>
  readonly viewAdapter: ViewAdapter<M>
  /** A patch made against `base` (absent: the document now); resolves with the new version once drawn. */
  readonly edit: (
    patch: Patch.Patch,
    options?: { readonly base?: number | undefined; readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  readonly update: (
    f: (model: M) => M,
    options?: { readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  readonly modify: <A>(
    optic: Optic.Optional<M, A>,
    f: (value: A) => A,
    options?: { readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  readonly restyle: (
    patch: Patch.Patch,
    options?: { readonly base?: number | undefined; readonly by?: Author | undefined }
  ) => Effect.Effect<number, Problem.DiagramError>
  readonly input: (event: Input) => Effect.Effect<void>
  readonly select: (ids: ReadonlyArray<string>) => Effect.Effect<void>
  readonly resize: (width: number, sizes?: Readonly<Record<string, Partial<Scene.Size>>>) => Effect.Effect<void>
  readonly undo: Effect.Effect<void>
  readonly redo: Effect.Effect<void>
  readonly snapshot: Effect.Effect<Snapshot<M>>
  /**
   * The history members, which `Board.batch`, `mark`, `squashToMark` and `bailToMark` call. Why on the handle (G4's
   * seam check): the module's duals reach the board through its own fields, with no `provideService` and no
   * `WeakMap`, so a wrapper that forwards its fields is a board too. A batch is its fiber's: it never groups another
   * fiber's edits.
   */
  readonly batch: <A, E, R>(effect: Effect.Effect<A, E, R>, options: BatchOptions) => Effect.Effect<A, E, R>
  readonly mark: (name: string) => Effect.Effect<void>
  readonly squashToMark: (name: string) => Effect.Effect<void>
  readonly bailToMark: (name: string) => Effect.Effect<void>
}

export declare const isBoard: (u: unknown) => u is Board<unknown>

/**
 * A board for a model, dual (the diagram first or last). Its error is `never` (the first draw is total); its `R` the
 * scope, the text metrics and `accept`'s. Persistence, the solvers, the motion preferences and the page's
 * `A11y.Announcer` (M2: what the board says aloud) are read optionally.
 */
export declare const make: {
  <M, R = never>(
    model: M,
    options?: Options<M, R>
  ): <E>(diagram: Diagram.Diagram<M, E>) => Effect.Effect<Board<M>, never, Scope.Scope | Text.TextMetrics | R>
  <M, E, R = never>(
    diagram: Diagram.Diagram<M, E>,
    model: M,
    options?: Options<M, R>
  ): Effect.Effect<Board<M>, never, Scope.Scope | Text.TextMetrics | R>
}

/** History grouping, dual on the board (S5, B5): it adds nothing to `R`, and the effect's `R` stays exact (T6). */
export declare const batch: {
  <A, E, R>(effect: Effect.Effect<A, E, R>, options: BatchOptions): <M>(self: Board<M>) => Effect.Effect<A, E, R>
  <M, A, E, R>(self: Board<M>, effect: Effect.Effect<A, E, R>, options: BatchOptions): Effect.Effect<A, E, R>
}
/** Names the history as it stands: the id of the next entry, so trimming older entries never moves it. */
export declare const mark: {
  (name: string): <M>(self: Board<M>) => Effect.Effect<void>
  <M>(self: Board<M>, name: string): Effect.Effect<void>
}
/** Every kept entry since the mark as one undo step; nothing when there is no such mark. */
export declare const squashToMark: {
  (name: string): <M>(self: Board<M>) => Effect.Effect<void>
  <M>(self: Board<M>, name: string): Effect.Effect<void>
}
/** Every kept entry since the mark undone and forgotten (no redo); nothing when there is no such mark. */
export declare const bailToMark: {
  (name: string): <M>(self: Board<M>) => Effect.Effect<void>
  <M>(self: Board<M>, name: string): Effect.Effect<void>
}

// ── Persistence ───────────────────────────────────────────────────────────────

/** One kept edit: its clock time, its patch, and whether it changed the model or the look. */
export interface Entry {
  readonly hlc: Hlc
  readonly patch: Patch.Patch
  readonly target: "model" | "look"
  /** Who made the edit (`Change.by`); absent, the user. A replay asks `accept` as this author. */
  readonly by?: Author | undefined
}

declare const PersistenceKey: Context.ServiceClass<Persistence, "~effect-diagram/board/Persistence", {
  readonly append: (entry: Entry) => Effect.Effect<void>
  /**
   * Every entry kept, in clock order, then each one appended later: none lost and none told twice, an entry appended
   * while the kept ones are read included (the store subscribes before it reads).
   */
  readonly entries: Stream.Stream<Entry>
}>
/** Where a board keeps its commits, when the host provides one (read optionally, PAT-03; M3's EventLog is one). */
export declare class Persistence extends PersistenceKey {}

// ── The document (internal to the board: not exported by `effect-diagram/Board`) ──────────────────────────────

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
 * The undo and redo stacks and the marks. Why marks by id (decided; `v2/p4-board` kept indices, which trimming and
 * squashing moved): a mark holds the id the next entry would take when it was set, so "since the mark" is every kept
 * entry with an id at or past it, whatever was trimmed or squashed before it.
 */
export interface History {
  readonly done: ReadonlyArray<HistoryEntry>
  readonly undone: ReadonlyArray<HistoryEntry>
  readonly marks: ReadonlyMap<string, number>
  /** The id the next entry takes. */
  readonly next: number
}

/** What one commit replaces, in the board's one `TxRef<BoardDoc<M>>` (decided). */
export interface BoardDoc<M> {
  readonly model: M
  readonly look: Look.Look
  readonly version: number
  readonly hlc: Hlc
  readonly history: History
}
