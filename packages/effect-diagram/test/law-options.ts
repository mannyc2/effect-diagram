/**
 * What the laws are told about a built-in type's drawing: the parts it gives no mark by design, which `fitSound` then
 * expects none for (`LawOptions.drawn`). The gate's tests and the soak (`bench/soak.ts`) both read it here, so a model
 * the soak draws from another seed is checked as the gate checks seed 1's.
 */
import type * as Diagram from "effect-diagram/Diagram"
import * as Part from "effect-diagram/Part"
import type * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"

/** A type's parts with no mark: those of `collection` whose `field` is `value`. */
type Unmarked = readonly [collection: string, field: string, value: string]

const UNMARKED: Readonly<Record<string, Unmarked>> = {
  // A space is empty cells: nothing to draw.
  block: ["blocks", "kind", "space"],
  // An invisible line (`~~~`) only spaces its ends, as Mermaid's does.
  flowchart: ["edges", "line", "invisible"],
  // Flowchart's lines, in lanes.
  swimlane: ["edges", "line", "invisible"]
}

/** Whether a part is one the row leaves unmarked: found by the key the catalog gives its element, never by a guess. */
const unmarked =
  <M, E>(diagram: Diagram.Diagram<M, E>, [collection, field, value]: Unmarked) =>
  (part: Part.Ref, model: unknown): boolean => {
    if (part.collection !== collection) return false
    const elements = Part.elementsOf(model, collection)
    const keys = Option.match(Array.findFirst(diagram.collections, (c) => c.key === collection), {
      onNone: () => [],
      onSome: (keying) => Part.keysOf(elements, keying)
    })
    return Array.some(elements, (e, i) => keys[i] === part.id && Predicate.hasProperty(e, field) && e[field] === value)
  }

/** The options every law run of `diagram` takes, in the gate and in the soak; none for a type that marks every part. */
export const lawOptions = <M, E>(diagram: Diagram.Diagram<M, E>): Testing.LawOptions => {
  const row = UNMARKED[diagram.name]
  if (row === undefined) return {}
  const none = unmarked(diagram, row)
  return { drawn: (part, model) => !none(part, model) }
}
