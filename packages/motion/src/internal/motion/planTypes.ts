/**
 * What the planner keeps while it folds a script: the body's track, each layer's, the moments as they are placed, and
 * the Problems. One working record per plan, filled in order and handed to the line when the fold is done.
 */
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Effect from "effect/Effect"
import type * as Rational from "effect/Rational"
import type { Join, Mixer } from "./mixTypes.ts"
import type { Focus, Placed } from "./scriptTypes.ts"
import type { Snapshot, Stage } from "./stageTypes.ts"
import type { Idle, Segment } from "./track.ts"

/** A named moment as placed, before its point and speed are read. */
export interface Raw {
  readonly name: string
  readonly fact: number
  readonly id: string | undefined
  readonly time: number
  /** Whether it is the moment its fact's time names (or would name, with no time). */
  readonly own: boolean
  /** Whether a time pinned it. */
  readonly pinned: boolean
  readonly point: string | undefined
}

/** The rows a plan fills. */
export interface Rows<S, R> {
  readonly body: Array<Segment<S, R>>
  readonly layers: Map<Focus<S>, Array<Segment<S, R>>>
  readonly raws: Array<Raw>
  /** Each body move as placed: its fact, when it leaves and when it lands. */
  readonly spans: Array<
    { readonly fact: number; readonly id: string | undefined; readonly start: number; readonly end: number }
  >
  readonly keys: Array<Placed<S>>
  readonly problems: Array<Problem.Problem>
  readonly states: Array<S>
}

/** The planner's working record. */
export interface State<S, R> {
  /** The actor's name, for Problems. */
  readonly name: string
  /** What moves while a state holds. */
  readonly idle: Idle<S, R>
  /** How the actor rides its ground while a state holds, at a time of the line in ms; none when nothing moves it. */
  readonly ride: ((state: S, time: number) => Effect.Effect<S, never, R>) | undefined
  readonly rows: Rows<S, R>
  readonly mixer: Mixer<S>
  /** Whether two states are the same, by the actor's Schema. */
  readonly same: (a: S, b: S) => boolean
  /** The actor's own blend: the Schema's mix. */
  readonly join: Join<S, R>
  readonly rate: Rational.Rational
  /** One frame's length, in ms. */
  readonly frame: number
  /** The line's seed. */
  readonly line: number
  /** The least hold before a fact with no time, in ms. */
  readonly hold: number
  /** Gives a seam the one reading of the stage the plan took. */
  readonly seam: <A, E, R2>(self: Effect.Effect<A, E, R2>) => Effect.Effect<A, E, Exclude<R2, Stage>>
  readonly snapshot: Snapshot
  /** The state after the facts so far. */
  state: S
  /** The body's state where it stands free. */
  at: S
  /** The body's velocity there, a second. */
  velocity: S
  /** When the body stands free. */
  free: number
  /** When the last fact's change ended, layers included. */
  lastEnd: number
  /** The last time a fact pinned. */
  lastPin: number
}
