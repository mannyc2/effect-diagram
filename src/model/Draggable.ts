/**
 * What a reader's drag may change in a model, as the model's Schema says it (REDESIGN.md at f57f40e5a, decision 3). On every
 * type a drag may change the model's structure: the order of a list, what each list holds, and which part a
 * reference names. A number or a literal is the data unless the Schema marks it: a pie slice's value is what the
 * pie says, and a quadrant point's x is where its author put it, so the quadrant marks its x and the pie marks
 * nothing. A reference is a string field whose Schema says which parts' ids it names.
 *
 * Both are annotations, as Effect's own `title` and `description` are, so a Schema says them beside the rest, and
 * a page that never drags reads neither.
 */
import type { Schema } from "effect"
import { Predicate, SchemaAST } from "effect"

/**
 * The annotation on a string field that names a part by its id: the lists at the top of the model whose parts'
 * `id`s it takes, as `Schema.String.annotate({ [Draggable.names]: ["nodes"] })`.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const names = "effect-diagram/names"

/**
 * The annotation on a number, or on a union of literals, that a reader's drag may change: `true`, or for a number
 * the least and most it slides to, as a quadrant point's x stays on the chart:
 * `Schema.Number.annotate({ [Draggable.draggable]: { least: 0, most: 1 } })`.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const draggable = "effect-diagram/draggable"

/** The least and most a number a drag slides goes to, each left out where it has none. */
export type Range = Readonly<{ least?: number | undefined; most?: number | undefined }>

// Each annotation declared on Schema's own Annotations interface, as Schema's docs show, so a Schema that writes one
// is checked where it's written and a reader gets it typed.
declare module "effect/Schema" {
  namespace Annotations {
    interface Annotations {
      /** The lists at the top of the model whose parts' ids a string field names. */
      readonly "effect-diagram/names"?: ReadonlyArray<string> | undefined
      /** That a drag may change a number or a literal, or the range a number slides in. */
      readonly "effect-diagram/draggable"?: true | Range | undefined
    }
  }
}

/** The annotations a Schema says, as Schema's own Annotations interface declares them. */
type Said = Schema.Annotations.Annotations

/** The node of a value: an optional field's one member, and a recursive Schema's own node. */
export const unwrap = (ast: SchemaAST.AST): SchemaAST.AST => {
  if (ast._tag === "Suspend") return unwrap(ast.thunk())
  if (ast._tag === "Union") {
    const kept = ast.types.filter((member) => member._tag !== "Undefined" && member._tag !== "Null")
    if (kept.length === 1 && kept[0] !== undefined) return unwrap(kept[0])
  }
  return ast
}

const annotation = <Key extends typeof names | typeof draggable>(key: Key, ast: SchemaAST.AST): Said[Key] =>
  SchemaAST.resolveAt<Said[Key]>(key)(ast) ?? SchemaAST.resolveAt<Said[Key]>(key)(unwrap(ast))

/** The lists whose parts' ids a string field names, or undefined where it names none. */
export const namesOf = (ast: SchemaAST.AST): ReadonlyArray<string> | undefined =>
  annotation(names, ast)

/**
 * Where a reader's drag may take a number or a literal: the range a number slides in, empty for a literal or a
 * number with no bounds, or undefined where the drag may not change it.
 */
export const rangeOf = (ast: SchemaAST.AST): Range | undefined => {
  const value = annotation(draggable, ast)
  return value === true ? {} : value
}

/**
 * The node of a union that a value takes: a list's for a list, and for a record the one whose literal fields the
 * record holds and whose required fields it has, as a railroad's `{ type: "choice" }` takes the choice and an axis
 * with a `min` and a `max` takes the range. Any other node is its own.
 */
export const memberOf = (ast: SchemaAST.AST, value: unknown): SchemaAST.AST => {
  const node = unwrap(ast)
  if (node._tag !== "Union") return node
  const fits = (member: SchemaAST.AST): boolean => {
    if (Array.isArray(value)) return member._tag === "Arrays"
    if (!Predicate.isObject(value)) return member._tag !== "Arrays" && member._tag !== "Objects"
    return member._tag === "Objects" && member.propertySignatures.every((signature) => {
      const held = value[String(signature.name)]
      if (held === undefined) return SchemaAST.isOptional(signature.type)
      const field = unwrap(signature.type)
      return field._tag !== "Literal" || field.literal === held
    })
  }
  return node.types.map(unwrap).find(fits) ?? node
}
