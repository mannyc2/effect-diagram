import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as String from "effect/String"
import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import { at, kB, modules, types } from "./code/perf-bytes-per-import.ts"

const name = (entry: string) => String.replace(String.replace(entry, /^\.\//, ""), /^types\//, "")
// The six heaviest of each group by name, the rest as one leaf, so every leaf has room for its words.
const leaves = (rows: ReadonlyArray<{ readonly entry: string; readonly gzipped: number }>, rest: string) => [
  ...Array.map(rows.slice(0, 6), (r) => `    "${name(r.entry)}": ${kB(r.gzipped)}`),
  `    "The other ${rows.length - 6} ${rest}": ${kB(Number.sumAll(Array.map(rows.slice(6), (r) => r.gzipped)))}`
]
export default Example.make({
  id: "perf-bytes-per-import",
  title: "What each import costs",
  types: ["treemap"],
  features: ["perf"],
  level: 1,
  source: {
    from: "own",
    cite: "each entry built alone by bench/lib/bytes.ts: minified for a browser, Effect outside, gzipped at level 6",
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/features.ts",
    at
  },
  story:
    `Gzipped kB per public entry, bundled one at a time: ${modules.length} core modules and the ${types.length} type entries. A page pays for the modules it imports and for each type it draws, never for the rest.`,
  // Small cells omit values that do not fit, reported as `omitted`.
  problems: ["omitted"],
  format: "mermaid",
  text: Array.join([
    "treemap-beta",
    "  \"Core modules\"",
    ...leaves(modules, "modules"),
    "  \"Types\"",
    ...leaves(types, "types")
  ], "\n"),
  data: [data("bytes-per-import.json")],
  code: code("perf-bytes-per-import.ts")
})
