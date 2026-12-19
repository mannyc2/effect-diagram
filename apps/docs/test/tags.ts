/**
 * The docs tests' guards for the tagged unions several of them read, taken once (PAT-04): a test tells a mark, a
 * board's event, what a board has in hand or a page's block apart through these, never by its `_tag`. A union only one
 * test file reads gets its guards in that file, hoisted the same way.
 */
import type * as Board from "effect-diagram/Board"
import type * as Scene from "effect-diagram/Scene"
import type * as Stage from "effect-diagram/Stage"
import * as Data from "effect/Data"
import { Block } from "../src/Page.ts"

const { $is: markIs } = /*#__PURE__*/ Data.taggedEnum<Scene.Mark>()

/** A box, its corners maybe round. */
export const isRect = /*#__PURE__*/ markIs("Rect")

/** Words. */
export const isText = /*#__PURE__*/ markIs("Text")

/** A line or any shape written as an outline. */
export const isPath = /*#__PURE__*/ markIs("Path")

/** An ellipse. */
export const isEllipse = /*#__PURE__*/ markIs("Ellipse")

/** An icon. */
export const isIcon = /*#__PURE__*/ markIs("Icon")

const { $is: eventIs } = /*#__PURE__*/ Data.taggedEnum<Board.Event>()

/** A change that landed on the board's model. */
export const isEdited = /*#__PURE__*/ eventIs("Edited")

/** A change the board refused. */
export const isRefused = /*#__PURE__*/ eventIs("Refused")

const { $is: interactionIs } = /*#__PURE__*/ Data.taggedEnum<Stage.Interaction<unknown>>()

/** Whether a board or a stage has a part in hand. */
export const isDragging = /*#__PURE__*/ interactionIs("Dragging")

const { $is: blockIs } = /*#__PURE__*/ Data.taggedEnum<Block>()

/** A page's prose: a text block or a note. */
export const isProse = /*#__PURE__*/ Block.isAnyOf(["text", "note"])

/** A page's block of code. */
export const isCode = /*#__PURE__*/ blockIs("code")
