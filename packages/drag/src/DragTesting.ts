/**
 * The black-box feel laws (contract C2, `packages/effect-diagram/test/contracts/dragTesting.ts`; specs/04 §4.1): every
 * law read from a session's previews alone, so any engine and any `VarySolver` is checked alike (PAT-20). `feel` runs
 * them on the drag every caller gets (`Drag.start`); the suite itself takes the engine as a value, so a planted mutant
 * is checked the same way. The v1 laws stand aside at `DragTestingV1` until their callers move here.
 *
 * @since 1.0.0
 */
import type * as Effect from "effect/Effect"
import * as Drag from "./Drag.ts"
import type { Driver } from "./internal/drag/feel/driver.ts"
import { feelWith } from "./internal/drag/feel/suite.ts"
import type { Case, Law, Result } from "./internal/drag/feel/types.ts"

export type { Case, Law, Result } from "./internal/drag/feel/types.ts"

/** The drag every caller gets, as the suite drives it. */
const engine: Driver = {
  start: (target, options) => Drag.start(target, options),
  reach: Drag.reach,
  mainMarks: Drag.mainMarks,
  grabOf: Drag.grabOf,
  grabPoint: Drag.grabPoint,
  feel: Drag.Feel
}

/**
 * Every law (or `laws`) over every draggable part of every case, at zoom 0.5, 1 and 2 (or `zoomLevels`), read from the
 * previews alone, against the `VarySolver` in context (Levenberg-Marquardt where none is given), seeded alike on every
 * run. A law that checked nothing is not ok. Its error is `never`: a failing render refuses its state, as in
 * `Drag.start`, and a law it starves fails as unchecked.
 *
 * @since 1.0.0
 */
export const feel = <S, A, R, E>(
  target: Drag.Target<S, A, R, E>,
  cases: ReadonlyArray<Case<S>>,
  options?: {
    readonly laws?: ReadonlyArray<Law> | undefined
    readonly zoomLevels?: ReadonlyArray<number> | undefined
  }
): Effect.Effect<ReadonlyArray<Result>, never, R> => feelWith(engine)(target, cases, options)
