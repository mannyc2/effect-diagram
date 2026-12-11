/**
 * Poses: partial states, each field an `Option`, laid over the rest by one `Reducer` derived from the state's
 * Schema. A set field wins; a field annotated additive (`Pose.additive`) adds, so a lean leans from where the rest
 * leans. The empty pose is the identity, and poses compose the same however they are grouped.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Poses from "./internal/motion/pose.ts"

export type { Pose } from "./internal/motion/pose.ts"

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
 * The rest with the poses laid over it in order.
 * @stability unstable
 */
export const resolve = Poses.resolve
