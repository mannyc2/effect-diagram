/**
 * Fake hosts, for tests of films with no browser: layers over `Host`'s services that record what they were asked,
 * and in what order. `Film.record`'s order (hold; then for each frame show, perform the contacts due, step, capture;
 * then release) is the library's, so a test of it here holds for every host.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Fakes from "./internal/motion/fakes.ts"

export type { Call, FakeOptions, Recorder } from "./internal/motion/fakes.ts"

/**
 * A host that records every call: a screen, and input, a page clock and capture unless told not to.
 * @stability unstable
 */
export const recorder = Fakes.recorder
