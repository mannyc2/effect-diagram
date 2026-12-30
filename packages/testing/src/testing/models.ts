/**
 * What a law takes and gives: random valid models of a type from its catalog (`arbitrary`), the options a law takes
 * (`CheckOptions`; `ModelOptions` over a type's models; `LawOptions` where it draws them), and what one that does not
 * hold fails with (`LawError`), shared by every law of the group; a plain check gives a `LawResult`.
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
import * as Schema from "effect/Schema"
import { connect, encode, wellFormed } from "../internal/testing/doc.ts"

/**
 * Each type's `arbitrary`, compiled from its Schema once: an `Arbitrary` is a plain generator, the same draws from the
 * same seed however often it is used, and every law over the type draws from it.
 */
// An `Arbitrary<M>` is stored for the diagram of models `M` it was made from, so it comes back as one.
const made = /*#__PURE__*/ new WeakMap<object, Arbitrary.Arbitrary<unknown>>()

/**
 * Random valid models of a type, with references that resolve, from the catalog: the Schema draws a model, the
 * checker's own fixes connect its references, and only models that check stay. Every string is well-formed UTF-16:
 * the Schema's strings include lone surrogates (Effect's string edge cases, and its shrinks), which no reader or
 * writer is given, so each becomes `?` (U+FFFD, which `String.prototype.toWellFormed` writes, is not in the face).
 * @stability unstable
 */
export const arbitrary = <M, E>(diagram: Diagram.Diagram<M, E>): Arbitrary.Arbitrary<M> => {
  const known = made.get(diagram)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- stored for this diagram, so its models are M
  if (known !== undefined) return known as Arbitrary.Arbitrary<M>
  const fresh = Arbitrary.schema(diagram.schema).pipe(
    Arbitrary.filterMap((model) => Data.check(diagram.schema, connect(diagram, wellFormed(encode(diagram, model)))))
  )
  made.set(diagram, fresh)
  return fresh
}

/** How a law is checked: how many draws, from which seed, or the one draw a replay token names. */
export interface CheckOptions {
  /** How many models, or values of its own, a law draws; 50 unless given. */
  readonly runs?: number | undefined
  /** The seed they are drawn from; 1 unless given, so a law checks the same ones on every run. */
  readonly seed?: number | undefined
  /**
   * A failure's `replay` token: the law checks that one model again, and the steps that shrank it, in place
   * of the guide example and the models it draws. Give it to the law that reported it. A law that draws
   * nothing, as its `models` are given, checks those all the same.
   */
  readonly replay?: string | undefined
}

/** How a law over a type's models is checked, and on which models. */
export interface ModelOptions extends CheckOptions {
  /** The models to check, salvaged first; absent, the type's guide example and `runs` models from `arbitrary`. */
  readonly models?: ReadonlyArray<unknown> | undefined
}

/**
 * What a law checks, and how. A law checks the models given, else the type's guide example and then `runs` models
 * `arbitrary` draws from `seed`, growing to size 8, through `Arbitrary.checkEffect`: a failure shrinks to the smallest
 * model that still fails, and its result carries a `replay` token. These are all the options there are, as `laws` and
 * the laws of a type's drawing take them; a law that reads fewer takes fewer (`ModelOptions`, `CheckOptions`).
 */
export interface LawOptions extends ModelOptions {
  /** The widths the drawing laws draw at, besides the look's reading width; each law has its own unless given. */
  readonly widths?: ReadonlyArray<number> | undefined
  /** The look every law of a drawing draws with, and `contrast` checks; `Look.standard` unless given. */
  readonly look?: Look.Look | undefined
  /**
   * The parts `fitSound` expects a mark for, narrower than the type's own word (`Diagram.Options.unmarked`, which it
   * always heeds); absent, every other part.
   */
  readonly drawn?: ((part: Part.Ref, model: unknown) => boolean) | undefined
}

/**
 * A law that does not hold: why, the first counterexample, the smallest one checking found, and a token that checks the
 * failing model again, with the steps that shrank it (`LawOptions.replay`): only for a model the law drew itself, not
 * the guide example or a model it was given. The token is Effect's own (`Arbitrary.Replay`), which holds only for the
 * Effect release that made it.
 */
export class LawError
  extends /*#__PURE__*/ Schema.TaggedError<LawError, { readonly "~effect-diagram/testing/LawError": unique symbol }>()(
    "LawError",
    {
      law: Schema.String,
      message: Schema.String,
      counterexample: /*#__PURE__*/ Schema.optional(Schema.Unknown),
      replay: /*#__PURE__*/ Schema.optional(Schema.String)
    }
  )
{}

/** A plain check's result (`contrast`, `geometry`): the first counterexample, if any, the smallest one checking found. */
export interface LawResult {
  readonly law: string
  readonly ok: boolean
  readonly counterexample?: unknown
  readonly message?: string | undefined
}
