/**
 * The feel laws of a diagram type's drags (U-drag-algebra), with no browser: the type's models, each drawn afresh
 * for its run, handed to the drag group's fuzzer (`DragTesting.feel`), which checks the laws on every frame of the
 * plain core the engine runs.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as DragTesting from "@effect-diagram/drag/DragTestingV1"
import type * as Drag from "@effect-diagram/drag/DragV1"
import type * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import { failed, samples } from "../internal/testing/run.ts"
import type { LawResult } from "./law.ts"
import type { LawOptions } from "./models.ts"

/**
 * Runs the fuzzer over `models` and checks the laws: `runs` runs (24 unless given), each on the next model in turn,
 * drawn for it. Runs take turns: renders landing nearest first, in a random order, and nearest first but slower than
 * the pointer (one frame in ten).
 */
export const feel = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  models: ReadonlyArray<M>,
  options?: { readonly runs?: number | undefined; readonly drag?: Drag.Override<M> | undefined }
): Effect.Effect<ReadonlyArray<LawResult & { readonly checked: number }>, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const turns: Array<M> = []
    for (let n = 0; n < (options?.runs ?? 24) && models.length > 0; n++) {
      const model = models[n % models.length]
      if (model !== undefined) turns.push(model)
    }
    const cases = yield* Effect.forEach(
      turns,
      (model) => Effect.map(Diagram.drawTotal(diagram, model), ({ scene }) => ({ model, scene })),
      { concurrency: 1 }
    )
    return yield* DragTesting.feel(Diagram.dragTargetV1(diagram), cases, { drag: options?.drag })
  })

/**
 * The feel laws of a type's drags (U-drag-algebra), by a drag fuzzer with no browser: random parts of random models,
 * pointer paths in steps of at most 2 px, pauses, and renders landing nearest first, in random orders and slower
 * than the pointer. One result per law: `reach`, `still`, `small`, `follow`, `blend`, `order` and `escape`. The
 * fuzzer plays its models in turn on one random walk, so it samples them (`runs`, 12 unless given) rather than
 * checking each alone.
 */
export const dragFeel = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions & { readonly drag?: Drag.Override<M> | undefined }
): Effect.Effect<ReadonlyArray<LawResult>, never, Text.TextMetrics> =>
  Effect.flatMap(
    Effect.mapError(
      samples(diagram, { ...options, runs: options?.runs ?? 12 }),
      (e) => `could draw only ${e.generated} models, ${e.discards} discarded (seed ${e.seed})`
    ),
    (models) => feel(diagram, models, { runs: Math.max(24, models.length), drag: options?.drag })
  ).pipe(Effect.catch((why) => Effect.succeed([failed("dragFeel", undefined, why)])))
