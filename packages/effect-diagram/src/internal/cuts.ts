/**
 * The widths where a drawing's form changes, by bisection: `Fit.boundaries`', and `Diagram.responsive`'s, which keeps
 * the scene it fitted at each width so a range's drawing is the one that found it.
 */

/**
 * The widths in `[min, max]` where `formAt` changes, each with the form from there: the first at `min`, then each
 * change, to within `step` px (8 by default), asking `formAt` once a width. A form that comes and goes inside one step
 * is not seen.
 */
export const cuts = (
  formAt: (width: number) => string,
  range: { readonly min: number; readonly max: number; readonly step?: number | undefined }
): Array<{ readonly from: number; readonly form: string }> => {
  const memo = new Map<number, string>()
  const at = (w: number): string => memo.get(w) ?? memo.set(w, formAt(w)).get(w) ?? ""
  const out = [{ from: range.min, form: at(range.min) }]
  const split = (lo: number, hi: number): void => {
    const mid = Math.round((lo + hi) / 2)
    if (at(lo) === at(hi)) return
    if (hi - lo <= Math.max(1, range.step ?? 8)) out.push({ from: hi, form: at(hi) })
    else {
      split(lo, mid)
      split(mid, hi)
    }
  }
  split(range.min, range.max)
  return out
}
