/**
 * Joins: how one key state becomes the next. `fromSchema` reads a state's numbers off its Schema once, and its blend
 * mixes each number along the way (an angle, annotated, the short way round) and steps anything that isn't convex (an
 * integer, a literal, a string) at the middle, so a blended state always decodes. A spring and an arc are joins that
 * carry a velocity, and `struct` and `focus` join part of a state its own way. A join may say how long it takes, from
 * its own workings: a flight its time in the air, a spring its time to settle, a paced join its distance over a speed.
 * A key that gives no length takes it, and the planner fits it as it fits any key's.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Mixes from "./internal/motion/mix.ts"

export type { ArcOptions, PaceOptions, Point, SpringOptions } from "./internal/motion/mix.ts"
export type { Blend, Inner, Join, Length, Mixer, Progress, Timed } from "./internal/motion/mixTypes.ts"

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
 * A spring into the key, in closed form, from the velocity carried in, landing on the key exactly. Given `within`, it
 * says how long it takes: until every number has come within it of the key, from rest.
 *
 * ```ts
 * // A roll that takes as long as its spring takes to come within 0.8 px.
 * const roll = Mix.spring(Mix.fromSchema(Stage.Point), { frequency: 1.6, damping: 1, within: 0.8 })
 * const key = Move.key(to, { join: roll, name: "arrive" })
 * ```
 * @stability unstable
 */
export const spring = Mixes.spring

/**
 * A flight under gravity (px a second squared): across at an even speed, on the one parabola through both keys in the
 * join's length, landing exactly; a flight split into keys follows one parabola through them all. Given a clearance
 * too, it says how long it takes: its time in the air with its top that far over the higher end, giving down to its
 * time with none, so a flight fitted into less room flies flatter. It names its top `apex`.
 *
 * ```ts
 * // A hop under 2,400 px/s² that clears the higher end by 60 px, for as long as that takes.
 * const hop = Move.key(landed, { join: Mix.arc({ gravity: 2400, clear: 60 }), name: "touchdown" })
 * ```
 * @stability unstable
 */
export const arc = Mixes.arc

/**
 * A join that takes longer the farther it goes: `base`, and a second more for every `speed` of distance, held between
 * `least` and `most`. It moves as the join it is given does.
 *
 * ```ts
 * // A zip into place: 120 ms, and 0.3 ms more for every px, from 150 to 600 ms.
 * const zip = Mix.paced(Mix.join(mixer), { base: 120, speed: 10000 / 3, least: 150, most: 600, distance })
 * ```
 * @stability unstable
 */
export const paced = Mixes.paced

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
