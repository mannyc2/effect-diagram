/**
 * Suite 1 of spec 04 §4.2: the drag is polymorphic (`dragPolymorphicLaw`): an app's own drag target, over a state of
 * its own with no diagram, no patch and no layout rule, feels as a diagram's does, by the same feel laws.
 *
 * @stability unstable
 * @since 1.0.0
 */
import type * as Drag from "@effect-diagram/drag/Drag"
import * as DragTesting from "@effect-diagram/drag/DragTesting"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { failed } from "../../internal/testing/run.ts"
import type { LawResult } from "../law.ts"

/**
 * A target's requirements with no text measure among them: `unknown` where `R` holds no `Text.TextMetrics`, so any
 * target meets it; else a property no target has, so a target that measures text is refused where it is passed.
 */
export type NoText<R> = [Extract<R, Text.TextMetrics>] extends [never] ? unknown
  : { readonly "a polymorphic drag measures no text": never }

/** Which feel laws run, at which zooms (`DragTesting.feel`'s options). */
export interface FeelOptions {
  readonly laws?: ReadonlyArray<DragTesting.Law> | undefined
  readonly zoomLevels?: ReadonlyArray<number> | undefined
}

/** A run of the feel laws, shaped as `DragTesting.feel`: the drag every caller gets, or a planted engine's suite. */
export type Feel = <S, A, R, E>(
  target: Drag.Target<S, A, R, E>,
  cases: ReadonlyArray<DragTesting.Case<S>>,
  options?: FeelOptions
) => Effect.Effect<ReadonlyArray<DragTesting.Result>, never, R>

/** What `dragPolymorphicLaw` runs: the feel laws (every one unless given), the zooms, and whose suite. */
export interface PolymorphicOptions extends FeelOptions {
  /** The feel laws' run: `DragTesting.feel` unless given. */
  readonly feel?: Feel | undefined
}

/**
 * An app's own drag target feels as a diagram's does: `target`, over a state of the app's own, takes no text measure
 * (its type says so: a target whose requirements hold `Text.TextMetrics` is refused where it is passed), and every
 * feel law (or `laws`) holds over every case, at zoom 0.5, 1 and 2 (or `zoomLevels`), each having checked a move: the
 * suite draws the moves itself, seeded alike on every run. Its result names each feel law that failed, and why. A run
 * that met no law checked nothing.
 */
export const dragPolymorphicLaw = <S, A, R, E>(
  target: Drag.Target<S, A, R, E> & NoText<R>,
  cases: ReadonlyArray<DragTesting.Case<S>>,
  options?: PolymorphicOptions
): Effect.Effect<LawResult, never, R> =>
  Effect.map(
    (options?.feel ?? DragTesting.feel)(target, cases, { laws: options?.laws, zoomLevels: options?.zoomLevels }),
    (results): LawResult => {
      if (results.length === 0) return failed("dragPolymorphicLaw", undefined, "checked nothing: no feel law ran")
      const broken = Array.filter(results, (r) => !r.ok || r.checked === 0)
      return broken.length === 0
        ? { law: "dragPolymorphicLaw", ok: true }
        : failed(
          "dragPolymorphicLaw",
          Array.map(broken, (r) => r.law),
          Array.join(Array.map(broken, (r) => r.message ?? `${r.law} checked nothing`), "; ")
        )
    }
  )
