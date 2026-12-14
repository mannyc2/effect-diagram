/**
 * The feel laws' names and the zooms they run at, with the contract's types (C2, `DragTesting`'s own) beside them, so
 * the suite reads them without importing `DragTesting`'s values: `DragTesting.feel` is the suite. Plain.
 */
import type { Case, Law, Result } from "../../../DragTesting.ts"

export type { Case, Law, Result }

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
