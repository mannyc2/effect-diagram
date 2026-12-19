/**
 * What a story is, apart from how it is built and drawn: its brand, its entries and the three ways an entry inherits
 * (D2's rules, kept apart), what one is built with, and what compiling one gives. `Story` re-exports them.
 */
import type * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Transition from "@effect-diagram/morph/Transition"
import type * as Motion from "@effect-diagram/motion/Motion"
import type * as Look from "@effect-diagram/scene/Look"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Visual from "@effect-diagram/scene/Visual"
import type { NonEmptyReadonlyArray } from "effect/Array"
import type * as Duration from "effect/Duration"
import type * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import type { Diagram, Drawn, DrawOptions } from "./diagramTypes.ts"

export const TypeId = "~effect-diagram/core/Story" as const
export type TypeId = typeof TypeId

/**
 * How an entry inherits (D2's three rules, kept apart): the `base` is the story's first board; a `layer` is a fresh
 * board that inherits nothing; a `scenario` inherits from the base only, never from another scenario; a `step`
 * inherits from the step before it (the first from the base).
 */
export type Kind = "base" | "layer" | "scenario" | "step"

/** What an entry is drawn and played with besides its model. */
export interface EntryOptions {
  /** A look override over the look the story is drawn in, for this entry only. */
  readonly look?: Look.Override | undefined
  /** How the story moves into this entry (`Transition.between`'s options: 200 ms, ease-in-out, unless given). */
  readonly transition?: Transition.TransitionOptions | undefined
  /** How long the entry rests once it is in, before the next moves in (a number is ms; the story's `hold` unless given). */
  readonly hold?: Duration.Input | undefined
}

/** One board of a story: its model, worked out when it was added, and where it came from. */
export interface Entry<M> {
  readonly id: string
  readonly kind: Kind
  /** The model this entry draws. */
  readonly model: M
  /**
   * The id of the entry it inherits from: the base, for a scenario and the first step; the step before, for a later
   * step; none, for the base and a layer.
   */
  readonly from: string | undefined
  /** What changed from `from`'s model, as the diagram's `differ` diffs them: empty for the base and a layer. */
  readonly patch: Patch.Patch
  /** The patch as given when it did not apply: nothing changed, `problems` says why, and `toSpec` writes it back. */
  readonly refused?: Patch.Patch | undefined
  readonly look: Look.Override | undefined
  readonly transition: Transition.TransitionOptions | undefined
  /** Its rest in ms, when it was given one. */
  readonly holdMs: number | undefined
  /** What went wrong adding it: a patch that did not apply leaves the model it was applied to, and says why here. */
  readonly problems: ReadonlyArray<Problem.Problem>
}

/**
 * A storyboard of one diagram type (`Pipeable`, `Inspectable`): a base and the entries added after it, each with its
 * model worked out as it was added, in the order they play.
 */
export interface Story<M, E = M> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: TypeId
  readonly diagram: Diagram<M, E>
  /** The base first, then every entry in the order added. */
  readonly entries: NonEmptyReadonlyArray<Entry<M>>
}

/** How a story is drawn and played: a draw's options, a rest between entries, and the audit's text floor. */
export interface CompileOptions extends DrawOptions {
  /** How long each entry rests once it is in (a number is ms; 600 ms unless given). */
  readonly hold?: Duration.Input | undefined
}

/**
 * A story compiled: every entry drawn (each step seeded from the drawing before it), the timeline that plays them in
 * order, a label at each entry's id, and what drawing and the timeline's audit found.
 */
export interface CompiledStory<M> {
  /** The entries' ids, in the order played. */
  readonly ids: ReadonlyArray<string>
  /** Every entry drawn, in order. */
  readonly drawn: ReadonlyArray<Drawn<M>>
  /** The timeline playing the entries in order: a `Motion.Timeline`, so it films, plays and audits as any other. */
  readonly timeline: Motion.Timeline
  /** The entries as prepared visuals, in order. */
  readonly prepared: ReadonlyArray<Visual.PreparedVisual>
  /** The entries' scenes, in order. */
  readonly scenes: ReadonlyArray<Scene.Scene>
  /** What adding and drawing the entries found, each problem once. */
  readonly problems: ReadonlyArray<Problem.Problem>
  /** What `Motion.audit` finds on the timeline: text too small or outside the safe area, and when. */
  readonly audit: ReadonlyArray<Motion.Finding>
}
