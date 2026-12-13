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

/** How long a key's join takes: its natural length, and how far it may shrink or grow. */
export interface Length {
  readonly natural: Duration.Duration
  readonly min: Duration.Duration
  readonly max: Duration.Duration
  /**
   * True when the key named no length: a move asks the key's join how long it takes. A field, so a copy of the length
   * keeps it.
   */
  readonly unsized?: boolean | undefined
}

/** A moment inside a join: its name, and where it falls as a share of the join's fitted length, between 0 and 1. */
export interface Inner {
  /** What a line names it: `apex`, for a flight's top. */
  readonly name: string
  /** Where it falls, as a share of the join's fitted length: strictly between 0 and 1 to be reported. */
  readonly share: number
}

/**
 * How the key before becomes this one: the state a share of the way between them. An Effect, so a join may read what
 * drawing reads; anyone can write one with the power of the library's own.
 */
export interface Join<S, R = never> {
  readonly at: (from: S, to: S, progress: Progress<S>) => Effect.Effect<S, never, R>
  /** Whether it takes the velocity the join before ended with (a spring does). */
  readonly carries: boolean
  /**
   * How long it takes from one state to another, and how far that may give, when its own workings say: a flight's time
   * in the air, a spring's time to settle. A key that gives no length takes this one when its move is made.
   */
  readonly length?: ((from: S, to: S) => Length) | undefined
  /**
   * Moments inside it, each at a share of the length it is fitted to: a flight's top. A line reports them as it does a
   * key's named moment, and a layer's keys named like them land on them.
   */
  readonly moments?: ((from: S, to: S, length: Duration.Duration) => ReadonlyArray<Inner>) | undefined
}

/** A join that says how long it takes. */
export interface Timed<S, R = never> extends Join<S, R> {
  /** How long it takes from one state to another, and how far that may give. */
  readonly length: (from: S, to: S) => Length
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
