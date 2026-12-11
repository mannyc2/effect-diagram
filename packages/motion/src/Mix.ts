/**
 * Joins: how one key state becomes the next. `fromSchema` reads a state's numbers off its Schema once, and its blend
 * mixes each number along the way (an angle, annotated, the short way round) and steps anything that isn't convex (an
 * integer, a literal, a string) at the middle, so a blended state always decodes. A spring and an arc are joins that
 * carry a velocity, and `struct` and `focus` join part of a state its own way.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Mixes from "./internal/motion/mix.ts"

export type { Point, SpringOptions } from "./internal/motion/mix.ts"
export type { Blend, Join, Mixer, Progress } from "./internal/motion/mixTypes.ts"

/**
 * The annotation for a number that turns: `Schema.Finite.annotate(Mix.angle)` blends the short way round, in degrees.
 * @stability unstable
 */
export const angle = { [Mixes.BLEND]: "angle" } as const

/**
 * The annotation for a field that steps at the middle of a join, whatever it holds.
 * @stability unstable
 */
export const stepped = { [Mixes.BLEND]: "step" } as const

/**
 * A state's numbers and its blend, read off its Schema's type once.
 * @stability unstable
 */
export const fromSchema = Mixes.fromSchema

/**
 * The Schema's own join: its mix, eased by a curve (`ease-in-out` unless given).
 * @stability unstable
 */
export const join = Mixes.join

/**
 * A state of the same shape with every number 0: no velocity.
 * @stability unstable
 */
export const still = Mixes.still

/**
 * A spring into the key, in closed form, from the velocity carried in, landing on the key exactly.
 * @stability unstable
 */
export const spring = Mixes.spring

/**
 * A flight under gravity (px a second squared): across at an even speed, on the one parabola through both keys in the
 * join's length, landing exactly; a flight split into keys follows one parabola through them all.
 * @stability unstable
 */
export const arc = Mixes.arc

/**
 * A join with the part an Optic lens reaches joined its own way.
 * @stability unstable
 */
export const focus = Mixes.focus

/**
 * A join with each field given joined its own way.
 * @stability unstable
 */
export const struct = Mixes.struct
