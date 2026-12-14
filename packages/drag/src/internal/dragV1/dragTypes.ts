/**
 * The drag vocabulary `Drag` shares with its engine (`./engine.ts`, `./nodes.ts`, `./catalog/generate.ts`) and that
 * a diagram type's members name (`Diagram.Members.drag`): specs, the states they reach, the frames a drag shows, and
 * what a drag is handed. `Drag` re-exports them.
 */
import type * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import type * as Duration from "effect/Duration"
import type * as Effect from "effect/Effect"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"

/** The brand every `Spec` carries; the engine's specs (`./nodes.ts`) implement it. */
export const SpecTypeId = "~effect-diagram/Drag/Spec" as const
export type SpecTypeId = typeof SpecTypeId

/** `end`: a line's end moves to another part. `custom`: a state an author wrote. */
export type Gesture = "into" | "order" | "move" | "value" | "end" | "custom"

/** One reachable state: what a drop there does. */
export interface Choice {
  readonly key: string
  readonly gesture: Gesture
  /** In words, for screen readers, the keyboard and agents: "Move Review into Approvals". */
  readonly label: string
  readonly patch: Patch.Patch
  readonly layout: ReadonlyArray<Layout.Rule>
}

/** A drag's states and how the pointer is matched to them. Plain data; pipe it through the modifiers. */
export interface Spec<M> extends Pipeable.Pipeable {
  readonly [SpecTypeId]: (model: M) => M
}

/** Where a press fell on a part: `(u, v)` across and down its main mark's box, 0 to 1, or a line's end. */
export type Grab =
  | { readonly _tag: "Body"; readonly u: number; readonly v: number }
  | { readonly _tag: "End"; readonly end: "from" | "to" }

/** Where a part was pressed: the point, in the scene's space, and where that fell on the part's main mark. */
export interface Press {
  /** The point pressed, in the scene's space. */
  readonly at: Scene.Point
  /** Where that fell on the part's main mark. */
  readonly grab: Grab
}

/**
 * A type's or a page's own drags, from the generated ones: compose, override or replace them. `press` is where the
 * part was pressed, for a drag that depends on it (a box's edge resizes it where its middle moves it); a part no
 * pointer pressed (the keyboard's, an agent's `moves`) is pressed at its main mark's centre.
 */
export interface Override<M> {
  (generated: Generated<M>, model: M, part: Part.Ref, press: Press): Spec<M>
}

/**
 * What generating a part's drags reads of a type: its catalog, the engines it lays out with (a move offers what the
 * scene's engine meets) and its own drags. A `Diagram` is one.
 */
export interface Draggable<M> {
  /** The parts, their collections and references: what a drag may change. */
  readonly catalog: Part.Catalog
  /** The engines the type lays out with; a move writes the rules the scene's engine honours. */
  readonly engines: ReadonlyArray<Layout.Engine>
  /** The type's own drags; absent, `generated.all`. */
  readonly drag?: Override<M> | undefined
}

/**
 * What a drag session is handed: a draggable that checks a state and draws it. `Diagram.dragTargetV1` makes one of a
 * diagram; a free drawing writes its own.
 */
export interface Target<M> extends Draggable<M> {
  /** The model a state's patch makes, checked; `None` where the model refuses it, so the drag never shows it. */
  readonly apply: (model: M, patch: Patch.Patch) => Option.Option<M>
  /** A state drawn as the scene the drag starts from was: at its width, from it. */
  readonly render: (model: M, from: Scene.Scene) => Effect.Effect<Scene.Scene, never, Text.TextMetrics>
  /**
   * A blend of states by the type's own join, where it has one (a character, DESIGN-3 §10): the patch from `from` to
   * the weighted states' models mixed. A `between` then draws that model and a drop on it lands there. Absent, a
   * `between` mixes the states' marks (`Morph.blend`) and a drop lands on the heaviest. `Diagram.dragTargetV1` gives
   * one to a type that moves by a manner.
   */
  readonly blend?: ((from: M, weighted: ReadonlyArray<readonly [M, number]>) => Patch.Patch) | undefined
  /**
   * A change of state as the type's own move, where it has one (a character, DESIGN-3 §17): from one state to another
   * by its manner, its states on a clock. A board plays it where it would cross-fade two drawings: a switch of the
   * drag's state, a drop that lands elsewhere than the state shown, and the way home; each state drawn as `render`
   * draws it. `Diagram.dragTargetV1` gives one to a type that moves by a manner.
   */
  readonly move?: ((from: M, to: M) => Effect.Effect<Played<M>, never, Text.TextMetrics>) | undefined
}

/**
 * A change of state as a type moves through it (`Target.move`): how long it takes, and its state at each time, as a
 * script's line has them (`Script.Line`).
 */
export interface Played<M> {
  /** How long the move takes. */
  readonly duration: Duration.Duration
  /** The state `time` into the move: the state it leaves at zero, the state it goes to from `duration` on. */
  readonly at: (time: Duration.Input) => Effect.Effect<M, never, Text.TextMetrics>
}

/** How a drag runs beside its target: a page's own drags, how many scenes it keeps, and its spec if built already. */
export interface StartOptions<M> {
  /** A page's drags over the type's (`Board.Options.drag`). */
  readonly drag?: Override<M> | undefined
  /** Scenes kept beside the targets, the nearest the pointer; default 8. Targets are kept for every state. */
  readonly keep?: number | undefined
  /**
   * The spec this press drags, when the caller built it already (`Drag.specAt`, on the same scene, part and point):
   * a board builds it on the press to learn whether the part moves, and starts the drag on it past the slop.
   */
  readonly spec?: Spec<M> | undefined
}

/** A part's drags from the catalog, one spec per gesture it has; each `fixed` carries a guess from the scene. */
export interface Generated<M> {
  /** The part where it is: a drop there changes nothing. */
  readonly stay: Spec<M>
  readonly into: Spec<M> | undefined
  readonly order: Spec<M> | undefined
  readonly move: Spec<M> | undefined
  readonly value: Spec<M> | undefined
  readonly end: Spec<M> | undefined
  /** The default: `closest` of the gestures the part has, floating, back to `stay` past 48 px. */
  readonly all: Spec<M>
}

/** What a drag shows on one frame. */
export interface Frame {
  /** What a drop now lands on; undefined is the start, where a drop puts the part back. */
  readonly choice: Choice | undefined
  /**
   * The state the scene stands for, before a drop's maps (`onDrop`), with the start a switch moved folded in as in
   * `choice`; undefined is the start. Where a drop snaps elsewhere, `choice` is where it lands.
   */
  readonly shown: Choice | undefined
  /**
   * The shown state moves with the pointer: a `vary` solved for it, or a `between`'s blend. Otherwise it is one of the
   * spec's states, and a board plays a character's change of it as its move (`Target.move`).
   */
  readonly continuous: boolean
  /** The choice's render, or a blend; the scene on screen until that render lands. A floating part is at the pointer. */
  readonly scene: Scene.Scene
  readonly pointer: Scene.Point
  /** States drawn so far, of all those the spec reaches (a `vary` counts as one). */
  readonly drawn: number
  readonly states: number
  /** Every render has landed and every target glided in: the drag is the settled spec. */
  readonly settled: boolean
}

/** A drag in progress; it lives as long as its scope, and `drop` or `cancel` end it early. */
export interface Session<M> {
  readonly spec: Spec<M>
  readonly frame: SubscriptionRef.SubscriptionRef<Frame>
  /** One frame per pointer move, and one when the shown state's render lands. */
  readonly frames: Stream.Stream<Frame>
  /** A pointer move, matched at once and plainly; it never waits for a render. */
  readonly move: (at: Scene.Point) => Effect.Effect<Frame>
  /**
   * The keyboard: from `from`, the nearest target in `direction` (within 45° of it), or undefined where none lies that
   * way; a `vary` is nudged instead, by its step per axis (five steps when `big`). `move` there to take it. Plain.
   */
  readonly towards: (from: Scene.Point, direction: Scene.Point, big?: boolean) => Scene.Point | undefined
  /** No render running and none waiting within the prefetch budget, till the pointer moves: a test settles on it. */
  readonly idle: () => boolean
  /** Ends the drag on the frame's state, checked, and interrupts the renders; undefined is the start. */
  readonly drop: Effect.Effect<Choice | undefined>
  /** Ends the drag on the start state, exactly as it was. */
  readonly cancel: Effect.Effect<void>
}
