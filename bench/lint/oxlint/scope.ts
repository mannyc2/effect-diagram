/**
 * Scope lookups that return an Option. Vendored from effect-oxlint 0.4.0 (MIT, LICENSE beside this file), the part
 * the repo's rules use.
 */
import type { Scope, Variable } from "@oxlint/plugins"
import * as Option from "effect/Option"

/** The scope around `scope`, none at the global scope. */
export const upper = (scope: Scope): Option.Option<Scope> => Option.fromNullishOr(scope.upper)

/** The variable `name` names, read in `scope`: declared there or in a scope around it. */
export const findVariableUp = (scope: Scope, name: string): Option.Option<Variable> =>
  Option.orElse(
    Option.fromNullishOr(scope.set.get(name)),
    () => Option.flatMap(upper(scope), (around) => findVariableUp(around, name))
  )
