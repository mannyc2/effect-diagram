/**
 * The scene's tagged unions told apart: a mark's kind, a fill's, an effect's and a clip's, through `Data.taggedEnum`.
 * Each guard and matcher is taken from the proxy once, here, so a check in a per-mark loop is a plain call that
 * allocates nothing; a guard narrows, a matcher is exhaustive.
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type * as Scene from "./sceneTypes.ts"

const { $is: isMark, $match: matchMark } = /*#__PURE__*/ Data.taggedEnum<Scene.Mark>()

/** A mark's matcher: one case per kind. Hoisted with module-level cases, it is one call that allocates nothing. */
export { matchMark }

/** A rectangle mark. */
export const isRect = /*#__PURE__*/ isMark("Rect")
/** An ellipse mark. */
export const isEllipse = /*#__PURE__*/ isMark("Ellipse")
/** A path mark. */
export const isPath = /*#__PURE__*/ isMark("Path")
/** A text mark. */
export const isText = /*#__PURE__*/ isMark("Text")
/** An icon mark. */
export const isIcon = /*#__PURE__*/ isMark("Icon")
/** An image mark. */
export const isImage = /*#__PURE__*/ isMark("Image")

/** A mark drawn by its box, a rectangle's or a picture's, with its round corners. */
export const isBoxed = /*#__PURE__*/ Predicate.or(isRect, isImage)
/** Words or an icon: a mark drawn as glyphs in its box, with no outline of its own. */
export const isGlyph = /*#__PURE__*/ Predicate.or(isText, isIcon)

const { $is: isFill } = /*#__PURE__*/ Data.taggedEnum<Scene.FillDef>()

/** A pattern fill, not a gradient. */
export const isPattern = /*#__PURE__*/ isFill("Pattern")

const { $is: isEffect, $match: matchEffect } = /*#__PURE__*/ Data.taggedEnum<Scene.EffectDef>()

/** An effect's matcher: one case per kind. */
export { matchEffect }

/** A sticker effect. */
export const isSticker = /*#__PURE__*/ isEffect("Sticker")
/** A grain effect. */
export const isGrain = /*#__PURE__*/ isEffect("Grain")
/** An effect of one colour of its own: a shadow, a glow or a sticker's outline. */
export const isTinted = /*#__PURE__*/ Predicate.or(
  /*#__PURE__*/ Predicate.or(/*#__PURE__*/ isEffect("Shadow"), /*#__PURE__*/ isEffect("Glow")),
  isSticker
)

const { $match: matchClip } = /*#__PURE__*/ Data.taggedEnum<Scene.ClipShape>()

/** A clip's matcher: one case per shape. */
export { matchClip }
