/** What this package's tests share: the guards of a mark's kind (a test never reads a `_tag`), and a measure of half a font's
 * size a character, so that a label's width is counted and not looked up. */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Text from "@effect-diagram/text/Text"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

/** A mark's guards and matcher. */
export const { $is: markIs, $match: matchMark } = /*#__PURE__*/ Data.taggedEnum<Scene.Mark>()

/** A box, its corners maybe round. */
export const isRect = /*#__PURE__*/ markIs("Rect")

/** Words. */
export const isText = /*#__PURE__*/ markIs("Text")

/** A line or any shape written as an outline. */
export const isPath = /*#__PURE__*/ markIs("Path")

/** An ellipse. */
export const isEllipse = /*#__PURE__*/ markIs("Ellipse")

/** A picture. */
export const isImage = /*#__PURE__*/ markIs("Image")

/** An icon. */
export const isIcon = /*#__PURE__*/ markIs("Icon")

/** The font `half` measures: at size 16 each character is 8 wide and a line 20 high. */
export const font: Text.Font = { family: "half", size: 16 }

/** A table of half the font's size a character, with no kerning. */
export const half: Text.Table = { unitsPerEm: 2, ascent: 2, descent: 0, advance: () => 1, kern: () => 0 }

/** The measure of `half`, for every family. */
export const measure: Text.Measure = Text.fromTables(new Map([["half", half]]))

/** A draw's text service that measures by `measure`, whatever the font. */
export const measured: Layer.Layer<Text.TextMetrics> = /*#__PURE__*/ Layer.succeed(
  Text.TextMetrics,
  Text.TextMetrics.of({ prepare: () => Effect.succeed(measure) })
)
