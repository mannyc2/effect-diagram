/**
 * The stage's vocabulary (contract C4: `packages/effect-diagram/test/contracts/stage.ts`), shared by `Stage` and its
 * runtime: the input, the camera's options, a tool and its running chart, the interaction, the stage and its options.
 * `Stage` re-exports every name here.
 */
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Motion from "@effect-diagram/motion/Motion"
import type * as Camera from "@effect-diagram/scene/Camera"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Data from "effect/Data"
import type * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"

export const TypeId = "~effect-diagram/board/Stage" as const
export type TypeId = typeof TypeId

/**
 * A pointer, key, wheel or pinch event. The pointer events carry a `Drag.PointerSample`: the drag reads `t` and `seq`,
 * so the host stamps them where the event happens, in the view's px.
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
    /** Command held, apart from Control (`ctrl`): the wheel zooms at a plain wheel's rate, under "pan" too. */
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
 * A page's tool, a hierarchical statechart (`ToolState.tool(root, context)` makes one). Erased to `Tool`: `on` reads
 * its context, so a `ToolState<Ctx>` is no `ToolState<unknown>`, and a page's typed tools would not compile.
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

/** `Interaction` over any action, so its matchers take a stage's and a board's alike. */
interface InteractionOf extends Data.TaggedEnum.WithGenerics<1> {
  readonly taggedEnum: Interaction<this["A"]>
}

/** The interaction's variants, told apart by tag: `$is` narrows one over any action, `$match` takes each. */
const { $is: interactionIs, $match: interactionMatch } = /*#__PURE__*/ Data.taggedEnum<InteractionOf>()
export const isInteraction: Data.TaggedEnum.GenericConstructor<InteractionOf>["$is"] = interactionIs
export const matchInteraction: Data.TaggedEnum.GenericConstructor<InteractionOf>["$match"] = interactionMatch
/** Whether the pointer hovers a part. */
export const isHover = /*#__PURE__*/ isInteraction("Hover")
/** Whether a part is dragged. */
export const isDragging = /*#__PURE__*/ isInteraction("Dragging")

/** The part an interaction hovers, or none. */
export const hoveredPart = <A>(interaction: Interaction<A>): string | undefined =>
  isHover(interaction) ? interaction.part : undefined

/**
 * A tagged union with each variant whose `_tag` is a union of names split into one variant a name: the pointer's press,
 * move, release and cancel share one variant of `Input`, so `Data.taggedEnum` over this takes each by its own name. An
 * `Input` is a `ByTag<Input>`.
 */
export type ByTag<T> = T extends { readonly _tag: infer Tag extends string }
  ? Tag extends string ? Omit<T, "_tag"> & { readonly _tag: Tag } : never
  : never

/** The inputs, told apart by tag: `$is` narrows an input to one, the pointer's four included, and `$match` takes each. */
const { $is: inputIs, $match: inputMatch } = /*#__PURE__*/ Data.taggedEnum<ByTag<Input>>()
export const isInput: Data.TaggedEnum.Constructor<ByTag<Input>>["$is"] = inputIs
export const matchInput: Data.TaggedEnum.Constructor<ByTag<Input>>["$match"] = inputMatch

/** A live stage; it lives as long as the scope it was made in. */
export interface Stage<S, A = S> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  /** The state, as the last drop or `setState` left it. */
  readonly state: SubscriptionRef.SubscriptionRef<S>
  /** The scene on screen. */
  readonly scene: SubscriptionRef.SubscriptionRef<Scene.Scene>
  readonly camera: SubscriptionRef.SubscriptionRef<Camera.Camera>
  /** What the pointer is doing: a view draws a drag's preview from it. */
  readonly interaction: SubscriptionRef.SubscriptionRef<Interaction<A>>
  /** Every scene shown from when it is read: the drag's previews, the drawn states, a clip's frames. */
  readonly frames: Stream.Stream<Scene.Scene>
  /** An input, handled after those before it; it completes once handled. */
  readonly input: (event: Input) => Effect.Effect<void>
  /** A new state, drawn and shown; a drag in hand is rebased onto it (`Session.rebase`, regenerating). */
  readonly setState: (next: S) => Effect.Effect<void>
  /**
   * A clip or a timeline played on the stage's frames; it completes once settled, once a press that picks a part up
   * ends it (the press's drag starts from the scene it left on screen), or once the stage's scope closes. Begun with a
   * drag in hand, it shows nothing and completes at once: the drag owns the screen. Interrupted, it ends the clip on
   * the frame it showed.
   */
  readonly play: (clip: Motion.Clip | Motion.Timeline) => Effect.Effect<void>
}

/** What `make` takes: the first state, the target that draws and drags it, and where given its room, camera and tools. */
export interface Options<S, A, R, E> {
  readonly state: S
  readonly target: Drag.Target<S, A, R, E>
  /** The scene the first state is drawn from (its room). Absent, `Scene.empty(0, 0)`. */
  readonly scene?: Scene.Scene | undefined
  readonly camera?: CameraOptions | undefined
  readonly tools?: ReadonlyArray<Tool> | undefined
}
