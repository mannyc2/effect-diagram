/**
 * The models a law checks: random valid models of a type from its catalog (`arbitrary`), the options every law takes
 * (`LawOptions`).
 *
 * `arbitrary` exposes `effect/Arbitrary`, which Effect 4 marks unstable.
 *
 * @stability unstable
 * @since 1.0.0
 */
import type * as Diagram from "@effect-diagram/core/Diagram"
import * as Data from "@effect-diagram/doc/Data"
import type * as Part from "@effect-diagram/doc/Part"
import type * as Look from "@effect-diagram/scene/Look"
import * as Arbitrary from "effect/Arbitrary"
import { connect, encode, wellFormed } from "../internal/testing/doc.ts"

/**
 * Random valid models of a type, with references that resolve, from the catalog: the Schema draws a model, the
 * checker's own fixes connect its references, and only models that check stay. Every string is well-formed UTF-16:
 * the Schema's strings include lone surrogates (Effect's string edge cases, and its shrinks), which no reader or
 * writer is given, so each becomes `?` (U+FFFD, which `String.prototype.toWellFormed` writes, is not in the face).
 * @stability unstable
 */
export const arbitrary = <M, E>(diagram: Diagram.Diagram<M, E>): Arbitrary.Arbitrary<M> =>
  Arbitrary.schema(diagram.schema).pipe(
    Arbitrary.filterMap((model) => Data.check(diagram.schema, connect(diagram, wellFormed(encode(diagram, model)))))
  )

/**
 * What a law checks, and how. A law checks the models given, else the type's guide example and then `runs` models
 * `arbitrary` draws from `seed`, growing to size 8, through `Arbitrary.checkEffect`: a failure shrinks to the smallest
 * model that still fails, and its result carries a `replay` token.
 */
export interface LawOptions {
  /** How many models a law draws; 50 unless given. */
  readonly runs?: number | undefined
  /** The widths the drawing laws draw at, besides the look's reading width; each law has its own unless given. */
  readonly widths?: ReadonlyArray<number> | undefined
  /** The look every law draws with, and `contrast` checks; `Look.standard` unless given. */
  readonly look?: Look.Look | undefined
  /** The models to check, salvaged first; absent, the type's guide example and `runs` models from `arbitrary`. */
  readonly models?: ReadonlyArray<unknown> | undefined
  /** The parts `fitSound` expects a mark for (an untitled bar series draws as its rows' bars); absent, every part. */
  readonly drawn?: ((part: Part.Ref, model: unknown) => boolean) | undefined
  /** The seed the models are drawn from; 1 unless given, so a law checks the same models on every run. */
  readonly seed?: number | undefined
  /**
   * A failing result's `replay` token: the law checks that one model again, and the steps that shrank it, in place
   * of the guide example and the models it draws. Give it to the law that reported it.
   */
  readonly replay?: string | undefined
}
