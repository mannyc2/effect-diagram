/**
 * `effect-diagram/DragTesting`: the drag feel laws (spec 04 §4.1), black-box: every law reads only a session's
 * previews, its spec, its drop and what the target says, never the engine's memory, so any target, any engine and
 * either `VarySolver` is checked alike. A diagram type runs them through `dragFeel` in `@effect-diagram/testing`.
 *
 * The laws (each result counts how often its law was checked): `reach`, `still`, `small`, `follow`, `blend`,
 * `betweenExactAtVertices`, `betweenFarField`, `order`, `escape`, `fresh`, `flick`, `nestedReflow`, `jitter`,
 * `zoomInvariance`, `rateInvariance`, `handoff`, `chainRoundTrip`, `rebase`.
 *
 * Nothing here imports a test runner.
 *
 * @stability unstable
 * @since 1.0.0
 */
import type * as Effect from "effect/Effect"
import type * as Drag from "./Drag.ts"
import * as Feel from "./internal/drag/feel.ts"
import type { Case, Result } from "./internal/drag/feel.ts"

export type { Case, Law, Result } from "./internal/drag/feel.ts"

/** Every law's name, in the order `feel` reports them. */
export const laws: ReadonlyArray<Feel.Law> = Feel.LAWS

/**
 * The feel laws of a target's drags, by a fuzzer with no browser, once per `VarySolver`: one run per case, each
 * pressing a random part of the case's scene and walking the pointer (small steps with pauses, flicks and reversals,
 * tremor, the same walk at twice the rate), with the renders landing in random orders. One result per law, with how
 * often it was checked; the same cases give the same results (the walks are seeded).
 *
 * @stability unstable
 */
export const feel: <S, A, R, E>(
  target: Drag.Target<S, A, R, E>,
  cases: ReadonlyArray<Case<S>>,
  options?: { readonly seed?: number | undefined; readonly steps?: number | undefined }
) => Effect.Effect<ReadonlyArray<Result>, never, R> = Feel.feel
