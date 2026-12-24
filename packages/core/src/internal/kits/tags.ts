/**
 * The tagged unions the core reads from the packages under it, told apart by tag: a layout rule and a
 * failure's reason. Each guard and matcher is taken from `Data.taggedEnum`'s proxy once, here, so a loop over the
 * rules or the marks reads no proxy and builds no closure.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Layout from "@effect-diagram/layout/Layout"
import * as Data from "effect/Data"

const { $is: isRule, $match: matchRule } = /*#__PURE__*/ Data.taggedEnum<Layout.Rule>()
export { matchRule }
export const isPin = /*#__PURE__*/ isRule("Pin")
export const isNudge = /*#__PURE__*/ isRule("Nudge")
export const isAlign = /*#__PURE__*/ isRule("Align")
export const isOrder = /*#__PURE__*/ isRule("Order")
export const isGap = /*#__PURE__*/ isRule("Gap")
export const isPort = /*#__PURE__*/ isRule("Port")
export const isGroup = /*#__PURE__*/ isRule("Group")
export const isSize = /*#__PURE__*/ isRule("Size")

const { $is: isReason } = /*#__PURE__*/ Data.taggedEnum<Problem.DiagramError["reason"]>()
/** Whether a failure's reason is that the input was past its budget (`TooLarge`), which carries no problems. */
export const isTooLarge = /*#__PURE__*/ isReason("TooLarge")
