/**
 * The tagged unions the laws read from the packages they hold to account, told apart by tag: a board's events and what
 * it has in hand, and a recorder's event. Each guard is taken from `Data.taggedEnum`'s proxy once, here.
 */
import type * as Board from "@effect-diagram/board/Board"
import type * as Stage from "@effect-diagram/board/Stage"
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Data from "effect/Data"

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
