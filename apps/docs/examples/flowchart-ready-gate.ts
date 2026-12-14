import * as Array from "effect/Array"
import * as Schema from "effect/Schema"
import * as Example from "../src/Example.ts"
import { dataJson } from "../src/files.ts"

const { data, value } = dataJson(
  "ready.json",
  Schema.Struct({ at: Schema.String, stages: Schema.Array(Schema.String) })
)

// What each stage runs, in bench/ready.ts's own words.
const runs: Readonly<Record<string, string>> = {
  types: "tsc, then effect-tsgo --strict, on every project",
  lint: "oxlint and dprint check",
  tests: "vitest: the package's tests and the bench's",
  laws: "vitest: the laws every type passes",
  gone: "vitest: removed paths stay removed",
  pure: "bench/gates/pure.ts",
  // As of the facts' commit (data/ready.json's `at`); a refresh brings ready.ts's build stage, and no api stage.
  api: "bench/gates/api.ts",
  build: "bench/build.ts: every package's dist",
  packed: "bench/gates/packed.ts"
}
const label = (stage: string): string => {
  const what = runs[stage]
  if (what === undefined) throw new Error(`ready.ts has a stage the example does not describe: ${stage}`)
  return `${stage}: ${what}`
}
const { stages } = value

export default Example.make({
  id: "flowchart-ready-gate",
  title: "What has to pass before a change merges",
  types: ["flowchart"],
  features: ["yaml", "check"],
  level: 1,
  source: {
    from: "own",
    cite: "bench/ready.ts (bun run ready)",
    command: "bun apps/docs/scripts/facts.ts",
    at: value.at
  },
  story:
    `bun run ready's ${stages.length} stages in the order it runs them; a change merges only when every one passes.`,
  format: "yaml",
  data: [data],
  text: Array.join([
    "title: bun run ready",
    "layout:",
    "  direction: TB",
    "nodes:",
    ...Array.map(stages, (s) => `  - id: ${s}\n    label: "${label(s)}"`),
    "  - id: passed",
    "    label: Every stage passed?",
    "    shape: diamond",
    "  - id: merge",
    "    label: The change merges",
    "    shape: stadium",
    "  - id: fix",
    "    label: Fix it and run again",
    "edges:",
    ...Array.map(stages.slice(1), (s, i) => `  - { from: ${stages[i]}, to: ${s} }`),
    `  - { from: ${stages[stages.length - 1]}, to: passed }`,
    "  - { from: passed, to: merge, label: yes }",
    "  - { from: passed, to: fix, label: no }"
  ], "\n")
})
