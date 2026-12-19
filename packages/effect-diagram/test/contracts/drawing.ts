/**
 * Contract C1 v2, "Drawing" (specs/FINISH.md, frozen in M4 under D1, pilot first; an Effect since 3.0): what `Diagram.Drawing<M>` returns and
 * what `DrawAttempt.previous` holds. Declarations only, type-checked by the test project and held by
 * `test/types/drawing-contract.type.test.ts`. Nothing here runs. Each decision carries a `Why:` line.
 *
 * D1's pilot draws a visual for three types (flowchart, sequence and pie); the other 30 give their scene, so the
 * contract takes both. Not frozen here: how a type builds its visual (the pilot's leaves bound by part are its own).
 */
import type * as Kernel from "effect-diagram/Kernel"
import type * as Layout from "effect-diagram/Layout"
import type * as Look from "effect-diagram/Look"
import type * as Problem from "effect-diagram/Problem"
import type * as Scene from "effect-diagram/Scene"
import type * as Solver from "effect-diagram/Solver"
import type * as Text from "effect-diagram/Text"
import type * as Visual from "effect-diagram/Visual"
import type * as Effect from "effect/Effect"

/**
 * What a drawing gives: the scene it drew, or a visual that `draw` prepares (`Visual.prepare`) in the attempt's
 * look and measure over `DrawAttempt.previous`.
 * Why a union: under D1 the 30 types not in the pilot keep giving scenes; a visual is what each moves to.
 * Why any visual: there is one kind, and a custom layout whose solve waits holds up its own draw alone.
 */
export type Picture = Scene.Scene | Visual.Visual

/**
 * A type's drawing: an Effect of its picture.
 * Why an `Effect`, not a resumable run: it waits where it must, on an engine, a solver or a custom layout, so one pass
 * draws a model, and its failures are typed. A long one yields by `Kernel.cooperative`, whose `peek` may show the
 * scenes it has on the way (`Kernel.Provisional`), which streams show.
 * Why `R = never` for a diagram's (`Drawable.drawing`): all it reads is in its `DrawAttempt`. `R` is for a drawing
 * one composes on one's own.
 */
export interface Drawing<in M, R = never> {
  (model: M, attempt: DrawAttempt): Effect.Effect<Picture, Solver.LayoutError | Kernel.BudgetExceeded, R>
}

/** What a drawing gets for one attempt: everything explicit, nothing ambient. */
export interface DrawAttempt {
  readonly look: Look.Look
  /**
   * The look's rules resolved for this model.
   * Why `Resolved`, not `Styles`: a drawing that gives a visual paints its marks with it (`Look.paint`), as `draw`
   * would, so the draw's painting leaves them as they are and the preparation is the drawing.
   */
  readonly style: Look.Resolved
  readonly width: number | undefined
  readonly measure: Text.Measure
  readonly settings: Layout.Settings
  readonly engines: ReadonlyArray<Layout.Engine>
  /**
   * The last drawing as a prepared visual, given only to the attempt that drew it (its form, as tight and as turned).
   * Why a `PreparedVisual` (spec 05), not a `Scene`: its `scene` is the last scene a layout engine starts from, and a
   * visual is prepared over it, reusing its unchanged subtrees. A drawing given as a scene stands as one.
   * Why `| undefined`, not `Option`: every other optional field of the environment is; spec 05's `Option` is restated.
   */
  readonly previous: Visual.PreparedVisual | undefined
  /**
   * What the form's `needs` worked out for this attempt (`Fit.Need.prepared`), so a drawing measures its parts once.
   * Why `unknown`: it is the type's own, handed from its `needs` to its drawing, which checks what it gets.
   */
  readonly prepared?: unknown
}

/** What a draw takes besides the model (the field C1 changes). */
export interface DrawOptionsPrevious {
  /**
   * The last drawing of this diagram, as its prepared visual (`Drawn.prepared`) or its scene.
   * Why both: a caller that kept only the scene (a story step, a law, a board) still draws from it.
   */
  readonly previous?: Visual.PreparedVisual | Scene.Scene | undefined
}

/** A drawing and everything found on the way. */
export interface Drawn<M = unknown> {
  readonly model: M
  /**
   * The drawing as a prepared visual, whose `scene` is `scene` and which `Visual.evaluate` with no options gives as
   * `scene`. Why: `Visual.prepare`'s own for a type that draws a visual, so Stage 2 (poses, opacities, paints by a
   * part's key) works on the drawing; the scene standing as one for the rest.
   */
  readonly prepared: Visual.PreparedVisual
  readonly scene: Scene.Scene
  readonly problems: ReadonlyArray<Problem.Problem>
  readonly form: string
}
