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

export type { CastOptions, FilmOptions, Inputs } from "./internal/motion/film.ts"
export type { Captured, Cast, Cue, ElementPose, Film, Frame } from "./internal/motion/filmTypes.ts"
export { TypeId } from "./internal/motion/filmTypes.ts"

/**
 * Whether a value is a film: it carries the film brand. Total: any value may be asked.
 * @stability unstable
 */
export const isFilm = Films.isFilm

/**
 * A film: lines drawn together, the first underneath, each in the page's space, riding its scroll. It lasts until
 * every line's last move ends, and through the frame of every contact.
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
 * How many frames a film has: every frame up to and including the one showing its end.
 * @stability unstable
 */
export const length = Films.length

/**
 * The time of a frame, as a `Duration` kept to the nanosecond: frame `index` at `rate` is at `index / rate` s, as a
 * film times every frame it shows.
 * @stability unstable
 */
export const timeOf = Films.timeOf

/**
 * The frame that first shows a time (a `Duration`, or a number of ms): the first at or after it, at `rate`. A moment or
 * a contact at that time is on it, as `Script.plan` puts them, and a film sends a contact on it.
 * @stability unstable
 */
export const indexOf = Films.indexOf

/**
 * The frame showing a time once it has come (a `Duration`, or a number of ms): the last at or before it, at `rate`;
 * the frame `frame` draws for it.
 * @stability unstable
 */
export const indexAt = Films.indexAt

/**
 * The input a film sends on a frame, as `perform` and `record` send it to a host that takes input: the part held since
 * an earlier frame carried to its holder's named point (else where it was gripped), then each contact due on the
 * frame, in order. A cast that answers the film's input itself, as a page would, reads it here.
 * @stability unstable
 */
export const inputsOn = Films.inputsOn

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
