/**
 * The type each of dragology's examples rebuilt on the library has: `Example`, which knows its state's type, and
 * `Any`, which forgets it, for a list of them.
 *
 * @since 0.1.0
 */
import type { Mark } from "../../src/index.ts"
import type { Drag } from "../../src/drag/index.ts"

/**
 * One of dragology's examples rebuilt on the library: a state, a pure draw from it to a picture, and the spec for
 * each part a reader can drag, made again from the state at each press.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Example<S> = Readonly<{
  id: string
  title: string
  /** What the example shows, in a sentence. */
  says: string
  /** The operators it uses. */
  uses: ReadonlyArray<Drag.Tag>
  initial: S
  draw: (state: S) => Mark.Picture
  drag: (state: S, part: string) => Drag.Spec<S> | undefined
  /** A state the page must never be left in. */
  check?: ((state: S) => boolean) | undefined
}>

/**
 * An example with its state's type forgotten, for a list of them.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Any = Example<any>
