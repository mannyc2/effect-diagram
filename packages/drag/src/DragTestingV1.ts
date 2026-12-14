/**
 * `effect-diagram/DragTesting`: the drag engine's own laws, checked with no browser. The feel laws are a white-box
 * test of the plain core `Drag.start` runs: a fuzzer walks the pointer, lands the renders in the orders a real drag
 * meets, and reads the drag's memory on every frame. They live beside the engine, so its insides stay its own; a
 * diagram type runs them through `dragFeelV1` in `effect-diagram/testing`, which draws its models and hands them here.
 *
 * The laws (each result counts how often its law was checked):
 * - `reach`: a drop lands on a state the spec reaches, and the model takes it.
 * - `still`: a render landing while the pointer is still moves nothing on screen and changes no match.
 * - `small`: the state shown changes only across a boundary of the spec, by its stickiness; a blend's targets move at
 *   most as far as the pointer does.
 * - `follow`: a free `vary` keeps the grabbed point under the pointer.
 * - `blend`: a `between` moves every mark continuously.
 * - `order`: once every render has landed, the state shown is the same whichever order they landed in.
 * - `escape`: a cancel puts back the start exactly and stops every render.
 *
 * Nothing here imports a test runner, and nothing runs an Effect.
 *
 * @stability unstable
 * @since 1.0.0
 */
import type * as Text from "@effect-diagram/text/Text"
import type * as Effect from "effect/Effect"
import type * as Drag from "./DragV1.ts"
import * as Feel from "./internal/dragV1/feel.ts"
import type { Case, Result } from "./internal/dragV1/feel.ts"

export type { Case, Law, Result } from "./internal/dragV1/feel.ts"

/**
 * The feel laws (U-drag-algebra) of a target's drags, by a fuzzer with no browser: one run per case, in turn, each
 * grabbing a random part of the case's scene, walking the pointer in steps of at most 2 px with pauses, and landing
 * the renders nearest first, in a random order, or slower than the pointer, by turns. `drag` is a page's drags over
 * the target's (`Drag.StartOptions.drag`). One result per law, with how often it was checked; the same cases give the
 * same results (the walk is seeded).
 *
 * @stability unstable
 */
export const feel: <M>(
  target: Drag.Target<M>,
  cases: ReadonlyArray<Case<M>>,
  options?: { readonly drag?: Drag.Override<M> | undefined }
) => Effect.Effect<ReadonlyArray<Result>, never, Text.TextMetrics> = Feel.feel
