/**
 * The feel laws' names, cases and verdicts (contract C2's `DragTesting` types, which `DragTesting` exports from here),
 * and the zooms they run at. Plain.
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

/** Every law, in the order `feel` reports them. */
export const laws: ReadonlyArray<Law> = [
  "reach",
  "still",
  "small",
  "follow",
  "blend",
  "order",
  "escape",
  "fresh",
  "flick",
  "nestedReflow",
  "jitter",
  "zoomInvariance",
  "rateInvariance",
  "handoff",
  "chainRoundTrip",
  "rebase",
  "betweenExactAtVertices",
  "betweenFarField"
]

/** The zooms every law runs at unless `zoomLevels` says otherwise (spec 04 §4.1.12). */
export const zoomLevels: ReadonlyArray<number> = [0.5, 1, 2]
