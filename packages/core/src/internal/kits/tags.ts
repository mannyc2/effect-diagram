/**
 * A failure's reason, told apart by its tag. The guard is taken from `Data.taggedEnum`'s proxy once, here, so a loop
 * reads no proxy and builds no closure.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Data from "effect/Data"

const { $is: isReason } = /*#__PURE__*/ Data.taggedEnum<Problem.DiagramError["reason"]>()
/** Whether a failure's reason is that the input was past its budget (`TooLarge`), which carries no problems. */
export const isTooLarge = /*#__PURE__*/ isReason("TooLarge")
