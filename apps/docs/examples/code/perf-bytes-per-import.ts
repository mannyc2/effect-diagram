// What each import costs. Every public entry is bundled and gzipped on its own (bench/lib/bytes.ts), so a page
// pays only for the entries it imports: the core modules it uses, and one entry per type it draws.
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Order from "effect/Order"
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
  Array.sortWith(rows, (r) => r.gzipped, Order.flip(Number.Order))

/** The core modules (`effect-diagram/Diagram`, ...) and each type's entry (`effect-diagram/types/gantt`), heaviest first. */
export const modules = heaviest(Array.filter(value.rows, (r) => /^\.\/[A-Z]\w*$/.test(r.entry)))
export const types = heaviest(Array.filter(value.rows, (r) => /^\.\/types\/\w+$/.test(r.entry)))

/** Gzipped kB, one decimal. */
export const kB = (bytes: number): number => Math.round(bytes / 100) / 10
