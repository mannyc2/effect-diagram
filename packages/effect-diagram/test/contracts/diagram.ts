/**
 * Contract C2, the core side: what `effect-diagram/Diagram` (`@effect-diagram/core/Diagram`) adds so a diagram is a
 * drag's target. The catalog's drags move here from `@effect-diagram/drag` (B7: drag imports no `Part`, `Patch`,
 * `Layout` or `Text`). Declarations only (see `./drag.ts`); the rest of `Diagram` is as it is today, with
 * `Options.drag` and `Members.drag` taking this module's `Override`.
 */
import type * as Diagram from "effect-diagram/Diagram"
import type * as Layout from "effect-diagram/Layout"
import type * as Part from "effect-diagram/Part"
import type * as Patch from "effect-diagram/Patch"
import type * as Scene from "effect-diagram/Scene"
import type * as Text from "effect-diagram/Text"
import type * as Duration from "effect/Duration"
import type * as Effect from "effect/Effect"
import type * as Drag from "./drag.ts"

/** Which kind of drag made a choice: into a parent, a place in order, a move, a value, a line's end, or one's own. */
export type Gesture = "into" | "order" | "move" | "value" | "end" | "custom"

/**
 * A diagram's drag action `A` (core never defined one): what a drop does. Why this shape: it is the v1 `Drag.Choice`,
 * which the board, the agent's `moves` and A11y already read. `patch` is the whole edit (a move's layout rules are in
 * it, as `/layout/rules` operations), so `apply` is `Patch.apply` of it, `accept` and `Conflict.decide` read it, and
 * `chain` concatenates two; `key` and `label` are the target's `keyOf` and `labelOf`; `layout` names the rules a move
 * writes, for the board's guides.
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
  /** `DragTarget.valueSpec`, handed over: a type's own value drag loads no drag itself. */
  readonly valueSpec: ValueSpec
}

/** How a type varies numbers of its own along their scales. */
export interface ValueSpec {
  <M>(
    axes: ReadonlyArray<ValueAxis>,
    label: (shown: ReadonlyArray<number>) => string,
    options?: { readonly precision?: number | undefined; readonly fine?: number | undefined }
  ): Drag.Spec<M, Choice>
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
 * A diagram as a drag's target. Why `move` lives here, not on `Drag.Target`: the board plays it (a switch, a drop, the
 * way home) and the drag never calls it, so it travels with the board's target, typed by core.
 */
export interface DragTarget<M> extends Drag.Target<M, Choice, Text.TextMetrics> {
  readonly move?: ((from: M, to: M) => Effect.Effect<Played<M>, never, Text.TextMetrics>) | undefined
}

/**
 * How `dragTarget` draws (`look`, `width`, ...) and whose drags it runs. Why `drag` is here: it replaces the board's
 * `Options.drag: Override` (decided): a page with drags of its own passes `DragTarget.make(type, { drag })` as the
 * board's `target`, so the board has one way in for drags.
 */
export interface DragTargetOptions<M> extends Diagram.DrawOptions {
  /** The page's drags over the type's own. */
  readonly drag?: Override<M> | undefined
}

/**
 * The one bridge from a type's catalog to a drag. Why this signature: `Drag.Target<M, Choice, TextMetrics, never>`
 * (a render is `drawTotal`, which never fails), with core's `move`; dual, the diagram first or last, as every
 * `Diagram` operation is.
 */
export declare const dragTarget: {
  <M>(options?: DragTargetOptions<M>): <E>(self: Diagram.Diagram<M, E>) => DragTarget<M>
  <M, E>(self: Diagram.Diagram<M, E>, options?: DragTargetOptions<M>): DragTarget<M>
}

/** A part's generated drags on the scene on screen (moved from `Drag.generate`, B7). Plain. */
export declare const generate: {
  <M>(
    model: M,
    scene: Scene.Scene,
    part: Part.Ref,
    press?: Drag.Press
  ): <E>(self: Diagram.Diagram<M, E>) => Generated<M>
  <M, E>(self: Diagram.Diagram<M, E>, model: M, scene: Scene.Scene, part: Part.Ref, press?: Drag.Press): Generated<M>
}

/** Every choice a part's drags reach wherever a board grabs it: what an agent and the keyboard are offered (B7). */
export declare const moves: {
  <M>(
    model: M,
    scene: Scene.Scene,
    part: Part.Ref,
    options?: { readonly drag?: Override<M> | undefined }
  ): <E>(self: Diagram.Diagram<M, E>) => ReadonlyArray<Choice>
  <M, E>(
    self: Diagram.Diagram<M, E>,
    model: M,
    scene: Scene.Scene,
    part: Part.Ref,
    options?: { readonly drag?: Override<M> | undefined }
  ): ReadonlyArray<Choice>
}

/** A value along scales the drag solves for, one number per axis: how a chart writes its own value drags (B7). */
export declare const valueSpec: <M>(
  axes: ReadonlyArray<ValueAxis>,
  label: (shown: ReadonlyArray<number>) => string,
  options?: { readonly precision?: number | undefined; readonly fine?: number | undefined }
) => Drag.Spec<M, Choice>
