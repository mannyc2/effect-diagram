/**
 * Looks: the metrics a drawing is laid out with and the paint it is drawn in, as explicit values.
 *
 * Step 2 holds only a look's name, so `Diagram.Context` can carry the look; step 3 (Paint) declares tokens,
 * metrics, palettes, shapes, markers, rules and the five looks.
 *
 * @since 1.0.0
 */

export interface Look {
  readonly name: string
}
