/**
 * Fitting a move to its pin, as DESIGN.md §2.6's planner does: slack goes to a hold before the move, a shortfall
 * comes out of the keys up to the pinned one that may shrink, shared as CSS flexbox shares it (by each key's natural
 * length, none below its `min`), and what still can't fit is how late the moment lands.
 */
import * as Array from "effect/Array"

/** One key's join: its natural and least lengths and the hit-stop after it, in ms. */
export interface Span {
  readonly natural: number
  readonly min: number
  readonly freeze: number
}

/** Where a move starts, each key's fitted length, and how late its pinned moment lands (0 on time). */
export interface Fitted {
  readonly start: number
  readonly lengths: ReadonlyArray<number>
  readonly late: number
}

/** The keys' lengths with `need` ms taken out of those up to `upTo`, shared by natural length; what is left over. */
const shrink = (spans: ReadonlyArray<Span>, upTo: number, need: number): { lengths: Array<number>; left: number } => {
  const lengths = Array.map(spans, (s) => s.natural)
  const open = new Set<number>()
  for (let j = 0; j <= upTo && j < spans.length; j++) {
    const s = spans[j]
    if (s !== undefined && s.natural > s.min) open.add(j)
  }
  let left = need
  while (left > 1e-9 && open.size > 0) {
    let weight = 0
    for (const j of open) weight += spans[j]?.natural ?? 0
    let clamped = false
    for (const j of open) {
      const s = spans[j]
      if (s === undefined) continue
      if (left * (s.natural / weight) >= (lengths[j] ?? 0) - s.min) {
        left -= (lengths[j] ?? 0) - s.min
        lengths[j] = s.min
        open.delete(j)
        clamped = true
        break
      }
    }
    if (clamped) continue
    for (const j of open) lengths[j] = (lengths[j] ?? 0) - left * ((spans[j]?.natural ?? 0) / weight)
    left = 0
  }
  return { lengths, left: Math.max(0, left) }
}

/** How long a move takes, at its natural lengths, from its start to the moment at key `upTo` (0 for its start). */
export const leadIn = (spans: ReadonlyArray<Span>, upTo: number): number => {
  let before = 0
  for (let j = 0; j <= upTo && j < spans.length; j++) {
    before += (spans[j]?.natural ?? 0) + (j < upTo ? (spans[j]?.freeze ?? 0) : 0)
  }
  return before
}

/**
 * Fits a move whose free time is `free` so the moment at key `upTo` (−1 for its start) lands on `target`; with no
 * target it starts at `free`.
 */
export const fit = (spans: ReadonlyArray<Span>, upTo: number, free: number, target: number | undefined): Fitted => {
  const naturals = Array.map(spans, (s) => s.natural)
  if (target === undefined) return { start: free, lengths: naturals, late: 0 }
  if (upTo < 0) return { start: Math.max(free, target), lengths: naturals, late: Math.max(0, free - target) }
  const before = leadIn(spans, upTo)
  if (free + before <= target) return { start: target - before, lengths: naturals, late: 0 }
  const { lengths, left } = shrink(spans, upTo, free + before - target)
  return { start: free, lengths, late: left }
}
