/**
 * The feel laws of a diagram type's drags (specs/04 §4.1), with no browser: the type's models, each drawn as a drag
 * starts from it, handed to the drag group's black-box suite (`DragTesting.feel`) over the type as a drag's target
 * (`Diagram.dragTarget`), on the drag every caller gets. The v1 laws stand aside at `dragFeelV1` (`./dragV1.ts`) until
 * their callers move.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTesting from "@effect-diagram/drag/DragTesting"
import type * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import { failed, samples } from "../internal/testing/run.ts"
import type { LawResult } from "./law.ts"
import type { LawOptions } from "./models.ts"

/** What `dragFeel` checks: which models (`LawOptions`), whose drags, and which laws at which zooms. */
export interface DragFeelOptions<M> extends LawOptions {
  /** A page's drags over the type's own (`Diagram.dragTarget`'s `drag`). */
  readonly drag?: Diagram.Override<M> | undefined
  /** The laws to check; every one unless given. */
  readonly laws?: ReadonlyArray<DragTesting.Law> | undefined
  /** The zooms every law runs at; 0.5, 1 and 2 unless given. */
  readonly zoomLevels?: ReadonlyArray<number> | undefined
}

/**
 * The feel laws of a type's drags (specs/04 §4.1), by the drag group's black-box suite (`DragTesting.feel`) with no
 * browser, on the type's guide example and `runs` models its Schema draws (4 unless given), or on `models`: each model
 * drawn, then every law over every part the drawing lets a pointer drag, at zoom 0.5, 1 and 2, with the type's own
 * drags under a page's (`drag`). One result per law, each with the moves it checked; a law that checked nothing is not
 * ok.
 */
export const dragFeel = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: DragFeelOptions<M>
): Effect.Effect<ReadonlyArray<LawResult & { readonly checked: number }>, never, Text.TextMetrics> =>
  Effect.flatMap(
    Effect.mapError(
      samples(diagram, { ...options, runs: options?.runs ?? 4 }),
      (e) => `could draw only ${e.generated} models, ${e.discards} discarded (seed ${e.seed})`
    ),
    (models) =>
      Effect.flatMap(
        Effect.forEach(
          models,
          (model) => Effect.map(Diagram.drawTotal(diagram, model), ({ scene }) => ({ state: model, scene })),
          { concurrency: 1 }
        ),
        (cases) =>
          DragTesting.feel(Diagram.dragTarget(diagram, { drag: options?.drag }), cases, {
            laws: options?.laws,
            zoomLevels: options?.zoomLevels
          })
      )
  ).pipe(Effect.catch((why) => Effect.succeed([{ ...failed("dragFeel", undefined, why), checked: 0 }])))
