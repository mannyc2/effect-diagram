/**
 * Contract C2, `effect-diagram/DragTesting` (`@effect-diagram/drag/DragTesting`): the black-box feel laws, as G3 calls
 * them. Declarations only (see `./drag.ts`).
 */
import type * as Scene from "effect-diagram/Scene"
import type * as Effect from "effect/Effect"
import type * as Drag from "./drag.ts"

export type Law =
  | "reach"
  | "still"
  | "small"
  | "follow"
  | "blend"
  | "order"
  | "escape"
  | "fresh"
  | "flick"
  | "nestedReflow"
  | "jitter"
  | "zoomInvariance"
  | "rateInvariance"
  | "handoff"
  | "chainRoundTrip"
  | "rebase"
  | "betweenExactAtVertices"
  | "betweenFarField"

/** A state and the scene it is drawn as. Why a `Scene` (the sheet allowed a `PreparedVisual`): drags show scenes. */
export interface Case<S> {
  readonly state: S
  readonly scene: Scene.Scene
}

export interface Result {
  readonly law: Law
  readonly ok: boolean
  /** Moves checked; a law that checked none is not ok. */
  readonly checked: number
  readonly message?: string | undefined
  readonly counterexample?: unknown
}

/**
 * Every law (or `laws`) over every case, read from the previews alone, against the `VarySolver` in context. Why its
 * error is `never`: a failing render refuses its state, as in `Drag.start`; a law it starves fails as unchecked.
 */
export declare const feel: <S, A, R, E>(
  target: Drag.Target<S, A, R, E>,
  cases: ReadonlyArray<Case<S>>,
  options?: {
    readonly laws?: ReadonlyArray<Law> | undefined
    readonly zoomLevels?: ReadonlyArray<number> | undefined
  }
) => Effect.Effect<ReadonlyArray<Result>, never, R>
