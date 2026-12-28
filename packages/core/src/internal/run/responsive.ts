/**
 * `Diagram.responsive`: the widths where a drawing's form changes, found by bisection, and a drawing for each range,
 * from the scene fitted at its first width on the way.
 */
import type * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import { cuts } from "./cuts.ts"
import type { Diagram, Drawn, DrawOptions } from "./diagramTypes.ts"
import * as Draw from "./draw.ts"
import { observing, tallied, type Tally } from "./told.ts"

/** The span of widths `responsive` covers, and how it draws at each: the width is what it finds. */
export interface Widths extends Omit<DrawOptions, "width"> {
  readonly min: number
  readonly max: number
}

/** A range's drawing, and the width it is drawn from: as `Svg.responsive`, `Responsive` and `Figure` take it. */
export interface Ranged<M> extends Drawn<M> {
  readonly from: number
}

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
    const p = Draw.ready(self, model, options, yield* Draw.measured(self.name, model, options))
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
      return Effect.map(drawn, (drawn): Ranged<M> => ({ ...drawn, from }))
    }, { concurrency: 1 })
  })
