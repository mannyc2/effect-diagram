/**
 * Films: lines drawn together at a time, each in the page's space and riding its scroll, under the camera. A frame is
 * a seek of every line; `perform` plays a film on a host in real time on the `Clock`, and `record` holds the host's
 * page time and, for each frame, shows it, performs the contacts due on it, steps the page's time to the frame's and
 * captures the result. The order is the library's, so a contact lands on its own frame on every host, and so does what
 * the page does with it. A film plays as a timeline does, too: `Motion.frames`, `Motion.play` and `Motion.audit` take
 * one.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Films from "./internal/motion/film.ts"

export type { CastOptions, FilmOptions } from "./internal/motion/film.ts"
export type { Captured, Cast, Cue, ElementPose, Film, Frame } from "./internal/motion/filmTypes.ts"

/**
 * A film: lines drawn together, the first underneath, each in the page's space, riding its scroll.
 * @stability unstable
 */
export const make = Films.make

/**
 * A line as one of a film's cast under another name. A line is one of a cast as it is, under its actor's name. A
 * timeline (a `Motion.build` reveal) or a transition is cast too: drawn at the film's time as it draws itself, its
 * camera kept, with no moments and no contacts, so it plays beside the lines, sought by the same times.
 * @stability unstable
 */
export const cast = Films.castOf

/**
 * Draws one time: every line at it, placed, scrolled and under the camera, with the contacts due on its frame.
 * @stability unstable
 */
export const frame = Films.frame

/**
 * How many frames a film has.
 * @stability unstable
 */
export const length = Films.length

/**
 * Plays a film on a host in real time on the `Clock`, performing its contacts if the host takes input.
 * @stability unstable
 */
export const perform = Films.perform

/**
 * Records a film from a host, a frame at a time: a `Stream` of the frames shown and the page as captured.
 * @stability unstable
 */
export const record = Films.record
