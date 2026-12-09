/**
 * Whether a name is an Effect module, by its import. Ported from shopify-dvr's `@dvr/lint`.
 */
import type { ESTree, Scope, Variable } from "@oxlint/plugins"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Scopes from "../oxlint/scope.ts"

const importedName = (node: ESTree.ImportSpecifier): string =>
  node.imported.type === "Literal" ? node.imported.value : node.imported.name

const bindsEffectModule = (variable: Variable, module: string): boolean =>
  Array.some(variable.defs, (def) => {
    const declaration = def.parent
    const specifier = def.node
    return (
      def.type === "ImportBinding" &&
      declaration?.type === "ImportDeclaration" &&
      ((specifier.type === "ImportNamespaceSpecifier" && declaration.source.value === `effect/${module}`) ||
        (specifier.type === "ImportSpecifier" && declaration.source.value === "effect" &&
          importedName(specifier) === module))
    )
  })

/**
 * Whether `name`, read in `scope`, is the Effect module `module`: bound by `import * as Name from "effect/<module>"`
 * or `import { <module> as Name } from "effect"`.
 */
export const isEffectModule = (scope: Scope, name: string, module: string): boolean =>
  Option.exists(Scopes.findVariableUp(scope, name), (variable) => bindsEffectModule(variable, module))

/** The `Module.member` a call's callee names, where the callee is a static member of a name. */
export const staticCallee = (
  node: ESTree.CallExpression
): Option.Option<{ readonly object: string; readonly member: string }> =>
  node.callee.type === "MemberExpression" && !node.callee.computed && node.callee.object.type === "Identifier" &&
    node.callee.property.type === "Identifier"
    ? Option.some({ object: node.callee.object.name, member: node.callee.property.name })
    : Option.none()
