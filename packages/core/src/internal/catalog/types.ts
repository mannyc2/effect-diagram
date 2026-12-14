/**
 * A diagram's drags, in its own words: what a drop does to a diagram (`Choice`: a patch and layout rules), which
 * gesture made it, and how a type and a page put their drags over the generated ones (`Draggable`, `Override`).
 */
import type * as Part from "@effect-diagram/doc/Part"
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Drag from "@effect-diagram/drag/Drag"
import type * as Layout from "@effect-diagram/layout/Layout"

/** Which kind of drag made a choice: into a parent, a place in order, a move, a value, a line's end, or one's own. */
export type Gesture = "into" | "order" | "move" | "value" | "end" | "custom"

/** What a drop on a diagram does: its key (one state per key), its words, the patch and the layout rules it writes. */
export interface Choice {
  readonly key: string
  readonly gesture: Gesture
  /** In words, for screen readers, the keyboard and agents: "Move Review into Approvals". */
  readonly label: string
  readonly patch: Patch.Patch
  readonly layout: ReadonlyArray<Layout.Rule>
}

/** A diagram's drag spec: its actions are `Choice`s. */
export type Node<M> = Drag.Spec<M, Choice>

/** A type's or a page's drags over the generated ones, told the press. */
export interface Override<M> {
  (generated: Generated<M>, model: M, part: Part.Ref, press: Drag.Press): Drag.Spec<M, Choice>
}

/** What a diagram's drags are generated from: its parts, its engines, and its own drags. */
export interface Draggable<M> {
  /** The parts, their collections and references: what a drag may change. */
  readonly catalog: Part.Catalog
  /** The engines the type lays out with; a move writes the rules the scene's engine honours. */
  readonly engines: ReadonlyArray<Layout.Engine>
  /** The type's own drags; absent, `generated.all`. */
  readonly drag?: Override<M> | undefined
}

/** A part's generated drags, one spec per gesture it has. */
export interface Generated<M> {
  /** The part where it is: a drop there changes nothing. */
  readonly stay: Drag.Spec<M, Choice>
  readonly into: Drag.Spec<M, Choice> | undefined
  readonly order: Drag.Spec<M, Choice> | undefined
  readonly move: Drag.Spec<M, Choice> | undefined
  readonly value: Drag.Spec<M, Choice> | undefined
  readonly end: Drag.Spec<M, Choice> | undefined
  /** The default: `closest` of the gestures the part has, floating, back to `stay` past 48 px. */
  readonly all: Drag.Spec<M, Choice>
}
