/**
 * The kernel's seams: the few rules of a drag's feel and stamping that a test swaps one at a time, to show that a law
 * or a test rejects an engine breaking just that rule (`makeEngine` in `engine.ts`). Internal, reached by path from
 * tests only: no public hook and no field on a session (PAT-19). `defaultKernel` is the drag every caller gets
 * (`Drag.start`). Plain.
 *
 * A mutant is the default record with one part replaced: `makeEngine({ ...defaultKernel, admission: (moved) => moved })`
 * pays a flick's whole travel in one sample (no admission cap); `hysteresis: false` drops every hold the match has on
 * what it shows; `pointerSeq: (_, before) => before` stamps previews with a stale sample; `varyId` keyed by the numbers
 * gives a `vary` a float match id.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import type { PointerSample } from "./dragTypes.ts"

/** A session's status, as `awaitSettled` waits on it: renders running or waiting, none, or the drag over. */
export type Status = "busy" | "settled" | "ended"

/** A point the pointer passed, in screen px, and when. */
export interface Passed {
  readonly at: Scene.Point
  readonly t: number
}

export interface Kernel {
  /**
   * The scene px one sample pays landed renders in, from the px the pointer travelled (or the time it trembled for,
   * as px) and the feel's `admit`: at most a third of `admit`, so a flick never lands a render whole.
   */
  readonly admission: (moved: number, admit: number) => number
  /**
   * Whether the match holds what it shows: `closest`'s stickiness (the feel's, where the spec gives none) and
   * `lockPast`, `whenFar`'s two gaps, a shown zone's hold over its start box, and tremor, under which nothing shown
   * gives way. Without it each pick is the nearest, and `whenFar` turns at `gapOut` both ways.
   */
  readonly hysteresis: boolean
  /** The `pointerSeq` of a preview answering `sample`, the previous preview having carried `before`. */
  readonly pointerSeq: (sample: PointerSample, before: number) => number
  /** A `vary`'s match id, from its own id and its numbers: its own id alone. */
  readonly varyId: (id: string, params: ReadonlyArray<number>) => string
  /** The points one move is matched at, in turn: its `at` alone (its coalesced points feed the velocity only). */
  readonly matched: (sample: PointerSample) => ReadonlyArray<Passed>
  /** The scene a render draws from, given the press's and the epoch's: the epoch's (a rebase's new scene). */
  readonly drawFrom: (press: Scene.Scene, epoch: Scene.Scene) => Scene.Scene
  /** Whether the status is written on going from `before` to `after`: only when it changes. */
  readonly writeStatus: (before: Status, after: Status) => boolean
}

/** The drag every caller gets. */
export const defaultKernel: Kernel = {
  admission: (moved, admit) => Math.min(moved, admit / 3),
  hysteresis: true,
  pointerSeq: (sample) => sample.seq,
  varyId: (id) => id,
  matched: (sample) => [{ at: sample.at, t: sample.t }],
  drawFrom: (_press, epoch) => epoch,
  writeStatus: (before, after) => before !== after
}
