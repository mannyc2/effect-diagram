/**
 * TypeScript 5.9's JS API (the `typescript-5.9` alias in the root package.json): the parser and checker the gates
 * and the yardstick read source with, since TypeScript 7 ships no JS API. A library only: nothing here type-checks the
 * package or its consumers (TypeScript 7 does that, in `ready` and check-packed).
 */
import * as Effect from "effect/Effect"
import * as Path from "effect/Path"
import { ROOT } from "./workspace.ts"

// The checker's types are not worth carrying here: the gates use a handful of its functions.
// oxlint-disable-next-line typescript/no-explicit-any
export type TypeScript = any

/** The module (imported once a process: the runtime keeps it). */
export const typescript = Effect.fn("bench/ts/typescript")(function*() {
  const path = yield* Path.Path
  const file = path.join(ROOT, "node_modules/typescript-5.9/lib/typescript.js")
  const loaded: { readonly default: TypeScript } = yield* Effect.promise(() => import(file))
  return loaded.default
})
