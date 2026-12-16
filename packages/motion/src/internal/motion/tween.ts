/**
 * The transitions a timeline shows between its scenes, from `@effect-diagram/morph/Transition`: the default length
 * and fade, a transition and its reduced form, and a mark faded. The morph itself lives in `@effect-diagram/morph`.
 */
import * as Transitions from "@effect-diagram/morph/Transition"
import type * as Scene from "@effect-diagram/scene/Scene"
import { clamp01, nonNeg } from "./curve.ts"
import { ms } from "./step.ts"

/** A transition's length (ms) when its options give none. */
export const DURATION = 200
/** The cross-fade (ms) a reduced motion cuts with when its options give none. */
export const FADE = 150

/** A transition's length in ms, as its options give it (`DURATION` unless they do). */
export const durationOf = (options: Transitions.TransitionOptions | undefined): number =>
  options?.duration === undefined ? DURATION : nonNeg(ms(options.duration), DURATION)

/** A transition between two scenes. */
export const between = (
  from: Scene.Scene,
  to: Scene.Scene,
  options?: Transitions.TransitionOptions
): Transitions.Transition => Transitions.between(from, to, options)

/** A transition's reduced form, at once: what stays put stays, everything else cross-fades over `fade` ms. */
export const softly = (
  from: Scene.Scene,
  to: Scene.Scene,
  options: Transitions.TransitionOptions,
  fade: number
): Transitions.Transition => Transitions.reduced(Transitions.between(from, to, options), { fade })

/** A transition's reduced form, keeping how its marks pair. */
export const reducedTransition = (
  m: Transitions.Transition,
  o?: { readonly fade?: number | undefined }
): Transitions.Transition => Transitions.reduced(m, o)

/** A mark at `f` of its opacity; `f` is held to 0 to 1, so a curve past its end never shows a mark more than drawn. */
export const faded = (m: Scene.Mark, f: number): Scene.Mark => ({
  ...m,
  paint: { ...m.paint, opacity: (m.paint?.opacity ?? 1) * clamp01(f) }
})
