/**
 * A font a test measures words by: every letter as wide as every other, so a drawing's sizes don't hang on Geist's
 * table and a test can say them in numbers.
 *
 * @since 0.1.0
 */
import type { Measure } from "../internal/text/Measure.ts"
import type * as Font from "../text/Font.ts"

/**
 * A font whose measure gives `width` pixels for each letter, and `bold` for each letter of a weight of 600 or more,
 * the same as `width` where it isn't given. Provide it as `Font.Current`, or give a drawer it as
 * `Drawer.fromOptions({ font })`; its `measure` alone is what a type's own draw, or the words' own, takes.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const fixed = (width: number, bold: number = width): Font.Font & Readonly<{ measure: Measure }> => ({
  family: "Fixed",
  measure: (text, font) => text.length * ((font.weight ?? 400) >= 600 ? bold : width)
})
