/**
 * The black-box feel laws (contract C2, `packages/effect-diagram/test/contracts/dragTesting.ts`; specs/04 §4.1): every
 * law read from a session's previews alone, so any engine and any `VarySolver` is checked alike (PAT-20).
 *
 * M2 builds `feel` here (specs/FINISH.md); until it lands, this module holds the contract's types. The v1 laws stand
 * aside at `DragTestingV1` until their callers move here.
 *
 * @since 1.0.0
 */
import type * as Scene from "@effect-diagram/scene/Scene"

/** A feel law's name. */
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

/** A state and the scene it is drawn as: drags show scenes. */
export interface Case<S> {
  readonly state: S
  readonly scene: Scene.Scene
}

/** One law's verdict over every case. */
export interface Result {
  readonly law: Law
  readonly ok: boolean
  /** Moves checked; a law that checked none is not ok. */
  readonly checked: number
  readonly message?: string | undefined
  readonly counterexample?: unknown
}
