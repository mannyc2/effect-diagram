/**
 * Poses: partial states, each field an `Option`, laid over the rest by one `Reducer` derived from the state's
 * Schema. A set field wins; a field annotated additive (`Pose.additive`) adds, so a lean leans from where the rest
 * leans. The empty pose is the identity, and poses compose the same however they are grouped. `blend` goes from one
 * pose to another.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Poses from "./internal/motion/pose.ts"

export type { Blend, Pose } from "./internal/motion/pose.ts"

/**
 * The annotation for a number a pose adds to the rest's instead of replacing.
 * @stability unstable
 */
export const additive = { [Poses.ADDITIVE]: true } as const

/**
 * The pose that sets nothing, shaped like `rest`: the identity.
 * @stability unstable
 */
export const empty = Poses.empty

/**
 * A pose setting the fields given, shaped like `rest`, every other field unset.
 * @stability unstable
 */
export const make = Poses.make

/**
 * Every field of a state, set.
 * @stability unstable
 */
export const of = Poses.of

/**
 * The reducer a state's `Schema.Struct` gives its poses: a set field wins, an additive one adds.
 * @stability unstable
 */
export const reducer = Poses.reducer

/**
 * How a state's poses blend, read off its `Schema.Struct` once: `blend(schema)(rest, from, to, share)` is `from` a
 * share of the way to `to`. A field both set blends as the state's own does (`Mix.fromSchema`); one only one of them
 * sets goes from or to `rest`'s, what the two are laid over, and an additive one from or to adding nothing, so a pose
 * taken up or let go never jumps; one neither sets stays unset.
 *
 * ```ts
 * // A lean taken up over a pose that has none: a quarter of it, a quarter of the way.
 * const blend = Pose.blend(Body)
 * const leaning = blend(rest, Pose.empty(rest), Pose.make(rest, { lean: 8 }), 0.25)
 * ```
 * @stability unstable
 */
export const blend = Poses.blend

/**
 * The rest with the poses laid over it in order.
 * @stability unstable
 */
export const resolve = Poses.resolve
