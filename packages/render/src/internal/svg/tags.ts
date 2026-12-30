/**
 * What the writers tell apart beside `Scene`'s own guards, through `Data.taggedEnum`: a mark but a picture, a node (a
 * mark, a posed mark, the camera, a group's run or a layer) and an effect. Each guard and matcher is taken from its
 * proxy once, here, so a check in a per-node loop is a plain call that allocates nothing; a guard narrows, a matcher
 * is exhaustive.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Data from "effect/Data"

/** A mark the writer draws by itself, whatever the drawing: one case per kind but `Image` and `Text`. */
export const { $match: matchDrawn } = /*#__PURE__*/ Data.taggedEnum<Exclude<Scene.Mark, Scene.Image | Scene.Text>>()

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

const { $is: isEffect } = /*#__PURE__*/ Data.taggedEnum<Scene.EffectDef>()

/** A shadow effect. */
export const isShadow = /*#__PURE__*/ isEffect("Shadow")
/** A sticker effect. */
export const isSticker = /*#__PURE__*/ isEffect("Sticker")
/** A glow effect. */
export const isGlow = /*#__PURE__*/ isEffect("Glow")
/** A blur effect. */
export const isBlur = /*#__PURE__*/ isEffect("Blur")
