/**
 * Syntax tests on member expressions and calls. Vendored from effect-oxlint 0.4.0 (MIT, LICENSE beside this file),
 * the part the repo's rules use.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"

const nameOf = (node: ESTree.Expression | ESTree.PrivateIdentifier): Option.Option<string> =>
  node.type === "Identifier" ? Option.some(node.name) : Option.none()

/** Whether `node` is the static member `object.property`, `property` one name or any of several. */
export const isMember = (
  node: ESTree.MemberExpression,
  object: string,
  property: string | ReadonlyArray<string>
): boolean =>
  !node.computed &&
  Option.contains(nameOf(node.object), object) &&
  Option.exists(nameOf(node.property), (name) =>
    Predicate.isString(property) ? name === property : Array.contains(property, name))

/** Whether `node` calls the static member `object.property`. */
export const isCallOf = (
  node: ESTree.CallExpression,
  object: string,
  property: string | ReadonlyArray<string>
): boolean => node.callee.type === "MemberExpression" && isMember(node.callee, object, property)

/** The names along a chain of static members, `a.b.c` as `["a", "b", "c"]`; none where a link is computed. */
export const memberPath = (node: ESTree.MemberExpression): Option.Option<Array.NonEmptyReadonlyArray<string>> => {
  const collect = (
    current: ESTree.Expression,
    after: ReadonlyArray<string>
  ): Option.Option<Array.NonEmptyReadonlyArray<string>> => {
    if (current.type !== "MemberExpression") return Option.map(nameOf(current), (root) => Array.prepend(after, root))
    if (current.computed) return Option.none()
    return Option.flatMap(nameOf(current.property), (name) => collect(current.object, Array.prepend(after, name)))
  }
  return collect(node, [])
}
