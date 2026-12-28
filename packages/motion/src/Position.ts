/**
 * Where a step or a clip goes on a timeline (GSAP's position grammar, as data): after the one before it ends, with it,
 * at the timeline's end, at a label, at a time, a percent of a clip's length from the one before, or on a word of the
 * narration. Each offset is a `Duration.Input` (a number is ms, negative overlaps), parsed once here; the position
 * keeps ms.
 *
 * `after` sequencing is associative, negative offsets included: a group's end, for what follows it, is where its own
 * last clip ends, so `seq([a, seq([b, c])])` and `seq([seq([a, b]), c])` place `c` at the same time.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Units from "@effect-diagram/scene/Units"
import type * as Duration from "effect/Duration"
import * as Schema from "effect/Schema"
import * as Cues from "./internal/motion/cue.ts"

/**
 * A cue: a word of the narration, or which of its uses is meant where it is said more than once, by the line it is in,
 * its place among its uses there (1 the first), or both.
 */
export type Cue = Cues.Cue

/** A cue as data, as `PositionSchema` is a position. */
export const CueSchema = Cues.Cue

const Offset = /*#__PURE__*/ Schema.optional(Schema.Finite)

/** A position as data, for steps written to files or by a model. */
export const PositionSchema = /*#__PURE__*/ Schema.TaggedUnion({
  /** After the step before ends: the default. */
  After: { offset: Offset },
  /** With the step before. */
  With: { offset: Offset },
  /** After everything so far ends. */
  AtEnd: { offset: Offset },
  /** At a label; at the end, with a problem, when no label has the name. */
  AtLabel: { label: Schema.String, offset: Offset },
  /** At a time from the start of the timeline, or of the group of steps it is in. */
  At: { time: /*#__PURE__*/ Schema.Finite.check(/*#__PURE__*/ Schema.isGreaterThanOrEqualTo(0)) },
  /** A percent of a length: of the step before, from its start; of the step itself, from where that one ends. */
  Percent: { of: /*#__PURE__*/ Schema.Literals(["previous", "self"]), percent: Schema.Finite },
  /**
   * On a word of the narration, the use of it that `line` and `nth` (1 the first, whatever their case) say; after the
   * step before, with a problem, when nobody says it. A word said more than once in these letters that has neither is on
   * the first, with a problem.
   */
  Cue: { line: Cues.Line, word: Schema.String, nth: Cues.Nth, offset: Offset }
})

/** A step's or a clip's place on a timeline. */
export type Position = typeof PositionSchema.Type

const offset = (input: Duration.Input | undefined): number =>
  input === undefined ? 0 : Units.millisUnsafe(input, "offset")

/** `offset` after the clip added before it ends (GSAP `">"`): the default. */
export const after = (offset_?: Duration.Input): Position => ({ _tag: "After", offset: offset(offset_) })

/** `offset` after the clip added before it starts (GSAP `"<"`). */
export const withPrev = (offset_?: Duration.Input): Position => ({ _tag: "With", offset: offset(offset_) })

/** `offset` after everything on the timeline so far ends (GSAP `"+=0"`). */
export const atEnd = (offset_?: Duration.Input): Position => ({ _tag: "AtEnd", offset: offset(offset_) })

/** `offset` after a label; at the end, with a problem, when no label has the name. */
export const atLabel = (label: string, offset_?: Duration.Input): Position => ({
  _tag: "AtLabel",
  label,
  offset: offset(offset_)
})

/** At a time from the start of the timeline, or of the group of steps it is in. */
export const at = (time: Duration.Input): Position => ({ _tag: "At", time: Units.millisUnsafe(time, "clip") })

/**
 * A percent of a clip's length: of the clip before, from its start (GSAP `"<25%"`); of the clip itself, from where
 * the clip before ends (GSAP `"-=25%"` is `percent("self", -25)`).
 */
export const percent = (of: "previous" | "self", percent_: number): Position => ({
  _tag: "Percent",
  of,
  percent: percent_
})

/** Whether a value is a position. Total: any value may be asked. */
export const isPosition: (u: unknown) => u is Position = /*#__PURE__*/ Schema.is(PositionSchema)
