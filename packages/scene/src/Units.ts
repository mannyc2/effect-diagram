/**
 * Units, told apart when compiling and free when running. A length on the screen (`ScreenPx`) and a length in the
 * scene's own space (`WorldPx`) are both numbers, as are milliseconds of time (`Ms`) and a count of frames (`Tick`),
 * and a mark's id (`MarkId`) and a group's (`GroupId`) are both strings; each here is a newtype (`effect/Newtype`) of
 * its number or string, so handing a world length where a screen length is wanted, or frames where milliseconds are,
 * does not compile. Each is wrapped and unwrapped by its iso (`ScreenPx.set(12)`, `ScreenPx.get(px)`), and a world
 * length goes to the screen only through a zoom (`toScreen`, `toWorld`).
 *
 * Newtypes are unstable in Effect 4.2, so these are reached by this path alone.
 *
 * @since 1.0.0
 */
import * as Duration from "effect/Duration"
import * as Newtype from "effect/Newtype"
import type * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

/**
 * A length on the screen, in CSS pixels: what a pointer reports and a host draws at.
 * @stability unstable
 */
export interface ScreenPx extends Newtype.Newtype<"effect-diagram/ScreenPx", number> {}

/**
 * A length in the scene's own space, before the camera's zoom.
 * @stability unstable
 */
export interface WorldPx extends Newtype.Newtype<"effect-diagram/WorldPx", number> {}

/**
 * A span of time in milliseconds.
 * @stability unstable
 */
export interface Ms extends Newtype.Newtype<"effect-diagram/Ms", number> {}

/**
 * A count of frames.
 * @stability unstable
 */
export interface Tick extends Newtype.Newtype<"effect-diagram/Tick", number> {}

/**
 * A mark's id in a scene.
 * @stability unstable
 */
export interface MarkId extends Newtype.Newtype<"effect-diagram/MarkId", string> {}

/**
 * A group's id in a scene.
 * @stability unstable
 */
export interface GroupId extends Newtype.Newtype<"effect-diagram/GroupId", string> {}

/**
 * Wraps a number as a screen length (`set`) and unwraps one (`get`).
 * @stability unstable
 */
export const ScreenPx: Optic.Iso<ScreenPx, number> = /*#__PURE__*/ Newtype.makeIso<ScreenPx>()

/**
 * Wraps a number as a world length (`set`) and unwraps one (`get`).
 * @stability unstable
 */
export const WorldPx: Optic.Iso<WorldPx, number> = /*#__PURE__*/ Newtype.makeIso<WorldPx>()

/**
 * Wraps a number as milliseconds (`set`) and unwraps them (`get`).
 * @stability unstable
 */
export const Ms: Optic.Iso<Ms, number> = /*#__PURE__*/ Newtype.makeIso<Ms>()

/**
 * Wraps a number as a frame count (`set`) and unwraps one (`get`).
 * @stability unstable
 */
export const Tick: Optic.Iso<Tick, number> = /*#__PURE__*/ Newtype.makeIso<Tick>()

/**
 * Wraps a string as a mark's id (`set`) and unwraps one (`get`).
 * @stability unstable
 */
export const MarkId: Optic.Iso<MarkId, string> = /*#__PURE__*/ Newtype.makeIso<MarkId>()

/**
 * Wraps a string as a group's id (`set`) and unwraps one (`get`).
 * @stability unstable
 */
export const GroupId: Optic.Iso<GroupId, string> = /*#__PURE__*/ Newtype.makeIso<GroupId>()

/**
 * The number or string inside any of these.
 * @stability unstable
 */
export const value: <N extends Newtype.Newtype.Any>(newtype: N) => Newtype.Newtype.Carrier<N> = Newtype.value

/**
 * A world length on the screen at a zoom (screen pixels per world pixel).
 * @stability unstable
 */
export const toScreen = (length: WorldPx, zoom: number): ScreenPx => ScreenPx.set(Newtype.value(length) * zoom)

/**
 * A screen length in the world at a zoom (screen pixels per world pixel).
 * @stability unstable
 */
export const toWorld = (length: ScreenPx, zoom: number): WorldPx => WorldPx.set(Newtype.value(length) / zoom)

/**
 * Frames at a rate (frames a second) as milliseconds.
 * @stability unstable
 */
export const ticksToMs = (ticks: Tick, fps: number): Ms => Ms.set(Newtype.value(ticks) * 1000 / fps)

/**
 * What a time is for, which says what it may be: a clip's length (`clip`) is finite and at least 0, an offset
 * (`offset`) is finite and may be negative, and only a loop's length (`loop`) may be `Infinity`.
 */
export type DurationKind = "clip" | "offset" | "loop"

/** A time that is not a duration (`NaN`, a string that does not parse) or not one of its kind. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off
export class InvalidDuration extends /*#__PURE__*/ Schema.TaggedError<InvalidDuration>()("InvalidDuration", {
  kind: /*#__PURE__*/ Schema.Literals(["clip", "offset", "loop"]),
  input: Schema.Unknown
}) {
  override get message(): string {
    return `not a ${this.kind} duration: ${Predicate.isString(this.input) ? this.input : globalThis.String(this.input)}`
  }
}

const fits: Record<DurationKind, (ms: number) => boolean> = {
  clip: (ms) => Number.isFinite(ms) && ms >= 0,
  offset: Number.isFinite,
  loop: (ms) => ms >= 0
}

/**
 * A `Duration.Input` (`480`, `"480 millis"`, `"0.48 seconds"`, `Duration.millis(480)`, all the same) as milliseconds,
 * checked for its kind (`clip` unless given), or the error saying why not. A number is milliseconds. Parse once where
 * a time comes in, and carry the number inside. Plain.
 */
export const millis = (input: Duration.Input, kind: DurationKind = "clip"): Result.Result<number, InvalidDuration> => {
  const ms = Predicate.isNumber(input) ? Option.some(input) : Option.map(Duration.fromInput(input), Duration.toMillis)
  return Option.isSome(ms) && fits[kind](ms.value)
    ? Result.succeed(ms.value)
    : Result.fail(new InvalidDuration({ kind, input }))
}

/**
 * `millis` where a public function takes a time it used to take as a number: a number goes through as it did (the
 * kernels take milliseconds and clamp them as they always have), and any other input is parsed and checked, throwing
 * `InvalidDuration` as `Duration.fromInputUnsafe` throws on what does not parse.
 */
export const millisUnsafe = (input: Duration.Input, kind: DurationKind = "clip"): number =>
  Predicate.isNumber(input) ? input : Result.getOrThrow(millis(input, kind))
