/**
 * Contract C4, `effect-diagram/Stage` (`@effect-diagram/board/Stage`, D5): the generic interactive runtime. Any state
 * `S` a `Drag.Target` draws, a camera, a mailbox of inputs read in order, the page's tools beside it, and a player for
 * clips; no diagram. A press holds the part under it and starts its drag; the moves show the drag's previews; a release
 * lands the drop's action through `Target.apply`; a cancel or Escape puts the state back. Declarations only (see
 * `./drag.ts`). The board (`./board.ts`) shares its input, its camera options, its tools, its interaction and its view.
 *
 * Not frozen here, kept as `v2/p4-board` has it: the `ToolState` module (the chart, `stay`/`enter`/`exit`, the board's
 * `pointer` chart), whose `tool(root, context)` makes the `Tool` these options take.
 */
import type * as Camera from "effect-diagram/Camera"
import type * as Look from "effect-diagram/Look"
import type * as Motion from "effect-diagram/Motion"
import type * as Scene from "effect-diagram/Scene"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Scope from "effect/Scope"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import type * as Drag from "./drag.ts"

export declare const TypeId: "~effect-diagram/board/Stage"
export type TypeId = typeof TypeId

/**
 * A pointer, key, wheel or pinch event. Why the pointer events carry a `Drag.PointerSample` (decided): the drag reads
 * `t` and `seq` (B3), so the host stamps them where the event happens, in the view's px.
 */
export type Input =
  | {
    readonly _tag: "Down" | "Move" | "Up" | "Cancel"
    readonly sample: Drag.PointerSample
    /** The pointer's id: a second finger's events never move the first one's drag. */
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
    readonly meta?: boolean | undefined
  }
  | { readonly _tag: "Pinch"; readonly at: Scene.Point; readonly scale: number }

/** How the camera moves: the zooms the keys step through, its bounds, and what a wheel does. */
export interface CameraOptions {
  readonly zoomSteps?: ReadonlyArray<number> | undefined
  readonly minZoom?: number | undefined
  readonly maxZoom?: number | undefined
  readonly wheelBehavior?: "zoom" | "pan" | "none" | undefined
}

/** A tool's chart once started, its context hidden: the active path, and the chart after one more input. */
export interface Running {
  readonly id: string
  readonly path: ReadonlyArray<string>
  readonly step: (input: Input) => Running
}

/**
 * A page's tool, a hierarchical statechart (`ToolState.tool(root, context)` makes one). Why erased to `Tool`, not the
 * sheet's `ToolState<unknown>`: `on` reads its context, so a `ToolState<Ctx>` is no `ToolState<unknown>`, and a page's
 * typed tools would not compile.
 */
export interface Tool {
  readonly id: string
  readonly start: () => Running
}

/** What the stage's pointer is doing; the board's `Interaction` is this over a diagram's `Choice`. */
export type Interaction<A> =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Hover"; readonly part: string }
  | { readonly _tag: "Dragging"; readonly part: string; readonly preview: Drag.Preview<A> }

/** A part's size as the page measured it, in CSS px. */
export type Size = Partial<Scene.Size>

/** A live drawing as its view draws it at a moment: a board's `State` is one. */
export interface Viewed<out M = unknown> {
  /**
   * What it draws: a board's model, or a stage's state. Why (4.0): a state drawn as the one before it was can still move
   * other parts, and a view compares what it saw with what it sees.
   */
  readonly model: M
  /** The drawing at rest: a drag's previews and a change's frames show over it. */
  readonly scene: Scene.Scene
  readonly camera: Camera.Camera
  /** The viewport the camera centres: the scene's box unless given. Why (4.0): a stage's camera is read over none. */
  readonly viewport?: Scene.Size | undefined
  readonly interaction: Interaction<unknown>
  /** The parts ringed as chosen: a board's selection, or the part a stage's keys are on. */
  readonly selection: ReadonlyArray<string>
  /** Whether what the selection isn't tied to is faint: it is, unless this is false. */
  readonly picked?: boolean | undefined
  /** The room it is drawn in, in CSS px; none until its view has measured one. */
  readonly width: number | undefined
  readonly look?: Look.Look | undefined
}

/**
 * What a view reads of a live drawing and tells it, as a public field (no `WeakMap`, no door into its internals). Why
 * the stage's and not the board's alone (4.0): nothing in it names a model but a board's own additions (`./board.ts`),
 * and with it `BoardView` puts a stage on a page, where each page over its own state wrote the pointer, the touch, the
 * wheel, the keys, the focus and the live region itself.
 */
export interface ViewAdapter<out M = unknown> {
  readonly state: { readonly value: Viewed<M> }
  /** The scene on screen: the last frame shown. Plain, for a view's render. */
  readonly onScreen: () => Scene.Scene
  readonly dispatch: (input: Input) => Effect.Effect<void>
  readonly resize: (width: number, sizes?: Readonly<Record<string, Size>>) => Effect.Effect<void>
  /** Whether the part keyed `part` moves, pressed at its centre. Plain. */
  readonly moves: (part: string) => boolean
  /**
   * What stays lit while a part is picked, by key, the rest drawn faint: what a board's model ties to it
   * (`GraphView.tied`). Absent, a pick dims nothing, as on a stage.
   */
  readonly tied?: ((part: string) => ReadonlyArray<string>) | undefined
  /** The picture a film shows over the drawing (`Board.host`); none until one is shown. Plain. */
  readonly shown: () => Option.Option<Scene.Scene>
  /**
   * Every change of the state, every frame, and every picture a film shows over it, from when it is read. Why (M2):
   * `BoardView`'s `UiAtom` family reads it again at each, in place of v1's change counter. Where the page gives no
   * `A11y.Announcer`, its words come on it too, each `A11y.Announcement` its own voice makes: `BoardView` hears them
   * through `Heard`, and its live region shows them (M2, spec 04 §3.3's one voice).
   */
  readonly changes: Stream.Stream<unknown>
  /**
   * Its every form, each from the width it starts at: what a view given no width draws until it measures its box
   * (M2). Drawn where the document changes, not on the read; none once it has a width. Why (M2): a draw may wait (a
   * text measure that suspends), which a plain read cannot, and a board with a width draws the one form its scene is.
   * Plain, for a view's render.
   */
  readonly forms: () => ReadonlyArray<{ readonly from: number; readonly scene: Scene.Scene }>
  /** The camera: where a view looks, read and set by a plugin, as a minimap's press does (M2). */
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  /**
   * What a wheel does as the page gave it (`CameraOptions.wheelBehavior`), `undefined` where it gave none. Why (M2): a
   * view gives it only the wheels the page meant for it: every wheel where "zoom" or "pan", none where "none", and
   * where it is not given only Control or Command with the wheel, so an embedded drawing never takes the page's scroll.
   */
  readonly wheelBehavior: CameraOptions["wheelBehavior"]
}

/** A live stage; it lives as long as the scope it was made in. */
export interface Stage<S, A = S> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  /** The state, as the last drop or `setState` left it. */
  readonly state: SubscriptionRef.SubscriptionRef<S>
  /** The scene on screen. */
  readonly scene: SubscriptionRef.SubscriptionRef<Scene.Scene>
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  /** Why it is here (the sheet's `Stage<S, A>` never used `A`): a view draws a drag's preview from it. */
  readonly interaction: SubscriptionRef.SubscriptionRef<Interaction<A>>
  /** Every scene shown from when it is read: the drag's previews, the drawn states, a clip's frames. */
  readonly frames: Stream.Stream<Scene.Scene>
  /** What `BoardView.make(stage)` reads: a stage goes on a page as a board does (4.0). */
  readonly viewAdapter: ViewAdapter<S>
  /** An input, handled after those before it; it completes once handled. */
  readonly input: (event: Input) => Effect.Effect<void>
  /** A new state, drawn and shown; a drag in hand is rebased onto it (`Session.rebase`, regenerating). */
  readonly setState: (next: S) => Effect.Effect<void>
  /** A clip or a timeline played on the stage's frames; it completes once settled. */
  readonly play: (clip: Motion.Clip | Motion.Timeline) => Effect.Effect<void>
}

export interface Options<S, A, R, E> {
  readonly state: S
  readonly target: Drag.Target<S, A, R, E>
  /** The scene the first state is drawn from (its room). Absent, `Scene.empty(0, 0)`. Why optional: G3 passes none. */
  readonly scene?: Scene.Scene | undefined
  readonly camera?: CameraOptions | undefined
  readonly tools?: ReadonlyArray<Tool> | undefined
}

export declare const isStage: (u: unknown) => u is Stage<unknown, unknown>

/**
 * A stage for `options.state`. Its error is the target's (the first render), its `R` the target's and a scope (T6:
 * tracked exactly, nothing erased); the solver, the motion preferences and the page's `A11y.Announcer` (M2: what the
 * stage says aloud) are read optionally (PAT-03).
 */
export declare const make: <S, A = S, R = never, E = never>(
  options: Options<S, A, R, E>
) => Effect.Effect<Stage<S, A>, E, Scope.Scope | R>
