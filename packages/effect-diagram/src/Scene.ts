/**
 * A scene is what every type draws to and the only input to SVG, PNG, the board, motion, hit-testing and drag.
 *
 * Step 2 holds only a scene's frame, so `Diagram.Drawing` has its output type; step 3 (Paint) declares the marks,
 * the fit, the palette, the layout problems and the named points.
 *
 * @since 1.0.0
 */

/** A drawn diagram. */
export interface Scene {
  readonly type: string
  readonly width: number
  readonly height: number
  readonly title: string
  /** Prose for screen readers and agents. */
  readonly description: string
  /** True while a sliced layout is still running. */
  readonly provisional: boolean
}
