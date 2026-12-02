/**
 * TypeScript 5.9's JS API (the `typescript-5.9` alias in the root package.json): the parser and checker the gates
 * and the yardstick read source with, since TypeScript 7 ships no JS API. A library only: nothing here type-checks the
 * package or its consumers (TypeScript 7 does that, in `ready` and check-packed).
 */
import * as path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "../..")

// The checker's types are not worth carrying here: the gates use a handful of its functions.
// oxlint-disable-next-line typescript/no-explicit-any
let loaded: any
// oxlint-disable-next-line typescript/no-explicit-any
export const typescript = async (): Promise<any> => {
  loaded ??= (await import(path.join(ROOT, "node_modules/typescript-5.9/lib/typescript.js"))).default
  return loaded
}
