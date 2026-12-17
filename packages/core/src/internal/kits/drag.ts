/**
 * Type-authoring drag helpers: building a part's value drag (`valueDrag`) and reading which end of a connector a
 * choice moved (`endMoved`, for a type's `Placeless` filter).
 */
import type * as Part from "@effect-diagram/doc/Part"
import * as Option from "effect/Option"
import * as String from "effect/String"
import type { Choice, Override } from "../catalog/catalogTypes.ts"
import { valueSpec } from "../catalog/values.ts"

/**
 * A type's drag that varies a part's numbers where `valuesOf` gives them, as `valueSpec`'s arguments, and the default
 * drags for any other part: a quadrant chart's points, a single-series chart's rows.
 */
export const valueDrag = <M>(
  valuesOf: (model: M, part: Part.Ref) => Option.Option<Readonly<Parameters<typeof valueSpec>>>
): Override<M> =>
(generated, model, part) =>
  Option.match(valuesOf(model, part), {
    onNone: () => generated.all,
    onSome: (args) => valueSpec<M>(...args)
  })

/**
 * The end a choice moves, as a type's `Placeless` reads it: which end (`from`, `to`) of a part in `collection` lands on
 * which part of `onto`, by id; none for any other choice (a move, a value, an end onto another collection). Parses only
 * the first two `:` delimiters so target ids containing `:` stay intact.
 */
export const endMoved = (
  part: Part.Ref,
  choice: Choice,
  collection: string,
  onto: string
): Option.Option<{ readonly end: string; readonly id: string }> => {
  if (part.collection !== collection || !String.startsWith("end:")(choice.key)) return Option.none()
  const rest = String.slice(4)(choice.key)
  const sep = String.indexOf(":")(rest)
  if (Option.isNone(sep) || sep.value === 0) return Option.none()
  const end = String.slice(0, sep.value)(rest)
  const to = String.slice(sep.value + 1)(rest)
  const prefix = `${onto}/`
  return !String.startsWith(prefix)(to)
    ? Option.none()
    : Option.some({ end, id: String.slice(prefix.length)(to) })
}
