/**
 * How one state becomes another, as `Mix` shares it with its implementation: a state's numbers read off its Schema
 * (`Mixer`), and a join, the Effect that gives the state a share of the way between two keys. `Mix` re-exports them.
 */
import type * as Duration from "effect/Duration"
import type * as Effect from "effect/Effect"

/** Where a join is: the share of its time that has passed, its length, and the velocity it was handed. */
export interface Progress<S> {
  /** The share of the join's time that has passed, 0 to 1. */
  readonly share: number
  /** The join's fitted length. */
  readonly length: Duration.Duration
  /**
   * The velocity carried in from the join before, in the state's own shape: each number of it is how fast that number
   * of the state was changing, a second; all zero after a hold. Only a join that `carries` reads it.
   */
  readonly velocity: S
}

/**
 * How the key before becomes this one: the state a share of the way between them. An Effect, so a join may read what
 * drawing reads; anyone can write one with the power of the library's own.
 */
export interface Join<S, R = never> {
  readonly at: (from: S, to: S, progress: Progress<S>) => Effect.Effect<S, never, R>
  /** Whether it takes the velocity the join before ended with (a spring does). */
  readonly carries: boolean
}

/** How a number of a state blends: along the way, the short way round a turn, or a step at the middle. */
export type Blend = "lerp" | "angle" | "step"

/**
 * A state's numbers, read off its Schema once: each number's path, how it blends, and the state's own blend, every
 * number along the way and everything else a step at the middle, so a blended state always decodes.
 */
export interface Mixer<S> {
  /** Each blended number of the state, by its path. */
  readonly paths: ReadonlyArray<ReadonlyArray<PropertyKey>>
  /** How each number blends, in the order of `paths`. */
  readonly blends: ReadonlyArray<Blend>
  /** Whether a value is a state: the Schema's guard. */
  readonly is: (u: unknown) => u is S
  /** A state's numbers, in the order of `paths`. */
  readonly read: (state: S) => ReadonlyArray<number>
  /** A state with these numbers in place of its own, in the order of `paths`. */
  readonly write: (state: S, numbers: ReadonlyArray<number>) => S
  /** The state `share` of the way from `from` to `to`: exact at both ends. Plain. */
  readonly mix: (from: S, to: S, share: number) => S
}
