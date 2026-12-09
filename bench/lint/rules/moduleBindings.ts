/**
 * The names a file binds at its top level. Ported from shopify-dvr's `@dvr/lint`.
 */
import type { ESTree } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Predicate from "effect/Predicate"

type Binding = ESTree.BindingPattern | ESTree.BindingRestElement

const patternNames = (pattern: Binding): ReadonlyArray<string> => {
  if (pattern.type === "Identifier") return [pattern.name]
  if (pattern.type === "AssignmentPattern") return patternNames(pattern.left)
  if (pattern.type === "RestElement") return patternNames(pattern.argument)
  if (pattern.type === "ArrayPattern") {
    return Array.flatMap(Array.filter(pattern.elements, Predicate.isNotNull), patternNames)
  }
  return Array.flatMap(
    pattern.properties,
    (property) => patternNames(property.type === "RestElement" ? property : property.value)
  )
}

const declaredNames = (node: ESTree.Node | null): ReadonlyArray<string> => {
  if (node === null) return []
  if (node.type === "ImportDeclaration") return Array.map(node.specifiers, (specifier) => specifier.local.name)
  if (node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration") {
    return declaredNames(node.declaration)
  }
  if (node.type === "VariableDeclaration") {
    return Array.flatMap(node.declarations, (declarator) => patternNames(declarator.id))
  }
  if (
    node.type === "FunctionDeclaration" ||
    node.type === "TSDeclareFunction" ||
    node.type === "ClassDeclaration" ||
    node.type === "TSTypeAliasDeclaration" ||
    node.type === "TSInterfaceDeclaration" ||
    node.type === "TSEnumDeclaration" ||
    node.type === "TSModuleDeclaration" ||
    node.type === "TSImportEqualsDeclaration"
  ) {
    return node.id?.type === "Identifier" ? [node.id.name] : []
  }
  return []
}

/** Whether the file's top level imports or declares `name` (values and types alike). */
export const isModuleBound = (program: ESTree.Program, name: string): boolean =>
  Array.contains(Array.flatMap(program.body, declaredNames), name)
