/**
 * Contract C1, "Drawing" (specs/FINISH.md, frozen in M4 under D1, pilot first): what `Diagram.Drawing<M>` returns and
 * what `DrawEnv.previous` holds. Declarations only, type-checked by the test project and held by
 * `test/types/drawing-contract.type.test.ts`. Nothing here runs. Each decision carries a `Why:` line.
 *
 * D1's pilot draws a visual for three types (flowchart, sequence and pie); the other 30 give their scene, so the
 * contract takes both. Not frozen here: how a type builds its visual (the pilot's leaves bound by part are its own).
 */
import type * as Kernel from "effect-diagram/Kernel"
import type * as Layout from "effect-diagram/Layout"
import type * as Look from "effect-diagram/Look"
import type * as Observe from "effect-diagram/Observe"
import type * as Problem from "effect-diagram/Problem"
import type * as Scene from "effect-diagram/Scene"
import type * as Text from "effect-diagram/Text"
import type * as Visual from "effect-diagram/Visual"

/**
 * What a drawing gives: the scene it drew, or a sync visual that `draw` prepares (`Visual.prepareSync`) in the
 * attempt's look and measure over `DrawEnv.previous`.
 * Why a union: under D1 the 30 types not in the pilot keep giving scenes; a visual is what each moves to.
 * Why sync: a drawing is a plain resumable run, and `draw` has met any engine that waits before it runs.
 */
export type Picture = Scene.Scene | Visual.Visual<"sync">

/**
 * A type's drawing: plain code returning a resumable run.
 * Why `Kernel.Run<Picture>`, not `Effect`: fitting chains the attempts as one run the runtime slices (`Fit.run`); a
 * run that ends in a visual may still peek scenes on the way (a layout's best so far), which streams show.
 */
export interface Drawing<in M> {
  (model: M, env: DrawEnv): Kernel.Run<Picture>
}

/** What a drawing gets: everything explicit, nothing ambient. */
export interface DrawEnv {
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
   * Where the draw says what it does, read once from `Observe.Current` and bound to the draw's span; absent, nothing
   * is observed.
   * Why here (the observability ADR's route 2C, Phase 3): a drawing is plain code that cannot read the fiber's
   * context, so the draw hands the sink in and the drawing hands it on (`Draw.pictured`'s painting and lint,
   * `Visual.prepareSync`). Why optional: a drawing that ignores it, and an environment made without it, still hold.
   */
  readonly sink?: Observe.Sink | undefined
  /**
   * The last drawing as a prepared visual, given only to the attempt that drew it (its form, as tight and as turned).
   * Why a `PreparedVisual` (spec 05), not a `Scene`: its `scene` is the last scene a layout engine starts from, and a
   * visual is prepared over it, reusing its unchanged subtrees. A drawing given as a scene stands as one.
   * Why `| undefined`, not `Option`: every other optional field of the environment is; spec 05's `Option` is restated.
   */
  readonly previous: Visual.PreparedVisual | undefined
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
