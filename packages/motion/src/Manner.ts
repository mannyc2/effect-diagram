/**
 * Manners: how an actor goes from any of its states to any other, as an Effect of the two states and the room the
 * scene leaves. They compose as Effects do: the first that gives a move with the next tried on a `ScriptError`, a way
 * asked for by name, a layer that blends in alongside whatever runs, and a route through named states.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Manners from "./internal/motion/manner.ts"

export type { Stop } from "./internal/motion/manner.ts"
export type { Manner, Room } from "./internal/motion/scriptTypes.ts"

/**
 * The thesis's blend: one key, the state it goes to, joined by the Schema's own mix unless given a join.
 * @stability unstable
 */
export const blend = Manners.blend

/**
 * The first manner that gives a move; the second is tried when the first fails.
 * @stability unstable
 */
export const orElse = Manners.orElse

/**
 * Ways of moving by name: a fact's `by` picks one, an unknown one fails `UnknownWay`.
 * @stability unstable
 */
export const by = Manners.by

/**
 * A layer of the state, reached by an Optic lens, that blends in alongside whatever runs, on its own track.
 * @stability unstable
 */
export const alongside = Manners.alongside

/**
 * A route through named states, the shortest by `Graph.dijkstra`, each edge its own manner.
 * @stability unstable
 */
export const route = Manners.route
