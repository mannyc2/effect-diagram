/**
 * The widths where a drawing's form changes, by bisection: `Fit.boundaries`', and `Diagram.responsive`'s, which keeps
 * the scene it fitted at each width so a range's drawing is the one that found it.
 */
import * as Effect from "effect/Effect"

/**
 * The widths in `[min, max]` where `formAt` changes, each with the form from there: the first at `min`, then each
 * change, to within `step` px (8 by default), asking `formAt` once a width. A form that comes and goes inside one step
 * is not seen. Gives `[]` for non-finite bounds or `min > max`.
 */
export const cuts = <E, R>(
  formAt: (width: number) => Effect.Effect<string, E, R>,
  range: { readonly min: number; readonly max: number; readonly step?: number | undefined }
): Effect.Effect<Array<{ readonly from: number; readonly form: string }>, E, R> =>
  Effect.gen(function*() {
    const { max, min } = range
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) return []
    const step = range.step !== undefined && Number.isFinite(range.step) ? Math.max(1, range.step) : 8
    const out = [{ from: min, form: yield* formAt(min) }]
    // The spans still to look into, each with the forms at its ends, the leftmost last.
    const spans = [{ lo: min, hi: max, from: out[0]?.form ?? "", to: min === max ? out[0]?.form : yield* formAt(max) }]
    for (let span = spans.pop(); span !== undefined; span = spans.pop()) {
      const { from, hi, lo, to = "" } = span
      if (from === to) continue
      const mid = Math.round((lo + hi) / 2)
      if (hi - lo <= step || mid <= lo || mid >= hi) {
        out.push({ from: hi, form: to })
        continue
      }
      const form = yield* formAt(mid)
      spans.push({ lo: mid, hi, from: form, to }, { lo, hi: mid, from, to: form })
    }
    return out
  })
