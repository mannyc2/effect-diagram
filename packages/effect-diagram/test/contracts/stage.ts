/**
 * Contract C4, `effect-diagram/Stage` (`@effect-diagram/board/Stage`, D5): the generic interactive runtime. Any state
 * `S` a `Drag.Target` draws, a camera, a mailbox of inputs read in order, the page's tools beside it, and a player for
 * clips; no diagram. A press holds the part under it and starts its drag; the moves show the drag's previews; a release
 * lands the drop's action through `Target.apply`; a cancel or Escape puts the state back. Declarations only (see
 * `./drag.ts`). The board (`./board.ts`) shares its input, its camera options, its tools and its interaction.
 *
 * Not frozen here, kept as `v2/p4-board` has it: the `ToolState` module (the chart, `stay`/`enter`/`exit`, the board's
 * `pointer` chart), whose `tool(root, context)` makes the `Tool` these options take.
 */
import type * as Camera from "effect-diagram/Camera"
import type * as Motion from "effect-diagram/Motion"
import type * as Scene from "effect-diagram/Scene"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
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
