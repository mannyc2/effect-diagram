/**
 * `Diagram.responsive`: the widths where a drawing's form changes, found by bisection, and a drawing for each range,
 * from the scene fitted at its first width on the way.
 */
import type * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import type { Diagram, Drawn, DrawOptions } from "./diagramTypes.ts"
import * as Draw from "./draw.ts"
import { observing, tallied, type Tally } from "./told.ts"

/** The span of widths `responsive` covers, and how it draws. */
export interface Widths extends DrawOptions {
  readonly min: number
  readonly max: number
}

/** A range's drawing, and the width it is drawn from. */
export interface Ranged<M> {
  readonly from: number
  readonly drawn: Drawn<M>
}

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

/**
 * Each width tried is fitted as a draw there fits it, on a meter of its own, so a range's drawing is that draw's: the
 * fitting painted, in a draw span of its own. A width whose fitting fails or throws is drawn, and that draw says why.
 */
export const responsiveWith = <M, E>(
  self: Diagram<M, E>,
  model: M,
  { max, min, ...options }: Widths
): Effect.Effect<ReadonlyArray<Ranged<M>>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const p = Draw.ready(self, model, options, yield* Draw.measured(options))
    const tried = new Map<number, readonly [Draw.Fitted, Tally]>()
    const formAt = (width: number) => {
      const tally = tallied()
      return Draw.laid(self, model, p, width, tally).pipe(
        Effect.map((fitted) => {
          tried.set(width, [fitted, tally])
          return fitted.scene.fit.form
        }),
        Effect.orElseSucceed(() => ""),
        Effect.catchDefect(() => Effect.succeed(""))
      )
    }
    return yield* Effect.forEach(yield* cuts(formAt, { min, max }), ({ from }) => {
      const found = tried.get(from)
      const drawn = found === undefined
        ? Draw.totalWith(self, model, { ...options, width: from })
        : observing(
          self.name,
          (sink, tally) => Draw.total(self, model, from, tally)(Draw.painting(self, model, p, found[0], sink)),
          () => found[1]
        ).pipe(Draw.spanned(self.name, from))
      return Effect.map(drawn, (drawn) => ({ from, drawn }))
    }, { concurrency: 1 })
  })
