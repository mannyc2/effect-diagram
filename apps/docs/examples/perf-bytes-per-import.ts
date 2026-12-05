import * as Example from "../src/Example.ts"
import { code, data } from "../src/files.ts"
import { at, kB, modules, types } from "./code/perf-bytes-per-import.ts"

const name = (entry: string) => entry.replace(/^\.\//, "").replace(/^types\//, "")
// The six heaviest of each group by name, the rest as one leaf, so every leaf has room for its words.
const leaves = (rows: ReadonlyArray<{ readonly entry: string; readonly gzipped: number }>, rest: string) => [
  ...rows.slice(0, 6).map((r) => `    "${name(r.entry)}": ${kB(r.gzipped)}`),
  `    "The other ${rows.length - 6} ${rest}": ${kB(rows.slice(6).reduce((n, r) => n + r.gzipped, 0))}`
]
export default Example.make({
  id: "perf-bytes-per-import",
  title: "What each import costs",
  types: ["treemap"],
  features: ["perf"],
  level: 1,
  source: {
    from: "own",
    cite: "bench/budgets.json bytes.entries: each entry gzipped, as bench/gates/bytes.ts last measured it",
    command: "bun --conditions=@effect-diagram/source apps/docs/scripts/features.ts",
    at
  },
  story:
    `Gzipped kB per public entry, bundled one at a time: ${modules.length} core modules and the ${types.length} type entries the bytes gate has measured. A page pays for the modules it imports and for each type it draws, never for the rest.`,
  // Small cells omit values that do not fit, reported as `omitted`.
  problems: ["omitted"],
  format: "mermaid",
  text: [
    "treemap-beta",
    "  \"Core modules\"",
    ...leaves(modules, "modules"),
    "  \"Types\"",
    ...leaves(types, "types")
  ].join("\n"),
  data: [data("bytes-per-import.json")],
  code: code("perf-bytes-per-import.ts")
})
