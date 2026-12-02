/**
 * Responsiveness: a drawing adapts to the width it is given rather than shrinking.
 *
 * Step 2 declares a form, which `Diagram.Drawable` lists; step 5 (Fit) adds the ladder that runs them.
 *
 * @since 1.0.0
 */
import type * as Layout from "./Layout.ts"
import type * as Patch from "./Patch.ts"

/** A named way to draw a type at some widths. */
export interface Form<in M> {
  readonly name: string
  /** Settings this form wants; only keys the author left unset are taken. */
  readonly settings?: ((model: M, width: number) => Layout.Settings) | undefined
  /**
   * A restatement of the model for this form (edge labels as numbered notes, a long title shortened with the full
   * text kept for screen readers), reported in `fit.changes` and as problems. Never removes a part silently.
   */
  readonly restate?: ((model: M, width: number) => Patch.Patch) | undefined
  /** `false`: the form has nothing to tighten (a chart, a track type), so the ladder does not lay it out twice. */
  readonly tight?: false | undefined
}
