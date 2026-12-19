/**
 * The tagged unions the laws read from the packages they hold to account, told apart by tag: a scene's mark, a layout
 * rule, a board's events and what it has in hand, a recorder's event and a failure's reason. Each guard and matcher
 * is taken from `Data.taggedEnum`'s proxy once, here.
 */
import type * as Board from "@effect-diagram/board/Board"
import type * as Stage from "@effect-diagram/board/Stage"
import type * as Observe from "@effect-diagram/doc/Observe"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Data from "effect/Data"

const { $is: isMark, $match: matchMark } = /*#__PURE__*/ Data.taggedEnum<Scene.Mark>()
export { matchMark }
export const isRect = /*#__PURE__*/ isMark("Rect")
export const isPath = /*#__PURE__*/ isMark("Path")
export const isText = /*#__PURE__*/ isMark("Text")
export const isIcon = /*#__PURE__*/ isMark("Icon")

const { $is: isRule } = /*#__PURE__*/ Data.taggedEnum<Layout.Rule>()
export const isPin = /*#__PURE__*/ isRule("Pin")
export const isNudge = /*#__PURE__*/ isRule("Nudge")
export const isAlign = /*#__PURE__*/ isRule("Align")
export const isGap = /*#__PURE__*/ isRule("Gap")

const { $is: isBoardEvent } = /*#__PURE__*/ Data.taggedEnum<Board.Event>()
export const isEdited = /*#__PURE__*/ isBoardEvent("Edited")
export const isRefused = /*#__PURE__*/ isBoardEvent("Refused")

const { $is: isInput } = /*#__PURE__*/ Data.taggedEnum<Stage.Input>()
export const isKey = /*#__PURE__*/ isInput("Key")
export const isWheel = /*#__PURE__*/ isInput("Wheel")
export const isPinch = /*#__PURE__*/ isInput("Pinch")

const { $is: isInteraction } = /*#__PURE__*/ Data.taggedEnum<Stage.Interaction<unknown>>()
/** Whether a board or a stage has a part in hand. */
export const isDragging = /*#__PURE__*/ isInteraction("Dragging")
/** Whether a board or a stage has nothing in hand and nothing under the pointer. */
export const isIdle = /*#__PURE__*/ isInteraction("Idle")

const { $is: isObserved } = /*#__PURE__*/ Data.taggedEnum<Observe.Event>()
export const isWideEvent = /*#__PURE__*/ isObserved("WideEvent")

const { $is: isReason } = /*#__PURE__*/ Data.taggedEnum<Problem.DiagramError["reason"]>()
/** Whether a failure's reason is that the input was past its budget (`TooLarge`), which carries no problems. */
export const isTooLarge = /*#__PURE__*/ isReason("TooLarge")
