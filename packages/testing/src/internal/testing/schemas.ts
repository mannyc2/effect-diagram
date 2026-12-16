/**
 * The number Schemas the laws draw their cases from: a whole number or a finite one within bounds, and a choice
 * counted round the places there are.
 */
import * as Schema from "effect/Schema"

/** A whole number from `minimum` to `maximum`, both in. */
export const int = (minimum: number, maximum: number) => Schema.Int.check(Schema.isBetween({ minimum, maximum }))

/** A finite number from `minimum` to `maximum`, both in. */
export const finite = (minimum: number, maximum: number) => Schema.Finite.check(Schema.isBetween({ minimum, maximum }))

/** A choice among however many places there are, counted round them: a whole number from 0 to 255. */
export const Pick255 = /*#__PURE__*/ int(0, 255)
