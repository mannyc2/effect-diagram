/** How fast a drag shows what landed, and when a render under way gives way to a newer one. Plain. */

/** A frame, ms. */
export const FRAME_MS = 1000 / 60

/** The longest a drag goes without a render landing, ms, while renders cost less. */
export const PROGRESS_MS = 100

/**
 * The scene px one sample pays landed renders in, from the px the pointer travelled (or the time it trembled for, as
 * px) and the feel's `admit`: at most a third of `admit`, so a flick never lands a render whole.
 */
export const admission = (moved: number, admit: number): number => Math.min(moved, admit / 3)

/**
 * Whether a render no longer wanted gives way to one that is, `elapsed` ms into the `cost` a render takes (the mean of
 * those landed), `sinceLanding` ms after the last landed: never past half done or with under a frame left, and never
 * where the newer one, at that cost, would land over `PROGRESS_MS` after the last landing.
 */
export const interrupts = (elapsed: number, cost: number, sinceLanding: number): boolean =>
  elapsed < cost / 2 && cost - elapsed >= FRAME_MS && sinceLanding + cost <= PROGRESS_MS
