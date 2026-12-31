/**
 * A scene's unions told apart, with no Schema: a mark's kind, a fill's, an effect's and a clip's, through
 * `Data.taggedEnum`. Each guard and matcher is taken from the proxy once, here, so a check in a per-mark loop is a plain
 * call that allocates nothing; a guard narrows, a matcher is exhaustive.
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type { ClipShape, EffectDef, FillDef, Icon, Image, Mark, Text } from "./sceneTypes.ts"

const { $match: markMatch } = /*#__PURE__*/ Data.taggedEnum<Mark>()

/** Whether a value can be asked for its tag: any can that is there. */
const isThere = (u: unknown): u is { readonly _tag?: unknown } => u !== undefined && u !== null

/** A guard of one kind of mark, by its tag. */
// pattern-exception: PAT-04 — asked of every mark at each step of a draw and a write (bench: drawing the 33 types' fixtures through $is, 1.017x on Bun and 1.028x on Node; the fence in .oxlintrc.json)
const isMark = <Tag extends Mark["_tag"]>(tag: Tag) => (u: unknown): u is Extract<Mark, { readonly _tag: Tag }> =>
  isThere(u) && u._tag === tag

/** A mark's matcher: one case per kind. Hoisted with module-level cases, it is one call that allocates nothing. */
export const matchMark: Data.TaggedEnum.Constructor<Mark>["$match"] = markMatch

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

/** A mark drawn as a shape, by an outline: a rectangle, an ellipse or a path. */
export const isShape = (m: Mark): m is Exclude<Mark, Text | Icon | Image> => isRect(m) || isEllipse(m) || isPath(m)
/** A mark drawn by its box, a rectangle's or a picture's, with its round corners. */
export const isBoxed = /*#__PURE__*/ Predicate.or(isRect, isImage)
/** Words or an icon: a mark drawn as glyphs in its box, with no outline of its own. */
export const isGlyph = /*#__PURE__*/ Predicate.or(isText, isIcon)

const { $is: isFill, $match: fillMatch } = /*#__PURE__*/ Data.taggedEnum<FillDef>()

/** A fill's matcher: one case per gradient or pattern. */
export const matchFill: Data.TaggedEnum.Constructor<FillDef>["$match"] = fillMatch

/** A pattern fill, not a gradient. */
export const isPattern = /*#__PURE__*/ isFill("Pattern")

const { $is: isEffect, $match: effectMatch } = /*#__PURE__*/ Data.taggedEnum<EffectDef>()

/** An effect's matcher: one case per kind. */
export const matchEffect: Data.TaggedEnum.Constructor<EffectDef>["$match"] = effectMatch

/** A sticker effect. */
export const isSticker = /*#__PURE__*/ isEffect("Sticker")
/** A grain effect. */
export const isGrain = /*#__PURE__*/ isEffect("Grain")
/** An effect of one colour of its own: a shadow, a glow or a sticker's outline. */
export const isTinted = /*#__PURE__*/ Predicate.or(
  /*#__PURE__*/ Predicate.or(/*#__PURE__*/ isEffect("Shadow"), /*#__PURE__*/ isEffect("Glow")),
  isSticker
)

const { $match: clipMatch } = /*#__PURE__*/ Data.taggedEnum<ClipShape>()

/** A clip's matcher: one case per shape. */
export const matchClip: Data.TaggedEnum.Constructor<ClipShape>["$match"] = clipMatch
