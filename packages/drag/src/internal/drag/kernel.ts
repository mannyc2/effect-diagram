/**
 * The kernel's seams: the few rules of a drag's feel and stamping that a test swaps one at a time, to show that a law
 * or a test rejects an engine breaking just that rule (`makeEngine` in `engine.ts`). Internal, reached by path from
 * tests only: no public hook and no field on a session (PAT-19). `defaultKernel` is the drag every caller gets
 * (`Drag.start`). Plain.
 *
 * A mutant is the default record with one part replaced: `makeEngine({ ...defaultKernel, admission: (moved) => moved })`
 * pays a flick's whole travel in one sample (no admission cap); `hysteresis: false` drops every hold the match has on
 * what it shows; `pointerSeq: (_, before) => before` stamps previews with a stale sample; `varyId` keyed by the numbers
 * gives a `vary` a float match id; `reflow: false` shows a rebase's new scene at once, the marks its edit moved
 * jumping; `interrupts: () => true` gives way to every newer render, so under steady movement none lands; `fadeIn:
 * false` shows a render landed under the pointer whole at once (the engine as first built), so one landing at rest
 * jumps; `regrab: false` asks a regenerating rebase for its spec at the pointer, so a target that guesses by the grab
 * there guesses for another grab than the drag's; `matched` giving a move's `at` alone matches none of the points a
 * host coalesced into it, so a 60 Hz move misses a stop its 120 Hz samples match.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import type { PointerSample } from "./dragTypes.ts"

/** A frame, ms. */
export const FRAME_MS = 1000 / 60

/** The longest a drag goes without a render landing, ms, while renders cost less. */
export const PROGRESS_MS = 100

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
   * `lockPast`, `whenFar`'s two gaps, a shown zone's hold over its start box, tremor, under which nothing shown gives
   * way, and the stickiness past where the match last changed, within which it does not change back. Without it each
   * pick is the nearest, and `whenFar` turns at `gapOut` both ways.
   */
  readonly hysteresis: boolean
  /** The `pointerSeq` of a preview answering `sample`, the previous preview having carried `before`. */
  readonly pointerSeq: (sample: PointerSample, before: number) => number
  /** A `vary`'s match id, from its own id and its numbers: its own id alone. */
  readonly varyId: (id: string, params: ReadonlyArray<number>) => string
  /**
   * The points one move is matched at, in turn: the points the host coalesced into it, then its `at`, each a step of
   * its own, so a 60 Hz move matches as the 120 Hz samples it merges would (spec 04 §4.1 law 12).
   */
  readonly matched: (sample: PointerSample) => ReadonlyArray<Passed>
  /** The scene a render draws from, given the press's and the epoch's: the epoch's (a rebase's new scene). */
  readonly drawFrom: (press: Scene.Scene, epoch: Scene.Scene) => Scene.Scene
  /**
   * Whether a regenerating rebase asks the target for its spec at the drag's grab in the edit's scene, as a chained
   * state's spec is asked (`Drag.respec` in `engine.ts`), rather than at the pointer.
   */
  readonly regrab: boolean
  /** Whether the status is written on going from `before` to `after`: only when it changes. */
  readonly writeStatus: (before: Status, after: Status) => boolean
  /**
   * Whether a rebase keeps the scene on screen till the new epoch's render of what is shown lands, and then eases the
   * marks the edit moved there (`reflow.ts`).
   */
  readonly reflow: boolean
  /**
   * Whether a render no longer wanted gives way to one that is, `elapsed` ms into the `cost` a render takes (the mean
   * of those landed), `sinceLanding` ms after the last landed: never past half done or with under a frame left, and
   * never where the newer one, at that cost, would land over `PROGRESS_MS` after the last landing.
   */
  readonly interrupts: (elapsed: number, cost: number, sinceLanding: number) => boolean
  /**
   * Whether a render that lands under the pointer (the shown state's, a vary's newest, a blend's by its join) fades in
   * over the scene on screen as the pointer pays: by travel, a third of a fade a sample at most, or at rest by time, a
   * whole fade over `admitMs`.
   */
  readonly fadeIn: boolean
}

/** The drag every caller gets. */
export const defaultKernel: Kernel = {
  admission: (moved, admit) => Math.min(moved, admit / 3),
  hysteresis: true,
  pointerSeq: (sample) => sample.seq,
  varyId: (id) => id,
  matched: (sample) => [...(sample.coalesced ?? []), { at: sample.at, t: sample.t }],
  drawFrom: (_press, epoch) => epoch,
  regrab: true,
  writeStatus: (before, after) => before !== after,
  reflow: true,
  interrupts: (elapsed, cost, sinceLanding) =>
    elapsed < cost / 2 && cost - elapsed >= FRAME_MS && sinceLanding + cost <= PROGRESS_MS,
  fadeIn: true
}
