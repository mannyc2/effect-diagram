/**
 * The slice loop `Kernel.run` and `Diagram.draw` share. It fails with plain numbers, not `Problem.DiagramError` (a
 * Schema class), so a page that only draws loads no Schema; `Kernel.run` makes the error.
 */
import * as Effect from "effect/Effect"
import * as Plain from "./run.ts"

/** Runs in slices of about `sliceMs`, yielding between them, so an interrupt lands within one slice. */
export const sliced = <Out>(run: Plain.Run<Out>, budget: Plain.Limits): Effect.Effect<Out, Plain.Over> =>
  Effect.suspend(() => {
    const next = Plain.slices(run, budget)
    const loop: Effect.Effect<Out, Plain.Over> = Effect.suspend(() => {
      const r = next()
      if (r === undefined) return Effect.andThen(Effect.yieldNow, loop)
      return "over" in r ? Effect.fail(r) : Effect.succeed(r.value)
    })
    return loop
  })
