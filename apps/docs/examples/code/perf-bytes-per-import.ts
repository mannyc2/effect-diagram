// What each import costs. Every public entry is bundled and gzipped on its own (bench/gates/bytes.ts), so a page
// pays only for the entries it imports: the core modules it uses, and one entry per type it draws.
import * as Schema from "effect/Schema"
import { dataJson } from "../../src/files.ts"

const { value } = dataJson(
  "bytes-per-import.json",
  Schema.Struct({
    at: Schema.String,
    rows: Schema.Array(Schema.Struct({ entry: Schema.String, gzipped: Schema.Finite }))
  })
)
export const at = value.at
const heaviest = <A extends { readonly gzipped: number }>(rows: ReadonlyArray<A>) =>
  [...rows].sort((a, b) => b.gzipped - a.gzipped)

/** The core modules (`effect-diagram/Diagram`, ...) and each type's entry (`effect-diagram/types/gantt`), heaviest first. */
export const modules = heaviest(value.rows.filter((r) => /^\.\/[A-Z]\w*$/.test(r.entry)))
export const types = heaviest(value.rows.filter((r) => /^\.\/types\/\w+$/.test(r.entry)))

/** Gzipped kB, one decimal. */
export const kB = (bytes: number): number => Math.round(bytes / 100) / 10
