/**
 * The Schema of a Motion plan: the one contract every presenter plays, held in a board's Model as it is, with no
 * cast back. `Motion.ts` takes its types from here, so the two can't drift; drawing a frame loads none of it.
 */
import { Schema } from "effect"
import * as MarkSchema from "../../model/MarkSchema.ts"

/**
 * An easing given as data: a cubic Bézier from (0, 0) to (1, 1) through (x1, y1) and (x2, y2), as CSS's
 * cubic-bezier() takes it, x1 and x2 from 0 to 1, or a line through evenly spaced points from the start to the
 * end, as CSS's linear() takes it.
 */
export const Curve = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("bezier"), x1: Schema.Finite, y1: Schema.Finite, x2: Schema.Finite, y2: Schema.Finite }),
  Schema.Struct({ kind: Schema.Literal("points"), values: Schema.Array(Schema.Finite) })
])

/** How a motion eases: one of three by name, or a curve. */
export const Easing = Schema.Union([Schema.Literals(["cubic-out", "elastic-out", "linear"]), Curve])

/** How a picture moves to another: for how long, in milliseconds, and how it eases. */
export const Transition = Schema.Struct({ duration: Schema.Finite, easing: Easing })

/**
 * A track's own time, where it has one: `span`, the shares of the plan's time it starts and ends at, and its own
 * easing. A track with neither moves for all the plan's time, as the plan eases. A line that comes or goes with
 * `trace` is drawn on or off along its length, in place of a fade.
 */
const Timing = {
  span: Schema.optional(Schema.Tuple([Schema.Finite, Schema.Finite])),
  easing: Schema.optional(Easing),
  trace: Schema.optional(Schema.Literal(true))
}

/** One mark's part in a motion: in both pictures, where it may be the same in each, only in the new one, or only in the old. */
export const Track = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("stays"), from: MarkSchema.Mark, to: MarkSchema.Mark, isChanged: Schema.Boolean, ...Timing }),
  Schema.Struct({ kind: Schema.Literal("enters"), to: MarkSchema.Mark, ...Timing }),
  Schema.Struct({ kind: Schema.Literal("leaves"), from: MarkSchema.Mark, ...Timing })
])

export const Plan = Schema.Struct({
  transition: Transition,
  /** The picture on screen when the motion began, and the one it ends on. */
  from: MarkSchema.Picture,
  to: MarkSchema.Picture,
  /** The new picture's marks in its order, then the marks only the old one has. */
  tracks: Schema.Array(Track)
})
