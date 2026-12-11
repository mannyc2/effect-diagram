/**
 * The camera and the page's scroll, each an actor. The camera's states are views (where it looks and how far in),
 * solved and never written: the smallest that fits what must show into the frame's focus, within the zoom limits,
 * and kept inside the picture when drawn. Its facts say what should be in view (the action, the whole page, some
 * parts, a part followed), its moves pan and zoom for longer the farther they go, and a press with force shakes it,
 * as a setting written once. The page's scroll is a line of its own, which the actors on the page ride.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Scrolls from "./internal/motion/scroll.ts"
import * as Views from "./internal/motion/view.ts"

export type { Size } from "./internal/motion/view.ts"
export { Fact, Followed, LookedAt, Shot, View } from "./internal/motion/viewTypes.ts"
export type { CameraOptions, Framing, Pace, ScrollerOptions, Shake } from "./internal/motion/viewTypes.ts"

/**
 * The smallest view that fits a box of the stage into a frame's focus, padded, within the zoom limits.
 * @stability unstable
 */
export const solve = Views.solve

/**
 * The part of the frame a view shows with the page scrolled: kept inside the picture.
 * @stability unstable
 */
export const crop = Views.crop

/**
 * The map from the frame to the screen that shows a view's crop: a scene's camera.
 * @stability unstable
 */
export const matrix = Views.matrix

/**
 * Whether a box of the stage shows inside an area of the screen (the whole frame unless given) under a view: the
 * camera's check.
 * @stability unstable
 */
export const shows = Views.shows

/**
 * The camera as an actor, framing parts of the stage, a box or the whole page. The action and a follow are read from
 * the lines a camera watches, which `plan` does.
 * @stability unstable
 */
export const camera = Views.camera

/**
 * The view of some parts of the stage, as a camera with this framing solves it.
 * @stability unstable
 */
export const lookingAt = Views.lookingAt

/**
 * Plans a film's camera: its shots read against the lines it watches and the page's scroll, planned from its opening
 * view, with a shake laid over it for every press with force. Its moments and Problems are at the shots written.
 * @stability unstable
 */
export const plan = Views.plan

/**
 * The page's scroll as an actor: a `Scrolled` fact scrolls to show its part, by a move of its own.
 * @stability unstable
 */
export const scroller = Scrolls.scroller

/**
 * The page at its top: a scroll's first state.
 * @stability unstable
 */
export const top = Scrolls.top
