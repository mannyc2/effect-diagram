/**
 * `no-tuple-pack-declaration`: one name per declaration, not several packed into an array literal to save lines.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Diagnostic from "../oxlint/diagnostic.ts"
import * as Rule from "../oxlint/rule.ts"
import { RuleContext } from "../oxlint/ruleContext.ts"
import * as Visitor from "../oxlint/visitor.ts"

type Element = ESTree.ArrayExpression["elements"][number]

const unwrapped = (node: ESTree.Node): ESTree.Node =>
  node.type === "ParenthesizedExpression" || node.type === "TSAsExpression" || node.type === "TSSatisfiesExpression"
    ? unwrapped(node.expression)
    : node

// An array literal of plain values: no hole and no spread, so each element is one value for one name.
const isTuple = (node: ESTree.Node): node is ESTree.ArrayExpression => {
  const inner = unwrapped(node)
  return inner.type === "ArrayExpression" &&
    Array.every(inner.elements, (element: Element) => element !== null && element.type !== "SpreadElement")
}

const patternNames = (pattern: ESTree.Node | null): ReadonlyArray<string> => {
  if (pattern === null) return []
  if (pattern.type === "Identifier") return [pattern.name]
  if (pattern.type === "AssignmentPattern") return patternNames(pattern.left)
  if (pattern.type === "RestElement") return patternNames(pattern.argument)
  if (pattern.type === "ArrayPattern") return Array.flatMap(pattern.elements, patternNames)
  return []
}

// `[a, b] = [b, a]`: every value is a name the pattern assigns, so the array is the swap, not a pack.
const isSwap = (pattern: ESTree.Node, tuple: ESTree.ArrayExpression): boolean => {
  const names = patternNames(pattern)
  return Array.every(
    tuple.elements,
    (element: Element) => element !== null && element.type === "Identifier" && Array.contains(names, element.name)
  )
}

const isPack = (pattern: ESTree.Node, value: ESTree.Node | null): boolean => {
  if (pattern.type !== "ArrayPattern" || value === null) return false
  const tuple = unwrapped(value)
  return isTuple(tuple) && !isSwap(pattern, tuple)
}

/** `const [a, b] = [x, y]` and `[a, b] = [x, y]`: declare (or assign) each name on its own line. */
export const noTuplePackDeclaration = Rule.define({
  name: "no-tuple-pack-declaration",
  meta: Rule.meta({
    type: "suggestion",
    description:
      "Disallow declaring or assigning several names from an array literal (`const [a, b] = [x, y]`); a swap and a function's tuple are fine.",
    messages: {
      pack:
        "`[a, b] = [x, y]` packs several declarations into one line. Write one `const a = x` per name: each reads, diffs and types on its own. A swap (`[a, b] = [b, a]`) and a tuple a function returns (`const [a, b] = f()`) are fine."
    }
  }),
  create: function*() {
    const ctx = yield* RuleContext
    const report = (node: ESTree.Node) => ctx.report(Diagnostic.fromId({ node, messageId: "pack" }))
    return Visitor.merge(
      Visitor.on("VariableDeclarator", report, (node) => isPack(node.id, node.init)),
      Visitor.on(
        "AssignmentExpression",
        report,
        (node) => node.operator === "=" && isPack(node.left, node.right)
      )
    )
  }
})
