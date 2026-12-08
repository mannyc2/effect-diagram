/**
 * The drag vocabulary `Drag` shares with its engine (`./drag.ts`, `./dragGen.ts`, `./dragStart.ts`) and that a
 * diagram type's members name (`Diagram.Members.drag`): specs, the states they reach, the frames a drag shows.
 * `Drag` re-exports them. None names a `Diagram` type, so `Diagram` can import them.
 */
import type * as Effect from "effect/Effect"
import type * as Pipeable from "effect/Pipeable"
import type * as Stream from "effect/Stream"
import type * as SubscriptionRef from "effect/SubscriptionRef"
import type * as Layout from "../../Layout.ts"
import type * as Part from "../../Part.ts"
import type * as Patch from "../../Patch.ts"
import type * as Scene from "../../Scene.ts"

/** The brand every `Spec` carries; the engine's specs (`./drag.ts`) implement it. */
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

/** A type's or a page's own drags, from the generated ones: compose, override or replace them. */
export interface Override<M> {
  (generated: Generated<M>, model: M, part: Part.Ref): Spec<M>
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
  /** Ends the drag on the frame's state, checked, and interrupts the renders; undefined is the start. */
  readonly drop: Effect.Effect<Choice | undefined>
  /** Ends the drag on the start state, exactly as it was. */
  readonly cancel: Effect.Effect<void>
}
