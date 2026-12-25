/**
 * The catalog's vocabulary (contract C2, core's side: `packages/effect-diagram/test/contracts/diagram.ts`): a diagram's
 * drag action (`Choice`), a part's generated drags and the overrides over them, a value drag's axes, and a diagram as
 * a drag's target with its own move. `DragTarget` re-exports every name here, and `Diagram` all but `ValueSpec`; what a
 * target draws with (`DragTargetOptions`) is `target.ts`'s, beside the draw options it extends. Types only.
 */
import type * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Text from "@effect-diagram/text/Text"
import type * as Duration from "effect/Duration"
import type * as Effect from "effect/Effect"

/** Which kind of drag made a choice: into a parent, a place in order, a move, a value, a line's end, or one's own. */
export type Gesture = "into" | "order" | "move" | "value" | "end" | "custom"

/**
 * A diagram's drag action: what a drop does. `patch` is the whole edit (a move's layout rules are in it, as
 * `/layout/rules` operations), so a target's `apply` is `Patch.apply` of it and its `chain` concatenates two; `key` and
 * `label` are the target's `keyOf` and `labelOf`; `layout` names the rules a move writes, for the board's guides.
 */
export interface Choice {
  readonly key: string
  readonly gesture: Gesture
  readonly label: string
  readonly patch: Patch.Patch
  readonly layout: ReadonlyArray<Layout.Rule>
}

/** A type's join of weighted models, as the patch from `from` to the mix: `between`'s `join` for a type with a manner. */
export type Join<M> = (from: M, weighted: ReadonlyArray<readonly [M, number]>) => Choice

/** A part's generated drags, one spec per gesture it has. */
export interface Generated<M> {
  /** The part where it is: a drop there changes nothing. */
  readonly stay: Drag.Spec<M, Choice>
  readonly into: Drag.Spec<M, Choice> | undefined
  readonly order: Drag.Spec<M, Choice> | undefined
  readonly move: Drag.Spec<M, Choice> | undefined
  readonly value: Drag.Spec<M, Choice> | undefined
  readonly end: Drag.Spec<M, Choice> | undefined
  /** The default: `closest` of the gestures the part has, floating, back to `stay` past `Feel.farPx`. */
  readonly all: Drag.Spec<M, Choice>
  /** The type's join, where it moves by a manner (a character): what its own `between`s pass as `join`. */
  readonly join: Join<M> | undefined
  /** `DragTarget.valueSpec`, handed over: a type's own value drag (`kit/Draw`'s `valueDrag`) loads no drag itself. */
  readonly valueSpec: ValueSpec
}

/** How a type varies numbers of its own along their scales (`DragTarget.valueSpec`). */
export interface ValueSpec {
  <M>(
    axes: ReadonlyArray<ValueAxis>,
    label: (shown: ReadonlyArray<number>) => string,
    options?: { readonly precision?: number | undefined; readonly fine?: number | undefined }
  ): Drag.Spec<M, Choice>
}

/**
 * Whether a type's drawing gives a part no place once a choice lands on the model, as a Wardley map draws no link
 * whose ends are one component: such a move is never generated, so neither a pointer, the keys nor an agent makes it.
 */
export interface Placeless<M> {
  (model: M, part: Part.Ref, choice: Choice): boolean
}

/** A type's or a page's drags over the generated ones, told the press. */
export interface Override<M> {
  (generated: Generated<M>, model: M, part: Part.Ref, press: Drag.Press): Drag.Spec<M, Choice>
}

/** A number along a scale that a value drag solves for (`valueSpec`). */
export interface ValueAxis {
  /** Where the number sits in the model, as a pointer (`/rows/3/value`). */
  readonly path: string
  readonly value: number
  /** The keyboard's nudge; the slope is first read this far off. */
  readonly step: number
  readonly min?: number | undefined
  readonly max?: number | undefined
}

/** A change of state played as the type's own move (a character, DESIGN-3 §17), its states on a clock. */
export interface Played<M> {
  readonly duration: Duration.Duration
  readonly at: (time: Duration.Input) => Effect.Effect<M, never, Text.TextMetrics>
}

/**
 * A diagram as a drag's target. Its `move` is core's, not the drag's: the board plays it (a switch, a drop, the way
 * home) and the drag never calls it, so it travels with the board's target.
 */
export interface DragTarget<M> extends Drag.Target<M, Choice, Text.TextMetrics> {
  readonly move?: ((from: M, to: M) => Effect.Effect<Played<M>, never, Text.TextMetrics>) | undefined
}
