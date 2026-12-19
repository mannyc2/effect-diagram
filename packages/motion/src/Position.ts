/**
 * Where a clip goes on a timeline (GSAP's position grammar, as data): after the clip added before it ends, with it,
 * at the timeline's end, at a label, at a time, or a percent of a clip's length from the one before. Each offset is
 * a `Duration.Input` (a number is ms, negative overlaps), parsed once here; the position keeps ms.
 *
 * `after` sequencing is associative, negative offsets included: a group's end, for what follows it, is where its own
 * last clip ends, so `seq([a, seq([b, c])])` and `seq([seq([a, b]), c])` place `c` at the same time.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Units from "@effect-diagram/scene/Units"
import * as Data from "effect/Data"
import type * as Duration from "effect/Duration"
import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"

/** A clip's place on a timeline. */
export type Position =
  | { readonly _tag: "AfterPrevious"; readonly offsetMs: number }
  | { readonly _tag: "WithPrevious"; readonly offsetMs: number }
  | { readonly _tag: "AtEnd"; readonly offsetMs: number }
  | { readonly _tag: "AtLabel"; readonly label: string; readonly offsetMs: number }
  | { readonly _tag: "Absolute"; readonly atMs: number }
  | { readonly _tag: "Percent"; readonly of: "previous" | "self"; readonly percent: number }

const offset = (input: Duration.Input | undefined): number =>
  input === undefined ? 0 : Units.millisUnsafe(input, "offset")

/** `offset` after the clip added before it ends (GSAP `">"`): the default. */
export const after = (offset_?: Duration.Input): Position => ({ _tag: "AfterPrevious", offsetMs: offset(offset_) })

/** `offset` after the clip added before it starts (GSAP `"<"`). */
export const withPrev = (offset_?: Duration.Input): Position => ({ _tag: "WithPrevious", offsetMs: offset(offset_) })

/** `offset` after everything on the timeline so far ends (GSAP `"+=0"`). */
export const atEnd = (offset_?: Duration.Input): Position => ({ _tag: "AtEnd", offsetMs: offset(offset_) })

/** `offset` after a label; at the end, with a problem, when no label has the name. */
export const atLabel = (label: string, offset_?: Duration.Input): Position => ({
  _tag: "AtLabel",
  label,
  offsetMs: offset(offset_)
})

/** At a time from the timeline's start. */
export const at = (time: Duration.Input): Position => ({ _tag: "Absolute", atMs: Units.millisUnsafe(time, "clip") })

/**
 * A percent of a clip's length: of the clip before, from its start (GSAP `"<25%"`); of the clip itself, from where
 * the clip before ends (GSAP `"-=25%"` is `percent("self", -25)`).
 */
export const percent = (of: "previous" | "self", percent_: number): Position => ({
  _tag: "Percent",
  of,
  percent: percent_
})

/** The positions' variants, told apart by tag. */
const { $is: isPositionOf } = /*#__PURE__*/ Data.taggedEnum<Position>()

/** Whether a value has a position's tag. */
const positioned = /*#__PURE__*/ Predicate.some([
  /*#__PURE__*/ isPositionOf("AfterPrevious"),
  /*#__PURE__*/ isPositionOf("WithPrevious"),
  /*#__PURE__*/ isPositionOf("AtEnd"),
  /*#__PURE__*/ isPositionOf("AtLabel"),
  /*#__PURE__*/ isPositionOf("Absolute"),
  /*#__PURE__*/ isPositionOf("Percent")
])

/** Whether a value is a position. Total: any value may be asked. */
export const isPosition = (u: unknown): u is Position => positioned(u)

/** A position as data, for specs written to files or by a model. */
export const PositionSchema: Schema.Codec<Position> = /*#__PURE__*/ Schema.Union([
  /*#__PURE__*/ Schema.TaggedStruct("AfterPrevious", { offsetMs: Schema.Finite }),
  /*#__PURE__*/ Schema.TaggedStruct("WithPrevious", { offsetMs: Schema.Finite }),
  /*#__PURE__*/ Schema.TaggedStruct("AtEnd", { offsetMs: Schema.Finite }),
  /*#__PURE__*/ Schema.TaggedStruct("AtLabel", { label: Schema.String, offsetMs: Schema.Finite }),
  /*#__PURE__*/ Schema.TaggedStruct("Absolute", {
    atMs: /*#__PURE__*/ Schema.Finite.check(/*#__PURE__*/ Schema.isGreaterThanOrEqualTo(0))
  }),
  /*#__PURE__*/ Schema.TaggedStruct("Percent", {
    of: /*#__PURE__*/ Schema.Literals(["previous", "self"]),
    percent: Schema.Finite
  })
])
