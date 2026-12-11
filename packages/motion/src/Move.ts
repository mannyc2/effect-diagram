/**
 * Moves: the key states between two states, each with the length of the join into it and how far that length may
 * give, a name a fact may pin, the join that blends into it, the point that touches there and a hit-stop. A move of
 * part of a state is lifted into the whole through an Optic lens; a layer's move runs alongside the body's on a
 * track of its own. A manner gives moves; the planner fits and places them.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Moves from "./internal/motion/move.ts"

export type { KeyOptions } from "./internal/motion/move.ts"
export type { Focus, Key, Layer, Length, Move } from "./internal/motion/scriptTypes.ts"

/**
 * A join's length: `natural`, giving down to `min` and up to `max`, each `natural` unless given.
 * @stability unstable
 */
export const length = Moves.length

/**
 * A key state of a move, with its name, length, join, point and hit-stop.
 * @stability unstable
 */
export const key = Moves.key

/**
 * A move from a state through its keys, the last the state it goes to.
 * @stability unstable
 */
export const make = Moves.make

/**
 * A move that goes nowhere: one key, the state itself, at no length.
 * @stability unstable
 */
export const still = Moves.still

/**
 * Whether a move goes nowhere.
 * @stability unstable
 */
export const isStill = Moves.isStill

/**
 * The state a move ends on.
 * @stability unstable
 */
export const end = Moves.end

/**
 * One move, then another from where it ends.
 * @stability unstable
 */
export const andThen = Moves.andThen

/**
 * A move with a layer's move alongside it, on the layer's own track.
 * @stability unstable
 */
export const alongside = Moves.alongside

/**
 * A move whose named key holds the line's time for so many frames once reached: a hit-stop.
 * @stability unstable
 */
export const freeze = Moves.freeze

/**
 * A move of part of a state, lifted into the whole through an Optic lens.
 * @stability unstable
 */
export const focus = Moves.focus

/**
 * A track for part of a state, reached by an Optic lens: what a layer's moves run on.
 * @stability unstable
 */
export const track = Moves.track

/**
 * A layer's move on a track.
 * @stability unstable
 */
export const layer = Moves.layer
