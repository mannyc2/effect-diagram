/**
 * What the tests of the layouts inside a visual share: words measured by their number of characters, so no font is
 * needed, and a visual drawn or prepared with them.
 */
import * as Visual from "@effect-diagram/scene/Visual"

/** Each character 8 px wide, and every text one line 16 px high. */
const measure: NonNullable<Visual.CompileOptions["measure"]> = ({ text }) => {
  const width = text.length * 8
  return { width, height: 16, ascent: 12, lines: [text], widths: [width], truncated: false }
}

/** A visual drawn at rest. */
export const compile = /*#__PURE__*/ Visual.compile({ measure })

/** A visual prepared, for what is asked of a preparation. */
export const prepare = /*#__PURE__*/ Visual.prepare({ measure })

/** A box of a size, by its id. */
export const box = (id: string, width: number, height: number) => Visual.rect({ width, height }).pipe(Visual.withId(id))
