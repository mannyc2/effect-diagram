/**
 * `effect-diagram/mermaid`: Mermaid's text read into the library's types and written back, a grammar for each kind
 * (`Mermaid.Pie`, `Mermaid.Flowchart`, ...), as a format that loads every kind now (`all`), only the kinds a page
 * names (`of`), or each the first time a text needs it (`lazy`, and `lazyOf` for the kinds a page names).
 */
export { lazyOf, of } from "./Format.ts"
export { lazy } from "./Lazy.ts"
export * as Mermaid from "./Mermaid.ts"
export { all } from "./Readers.ts"
export type { Grammar } from "./Grammar.ts"
