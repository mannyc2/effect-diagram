/**
 * The tests' guards and matchers for the library's tagged unions, taken once from `Data.taggedEnum` (PAT-04): a test
 * tells a mark, a fill or an effect apart through these, never by its `_tag`. A union only one test file reads gets its
 * guards in that file, hoisted the same way.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Data from "effect/Data"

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
