/**
 * The font a host sets a diagram's words in: its family, the family its code is set in, how wide its words are, and
 * the files it's drawn from. A host provides one as `Font.Current`, and a drawer made where it's provided measures
 * with it (`Drawer.make`). Geist is the default, measured by the package's own table of its widths.
 *
 * @since 0.1.0
 */
import { Context } from "effect"
import * as Measure from "../internal/text/Measure.ts"

/**
 * A font's packed width and kerning table for one face.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Table = Measure.Table

/**
 * Packs a map of kerning pair adjustments into a table's sparse representation.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const kerningOf = Measure.kerningOf

/**
 * A measure function built from a font's regular, optional bold, and optional monospace tables.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const table = Measure.table

/**
 * A font: the family a page names for words and for code, how wide a run of words is in it, and the files it's read
 * from, which a PNG is drawn with. Left out, `measure` is Geist's table of widths, the package's own.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Font = Readonly<{
  /** The family the words are set in, as a page's CSS names it. */
  family: string
  /** The family code is set in. */
  mono?: string | undefined
  /** How wide words are: a function from a run of text and its font to its width. Geist's table where it's left out. */
  measure?: Measure.Measure | undefined
  /** The font's files, by their paths, for a writer that draws the words itself, as a PNG's does. */
  files?: ReadonlyArray<string> | undefined
}>

/**
 * A font from its family and what else it gives.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make = (font: Font): Font => font

/**
 * Geist and Geist Mono, the font the site and `Svg.render` set words in, measured by the package's own table, which it
 * leaves out of the value so a page that measures nothing loads none of it.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const geist: Font = { family: "Geist", mono: "Geist Mono" }

/**
 * The font a host sets words in: Geist, unless the host provides another, as
 * `Effect.provideService(Font.Current, font)`.
 *
 * @stability unstable
 * @category services
 * @since 0.1.0
 */
export const Current = /* @__PURE__ */ Context.Reference<Font>("effect-diagram/text/Font", { defaultValue: () => geist })
