/**
 * The scene's unions as the writers tell them apart, through `Data.taggedEnum`: a mark's kind, a node's (a mark, a
 * posed mark, the camera, a group's run or a layer), a fill's, an effect's and a clip's. Each guard and matcher is
 * taken from its proxy once, here, so a check in a per-node loop is a plain call that allocates nothing; a guard
 * narrows, a matcher is exhaustive.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"

const { $is: isMark } = /*#__PURE__*/ Data.taggedEnum<Scene.Mark>()

/** A text mark. */
export const isText = /*#__PURE__*/ isMark("Text")
/** An image mark. */
export const isImage = /*#__PURE__*/ isMark("Image")
/** A mark drawn as a shape: a rectangle, an ellipse or a path. */
export const isShape = /*#__PURE__*/ Predicate.or(
  /*#__PURE__*/ Predicate.or(/*#__PURE__*/ isMark("Rect"), /*#__PURE__*/ isMark("Ellipse")),
  /*#__PURE__*/ isMark("Path")
)

/** A mark the writer draws as an element of its own, its picture aside: one case per kind but `Image`. */
export const { $match: matchDrawn } = /*#__PURE__*/ Data.taggedEnum<Exclude<Scene.Mark, Scene.Image>>()

const { $is: isNode, $match: matchNode } = /*#__PURE__*/ Data.taggedEnum<Scene.Nested>()

/** A node's matcher: one case per mark, the posed mark, the camera, a group's run and a layer. */
export { matchNode }

/** The camera's node: what the world holds, through the camera's map. */
export const isCamera = /*#__PURE__*/ isNode("Camera")
/** A group's run: its map, opacity, clip, effects and blend, and what it holds. */
export const isGroup = /*#__PURE__*/ isNode("Group")
/** A layer's run. */
export const isLayer = /*#__PURE__*/ isNode("Layer")
/** A mark with its pose. */
export const isPosed = /*#__PURE__*/ isNode("Posed")

/** A fill's matcher: one case per gradient or pattern. */
export const { $match: matchFill } = /*#__PURE__*/ Data.taggedEnum<Scene.FillDef>()

const { $is: isEffect, $match: matchEffect } = /*#__PURE__*/ Data.taggedEnum<Scene.EffectDef>()

/** An effect's matcher: one case per kind. */
export { matchEffect }

/** A shadow effect. */
export const isShadow = /*#__PURE__*/ isEffect("Shadow")
/** A sticker effect. */
export const isSticker = /*#__PURE__*/ isEffect("Sticker")
/** A glow effect. */
export const isGlow = /*#__PURE__*/ isEffect("Glow")
/** A blur effect. */
export const isBlur = /*#__PURE__*/ isEffect("Blur")

/** A clip's matcher: one case per shape. */
export const { $match: matchClip } = /*#__PURE__*/ Data.taggedEnum<Scene.ClipShape>()
