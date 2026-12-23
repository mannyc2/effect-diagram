/**
 * Scenes blended. `blend` mixes any number of scenes by weight over the union of their keyed marks: every mark any
 * of them holds is drawn, at the opacity of the weights of the states that hold it (so a mark one state lacks fades
 * in or out instead of popping at a crossover), its geometry the weighted mean of theirs, directly. Shapes of
 * different kinds or counts are brought to one outline first, every corner of each kept and their windings matched;
 * an outline with fewer contours grows the missing ones from a point. A text is mixed as its drawn box (its edges,
 * line widths and size) when its words and face are the same; where they differ, each is drawn, laid in the box the
 * two mix to, their opacities crossing: the one drawn most keeps the id, each other is a copy under a name no mark
 * has, `id~1` and on. A blend of a scene that draws copies draws each as a text of its own, fading where it was, so
 * every text's opacity is continuous, a fade begun over a fade included. Transforms blend in polar form (`R(θ)·S`,
 * turns unwrapped about an anchor's), so a half turn stays a turn instead of collapsing; a group is drawn once, its
 * transform and opacity mixed across the states that draw it, so what it places moves as a mark does; colours written
 * out blend in premultiplied OKLab, and palette tokens as their palettes read them, light and dark apart, under a token
 * of the mix the blend's palette carries. A contrast guard can keep a text legible against the fill under it
 * throughout.
 *
 * `between` is the two-scene blend at a share, exactly `blend([a, b], [1 − t, t])`, and the one place OKLCH hue
 * blending is allowed. `blendInto` is `blend` writing its marks into a scene's own mark array, for a hot loop.
 * `Transition` puts a curve and a length on two scenes.
 *
 * @since 1.0.0
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Arr from "effect/Array"
import { blendScene } from "./internal/morph/blend.ts"
import { blendMatrices } from "./internal/morph/matrix.ts"
import { poseAt, posedOf } from "./internal/morph/pose.ts"

/**
 * How marks correspond across states: by `id`, by `part`, by data `key` (a text by its words) or data `row`, or by
 * nearness within a role (`near`, two-way transitions only). A list is tried in order; a function gives a mark's key.
 */
export type Match = "id" | "part" | "key" | "row" | "near"

/** How scenes blend: colour space, correspondence, transforms, outlines, contrast and pinned poses. */
export interface MorphOptions {
  /** Paint's colour space: premultiplied `"oklab"` (the default); OKLCH the shorter or longer way only two-way. */
  readonly space?: "oklab" | "oklch-shorter" | "oklch-longer" | undefined
  /** How marks correspond (`"id"` for a blend, `["id", "part", "key", "row"]` for a transition, unless given). */
  readonly match?: Match | ReadonlyArray<Match> | ((mark: Scene.Mark) => string | undefined) | undefined
  /** Given one-to-many correspondences, by mark id or part: a `whole` that splits into `pieces` (two-way only). */
  readonly splits?: ReadonlyArray<{ readonly whole: string; readonly pieces: ReadonlyArray<string> }> | undefined
  /** `"polar"` (the default: `R(θ)·S` with unwrapped turns, no collapse) or `"matrix"` (each entry averaged). */
  readonly transform?: "polar" | "matrix" | undefined
  /** Turns the `"shortest"` way round (the default: 350° to 10° turns +20°) or `"literal"`ly. */
  readonly rotation?: "shortest" | "literal" | undefined
  /** The state whose turn the others' unwrap about (0 unless given; a drag's start). */
  readonly anchor?: number | undefined
  /** The shortest segment a closed outline is cut to when two shapes differ, in world px (2 unless given). */
  readonly resample?: number | undefined
  /**
   * Keeps a text's colour at a WCAG contrast of at least `min` against the fill under it; a palette token's colour as
   * the light palette reads it and as the dark does. `hold` draws the text once, its colour taken toward black or white
   * on its own side of the fill as far as it must be; `crossfade` draws it in each of its colours, one over another, at
   * shares that keep them legible together. A text that goes from darker than its fill to lighter turns once, at one
   * moment: no colour between the two could be read there.
   */
  readonly contrast?: { readonly min: number; readonly policy: "hold" | "crossfade" } | undefined
  /** Poses held throughout the blend, by part or mark id: a dragged part stays where it is held. */
  readonly pinnedPoses?: ReadonlyMap<string, Scene.Pose> | undefined
}

/** The options of a blend of any number of states: premultiplied OKLab only (OKLCH is two-way). */
export interface BlendOptions extends Omit<MorphOptions, "space"> {
  /** Paint's colour space: premultiplied OKLab. */
  readonly space?: "oklab" | undefined
}

/** A state: a scene, or a prepared visual (its scene at rest). */
export type State = Scene.Scene | Visual.PreparedVisual

const sceneOf = (s: State): Scene.Scene => (Visual.isPreparedVisual(s) ? s.scene : s)

const empty = (): Scene.Scene => Scene.empty(0, 0)

/**
 * Any number of states blended by weight (scaled to sum to one) over the union of their keyed marks. Every mark's
 * opacity is the sum of the weights of the states that hold it (a text's that differ in words or face, each wording's
 * of the states that hold that); geometry is blended directly; the heaviest state gives the rest. The first state
 * when the weights sum to nothing; an empty scene when there are no states.
 */
export const blend = (
  states: ReadonlyArray<State>,
  weights: ReadonlyArray<number>,
  options?: BlendOptions
): Scene.Scene => blendScene(Arr.map(states, sceneOf), weights, options ?? {}) ?? empty()

/** Whether a scene's mark list is an array this module may write into. */
const writable = (marks: ReadonlyArray<Scene.Mark>): marks is Array<Scene.Mark> =>
  Arr.isArray(marks) && !Object.isFrozen(marks)

/**
 * `blend` for a hot loop: the blended marks are written into `out`'s own mark array (emptied first; a new one when it
 * is frozen), and the blend's scene, which holds that array, is returned. `out` is a buffer the caller owns.
 */
export const blendInto = (
  out: Scene.Scene,
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  options?: BlendOptions
): Scene.Scene => blendScene(states, weights, options ?? {}, writable(out.marks) ? out.marks : []) ?? out

/** Two states blended at `progress` (past either end too): exactly `blend([from, to], [1 − progress, progress])`. */
export const between = (
  from: State,
  to: State,
  progress: number,
  options?: MorphOptions
): Scene.Scene => blendScene([sceneOf(from), sceneOf(to)], [1 - progress, progress], options ?? {}) ?? empty()

/**
 * Transforms (a scene's camera, a group's or a mark's map) blended by weight in polar form: each turned, scaled and
 * sheared apart, turns unwrapped about the anchor's, each part averaged; the shift in a straight line. A half turn
 * stays a turn of the same area. A map that flips or flattens blends by its entries.
 */
export const blendTransforms = (
  transforms: ReadonlyArray<Scene.Matrix>,
  weights: ReadonlyArray<number>,
  options?: Pick<MorphOptions, "transform" | "rotation" | "anchor">
): Scene.Matrix => blendMatrices(transforms, weights, options)

/**
 * Poses read once, to be blended at any weights: each number some pose gives averaged, one that leaves it out standing
 * for none, and the point they turn about. What no blend makes (between a point and a share of the box) is the last's.
 */
export const poses = (list: ReadonlyArray<Scene.Pose>): (weights: ReadonlyArray<number>) => Scene.Pose => {
  const base = { pose: list.at(-1) }
  const posed = posedOf(Arr.map(list, (pose) => ({ pose })), base)
  return (weights) => (posed === undefined ? base.pose ?? {} : poseAt(posed, weights))
}
